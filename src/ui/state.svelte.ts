import { buildPages } from '../export/scene'
import { release } from '../engine/frozen'
import { boundsOf, contains, cropOf, toArt, toOriginal } from '../engine/geometry'
import { layout, paperOf } from '../engine/paper'
import type { Stop, Target } from '../engine/pipeline'
import { versionOf, type SavedProject } from '../engine/project'
import { sampleRegion } from '../engine/samples'
import { ADJUST_KEYS, DEFAULTS, FIELDS, FRAME_KEYS, IMAGE_KEYS, levelParams, SECTIONS, styleParams, type Section, type Step } from '../engine/schema'
import type { Area, Edit, Flow, Frozen, Keeps, Params, Project, Pt, Result, Stroke, Style } from '../engine/types'
import { Engine, readImage, toCanvas } from './client'
import { forget, imageOf, keep, kept, packProject, type Kept } from './projects'

export type SourceTool = 'pan' | 'lasso' | 'polygon' | 'rect' | 'ellipse' | 'brush' | 'erase' | 'pick' | 'crop'
export type ResultTool = 'select' | 'merge' | 'split'
export type Look = 'page' | 'coloured' | 'finished' | 'overlay'
/** What each view changes about the page. A plain download follows the view; the other downloads do not. */
export const LOOKS: Record<Look, Partial<Params>> = { page: {}, coloured: { fill: 'full' }, finished: { fill: 'full', numbers: false }, overlay: {} }

/** Choices about printing, which a sample never changes */
const PAGE_KEYS = new Set<keyof Params>(FIELDS.filter((f) => f.section === 'paper').map((f) => f.key))
const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 }
/** Parameters that only change how the page is drawn; they are cheap enough to skip the draft copy */
const CHEAP = new Set<keyof Params>(['lines', 'lineColor', 'lineWidth', 'lineStyle', 'frame', 'numbers', 'numberColor', 'numberSize', 'numberMin', 'numberBold', 'numberRepeat', 'numberBridge', 'tinyRegions', 'fill', 'tint', 'legend', 'dpi', 'pngScale'])
export const newId = () => Math.random().toString(36).slice(2, 9)

/** Holds only what differs from the defaults, so that better defaults reach people who never changed them */
const STORE: Record<Flow, string> = { auto: 'tessela-changed-settings', steps: 'tessela-changed-settings-steps' }
/** Settings from the last visit. Anything missing or of the wrong type falls back to its default. */
function remembered(flow: Flow): Params {
  const p: Record<string, unknown> = { ...DEFAULTS }
  try {
    const saved = JSON.parse(localStorage.getItem(STORE[flow]) ?? '{}')
    for (const [k, v] of Object.entries(DEFAULTS))
      if (!(IMAGE_KEYS as readonly string[]).includes(k) && typeof saved[k] === typeof v && Array.isArray(saved[k]) === Array.isArray(v)) p[k] = saved[k]
    if (!['kids', 'standard', 'detailed'].includes(p.style as string)) p.style = 'standard'
  } catch { /* storage may be blocked: start from the defaults */ }
  return p as unknown as Params
}
function remember(flow: Flow, p: Params) {
  try { localStorage.setItem(STORE[flow], JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k, v]) => !(IMAGE_KEYS as readonly string[]).includes(k) && JSON.stringify(v) !== JSON.stringify(DEFAULTS[k as keyof Params]))))) } catch { /* not essential */ }
}
const blank = (flow: Flow, params: Params): Project => ({ ...(flow === 'steps' && { flow }), params, areas: [], strokes: [], edits: [] })
/** The person's settings, ready for an image that has just been opened */
const forNewImage = (p: Params): Params => ({ ...p, crop: { ...FULL_CROP }, rotate: 0, flipH: false, flipV: false, angle: 0, resize: 100, stretch: 100, basis: { crop: { ...FULL_CROP }, ...paperOf(p) } })
const sameRegions = (a: Frozen, b: Frozen) => a.w === b.w && a.h === b.h && a.runs === b.runs && a.colors.length === b.colors.length && a.colors.every((c, i) => c.hex === b.colors[i].hex)

/** What a freeze can be about: the borders of regions, or their colours */
export type Aspect = 'regions' | 'colours'
export type Tab = 'picture' | 'page' | 'mine' | Step
const both = (list: Aspect[]): Keeps => (list.length === 2 ? 'both' : list[0])
export const aspects = (f?: Frozen): Aspect[] => (!f ? [] : !f.keeps || f.keeps === 'both' ? ['regions', 'colours'] : [f.keeps])
const loose = (frozen: Frozen, covers: Area['covers'] = 'inside'): Area => ({ id: newId(), points: [], covers, use: 'none', level: null, outline: false, frozen })

/** One picture being made. Each way of working has its own, so that neither disturbs the other. */
export class App {
  readonly flow: Flow
  constructor(flow: Flow) {
    this.flow = flow
    this.project = blank(flow, remembered(flow))
    if (flow === 'steps') { this.tabOpen = 'image'; this.looks = { regions: 'finished', full: 'coloured' }; Object.assign(this.sections, { regions: true, colours: true, frame: true, image: true }) }
  }
  private worker: Engine | null = null
  /** Started when first needed */
  get engine() { return (this.worker ??= new Engine()) }

  project = $state.raw<Project>(blank('auto', DEFAULTS))
  image = $state.raw<{ name: string; width: number; height: number } | null>(null)
  result = $state.raw<Result | null>(null)
  /** Parameters the current result was made with: the page is drawn with matching settings */
  resultParams = $state.raw<Params>(DEFAULTS)
  preview = $state.raw<HTMLCanvasElement | null>(null)
  cropPreview = $state.raw<HTMLCanvasElement | null>(null)
  cropRect = $state<{ x: number; y: number; w: number; h: number }>({ ...FULL_CROP })

  loading = $state(false)
  busy = $state(false)
  /** `until`: the message goes as soon as the project is no longer this one */
  message = $state.raw<{ text: string; error: boolean; action?: { name: string; run: () => void }; until?: Project } | null>(null)

  view = $state({ zoom: 1, x: 0.5, y: 0.5 })
  sourceTool = $state<SourceTool>('pan')
  resultTool = $state<ResultTool>('select')
  private looks = $state<Record<'regions' | 'full', Look>>({ regions: 'finished', full: 'page' })
  /** The regions have a view of their own while they are being made */
  get look(): Look { return this.looks[this.stop ?? 'full'] }
  set look(v: Look) { this.looks[this.stop ?? 'full'] = v }
  /** Page on show: 0 is the picture, 1 the legend when it has its own page */
  sheet = $state(0)
  brush = $state(0.04)
  brushLevel = $state(80)
  /** Selected place, in original-image coordinates, so the selection survives a new conversion */
  selected = $state.raw<Pt | null>(null)
  /** Palette colour being edited: its colour when picked, and the change made to it since, if any */
  picked = $state.raw<{ hex: string; edit: string | null } | null>(null)
  /** Area selected on the original */
  areaId = $state<string | null>(null)
  /** The region change in progress, so that dragging in the colour picker makes one change, not dozens */
  private regionEdit: { id: string; area: number } | null = null

  // Side panel
  private tabOpen = $state<Tab>('picture')
  /** Step by step: the step last worked on, also while the list of changes is open */
  private at = $state<Step>('image')
  /** Until the colours' turn comes, only the regions are made */
  stop = $derived.by((): Stop => (this.flow === 'steps' && (this.at === 'image' || this.at === 'regions') ? 'regions' : undefined))
  get tab(): Tab { return this.tabOpen }
  set tab(v: Tab) {
    const before = this.stop
    this.tabOpen = v
    if (v !== 'mine' && v !== 'picture') this.at = v
    if (this.stop === before) return
    this.deselect(); this.sheet = 0
    this.convert(false)
  }
  showSection(id: Section) { const s = SECTIONS.find((x) => x.id === id)!; this.tab = this.flow === 'steps' ? s.step : s.tab; this.sections[id] = true }
  sections = $state<Record<string, boolean>>({
    main: true, regions: false, colours: false, frame: false, image: false, paper: true, whole: true, numbers: false, lines: false,
    framing: true, areas: true, recoloured: true, edited: true, start: true,
  })
  /** Which picture a phone shows */
  pane = $state<'source' | 'result'>('result')

  private undoStack = $state.raw<Project[]>([])
  private redoStack = $state.raw<Project[]>([])
  canUndo = $derived(this.undoStack.length > 0)
  canRedo = $derived(this.redoStack.length > 0)
  private lastKey = ''
  private lastTime = 0

  /** Settings that came with a sample or a project. They are not the person's own, so they go when the next image opens, unless changed. */
  lent = $state.raw<{ given: Params; own: Params; from: 'sample' | 'project' } | null>(null)

  // Keeping the project
  /** Key of this project in the browser's storage */
  private projectId = ''
  private imageFile: Blob | null = null
  private imageKept = false
  private saveTimer = 0
  saved = $state<'no' | 'yes' | 'failed'>('no')
  recent = $state.raw<Kept[]>([])

  private running = false
  private queued: { draft: boolean } | null = null
  private previewKey = ''
  /** Whether the current result has only regions, and no colours yet */
  bare = $state(false)
  private work: Promise<void> = Promise.resolve()

  selectedRegion = $derived.by(() => {
    const r = this.result
    if (!r || !this.selected) return -1
    const [u, v] = toArt(this.resultParams, this.selected)
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return -1
    return r.regionMap[Math.floor(v * r.height) * r.width + Math.floor(u * r.width)]
  })
  pickedIndex = $derived.by(() => {
    const p = this.picked, pal = this.result?.palette
    if (!p || !pal) return -1
    const byEdit = p.edit ? pal.findIndex((c) => c.editId === p.edit) : -1
    return byEdit >= 0 ? byEdit : pal.findIndex((c) => c.hex === p.hex)
  })
  /** Whether frozen regions use the picked colour */
  pickedFrozen = $derived.by((): 'none' | 'some' | 'all' => {
    const of = this.result?.regions.filter((r) => r.color === this.pickedIndex) ?? []
    return !of.some((r) => r.frozen !== 'no') ? 'none' : of.every((r) => r.frozen === 'all') ? 'all' : 'some'
  })
  /** Everything done by hand on this image */
  changeCount = $derived.by(() => {
    const { params: p, areas, strokes, edits } = this.project
    return areas.length + (strokes.length ? 1 : 0) + edits.length + (p.crop.w < 0.9999 || p.crop.h < 0.9999 ? 1 : 0) + (p.rotate || p.flipH || p.flipV || p.angle ? 1 : 0) + (p.resize !== 100 || p.stretch !== 100 ? 1 : 0)
  })
  /** Whether the image is cropped, turned or resized */
  framed = $derived.by(() => { const p = this.project.params, q = forNewImage(p); return IMAGE_KEYS.some((k) => k !== 'basis' && JSON.stringify(p[k]) !== JSON.stringify(q[k])) })
  settingsChanged = $derived.by(() => { const p = this.project.params; return (Object.keys(DEFAULTS) as (keyof Params)[]).some((k) => !(IMAGE_KEYS as readonly string[]).includes(k) && JSON.stringify(p[k]) !== JSON.stringify(DEFAULTS[k])) })
  frozenCount = $derived(this.project.areas.filter((a) => a.frozen).length)
  /** Why "Recalculate" would change something: the regions were made for another part of the image, or another page size */
  misfit = $derived.by((): 'crop' | 'page' | null => {
    const p = this.project.params, i = this.image
    if (!i) return null
    if (!contains(boundsOf(p), p.basis.crop)) return 'crop'
    const mm = (q: Partial<Params>) => layout({ ...p, ...q, orientation: 'auto', legend: 'none' }, i.width, i.height, 1).scale
    return Math.abs(mm({}) / mm(paperOf(p.basis)) - 1) > 0.03 ? 'page' : null
  })
  pages = $derived(this.result ? buildPages(this.result, { ...this.resultParams, ...LOOKS[this.look], ...(this.bare && { legend: 'none' as const, numbers: false }) }, this.image ?? undefined) : null)

  // ---- Changing the project -------------------------------------------------

  /** The person's own settings: whatever a sample brought and nobody touched is left out */
  private own(p: Params): Params {
    const l = this.lent
    return l ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, JSON.stringify(v) === JSON.stringify(l.given[k as 'crop']) ? l.own[k as 'crop'] : v])) as unknown as Params : p
  }
  /** Every change goes through here. Repeated changes with the same key become one undo step; a drag ('drag:…') is always one. */
  commit(next: Project, key = '', draft = false) {
    const now = performance.now()
    if (!key || key !== this.lastKey || (now - this.lastTime > 900 && !key.startsWith('drag:'))) {
      this.undoStack = [...this.undoStack.slice(-99), this.project]
      this.redoStack = []
    }
    this.lastKey = key
    this.lastTime = now
    this.project = next
    remember(this.flow, this.own(next.params))
    this.convert(draft)
    this.keepSoon()
  }
  set<K extends keyof Params>(key: K, value: Params[K], live = false) {
    if (this.project.params[key] === value && live) return
    // The detail level is a shortcut that moves all region settings together
    const more = key === 'level' ? levelParams(value as number) : {}
    if (key === 'legend') this.sheet = value === 'page' ? 1 : 0 // show what was just asked for
    this.commit({ ...this.project, params: this.shown({ ...this.project.params, ...more, [key]: value }) }, key, live && !CHEAP.has(key))
  }
  /** Only a frame that shows more than was converted needs a new conversion */
  private shown(p: Params): Params {
    const need = boundsOf(p)
    return contains(p.basis.crop, need) ? p : { ...p, basis: { ...p.basis, crop: need } }
  }
  patch(p: Partial<Params>) { this.commit({ ...this.project, params: this.shown({ ...this.project.params, ...p }) }) }
  /** A flip must act on what is on screen, so after a quarter turn the axes swap. What is level stays level. */
  flip(across: 'h' | 'v') {
    const p = this.project.params, h = (across === 'h') !== (p.rotate % 180 !== 0)
    this.patch(h ? { flipH: !p.flipH } : { flipV: !p.flipV })
  }
  /** Make the regions anew for the crop and the page size as they are now */
  refit() {
    const p = this.project.params
    this.patch({ basis: { crop: { ...boundsOf(p) }, ...paperOf(p) } })
  }
  private keepImage(p: Params): Params {
    const now = this.project.params
    return { ...p, ...Object.fromEntries(IMAGE_KEYS.map((k) => [k, now[k]])), basis: { crop: now.basis.crop, ...paperOf(p) } }
  }
  /** A style replaces what it defines; paper, own colours and image adjustments stay as they are. */
  applyStyle(style: Style) {
    this.lent = null
    const s = styleParams(style), { level, maxColors, minColorDistance, lineWidth, numberSize, numberMin, numberRepeat, numberBridge } = s
    this.patch({ style, level, maxColors, minColorDistance, lineWidth, numberSize, numberMin, numberRepeat, numberBridge, ...levelParams(level) })
  }
  /** Both in one undo step. Nothing asks here: the dialog has done that. */
  reset(changes: boolean, settings: boolean) {
    if (!changes && !settings) return
    let next = this.project
    if (settings) { this.lent = null; next = { ...next, params: this.keepImage(DEFAULTS) } }
    if (changes) { next = blank(this.flow, forNewImage(next.params)); this.deselect() }
    this.commit(next)
    const done = this.project
    this.message = {
      text: changes && settings ? 'Your changes were removed, and all settings are back to their defaults.' : changes ? 'Your changes were removed. The settings stay.' : 'All settings are back to their defaults. Your changes stay.',
      error: false, action: { name: 'Undo', run: () => { if (this.project === done) this.undo() } }, until: done,
    }
  }
  addEdit(e: Edit) { this.commit({ ...this.project, edits: [...this.project.edits, e] }) }
  removeEdit(id: string) { this.commit({ ...this.project, edits: this.project.edits.filter((e) => e.id !== id) }) }

  undo() { this.step('undoStack', 'redoStack') }
  redo() { this.step('redoStack', 'undoStack') }
  private step(from: 'undoStack' | 'redoStack', to: 'undoStack' | 'redoStack') {
    const p = this[from].at(-1)
    if (!p) return
    this[to] = [...this[to], this.project]
    this[from] = this[from].slice(0, -1)
    this.lastKey = ''
    const area = this.areaId
    this.deselect()
    if (p.areas.some((a) => a.id === area)) this.areaId = area
    this.project = p
    remember(this.flow, this.own(p.params))
    this.convert(false)
    this.keepSoon()
  }

  // ---- Conversion -----------------------------------------------------------

  /** @param settings what suits this picture, for a sample. Page settings such as the paper stay the person's own. */
  async open(file: Blob, name: string, settings?: Partial<Params>) {
    await this.load(file, name.replace(/\.[^.]+$/, '') || 'image', (own) => {
      // Settings carry over to the next image; anything tied to places in the old one does not
      const given = settings && { ...own, ...Object.fromEntries(Object.entries({ ...styleParams('standard'), ...settings }).filter(([k]) => !PAGE_KEYS.has(k as keyof Params) && !(IMAGE_KEYS as readonly string[]).includes(k))) } as Params
      this.lent = given ? { given, own, from: 'sample' } : null
      if (given) this.say('Opened with settings chosen for this picture. Yours come back with the next image.')
      return blank(this.flow, given ?? own)
    })
  }
  /** Go on here with a picture that is open in the other tab, which stays as it is. Its regions are made anew in this tab's way. */
  async adopt(from: App) {
    const { params, areas, strokes, edits } = from.project, page = (own: Params) => Object.fromEntries([...PAGE_KEYS].map((k) => [k, own[k]]))
    await this.load(from.imageFile!, from.image!.name, (own) => {
      this.lent = { given: params, own, from: 'project' }
      return { ...blank(this.flow, { ...params, ...page(params) }), areas: areas.flatMap(({ frozen, ...a }) => (a.points.length || a.use !== 'none' ? [a] : [])), strokes, edits: edits.filter((e) => e.kind === 'merge' || e.kind === 'split') }
    })
  }
  /** Bring back a saved project, from a file or from this browser. */
  async restore(saved: SavedProject, image: Blob, id = '') {
    const ok = await this.load(image, saved.image.name, (own) => {
      this.lent = { given: saved.project.params, own, from: 'project' }
      if (id) { this.projectId = id; this.imageKept = true; this.saved = 'yes' }
      return saved.project
    })
    if (!ok || !saved.result) return
    // The same steps give the same regions, unless the app has changed since
    const mine = this.projectId, project = this.project
    await this.work
    const now = await this.snapshot(project).catch(() => null), then = saved.result
    if (now && mine === this.projectId && !sameRegions(now, then)) this.message = {
      error: false, text: 'Tessela has changed since you saved this project, and some regions came out differently.',
      action: { name: 'Keep the saved ones', run: () => this.commit({ ...this.project, areas: [...this.project.areas.filter((a) => !a.frozen), loose({ ...then, id: newId() }, this.flow === 'steps' ? 'all' : 'rest')] }) },
    }
  }
  private async load(file: Blob, name: string, begin: (own: Params) => Project): Promise<boolean> {
    this.loading = true
    this.message = null
    try {
      const { rgba, original } = await readImage(file)
      await this.flush() // the project that is open now
      await this.engine.send({ type: 'image', image: rgba })
      const own = forNewImage(this.own(this.project.params))
      this.projectId = newId() + newId(); this.imageFile = file; this.imageKept = false; this.saved = 'no'
      const first = begin(own)
      this.project = { ...first, params: { ...first.params, aspect: original.width / original.height } }
      if (this.flow === 'steps') { this.at = this.tabOpen = first.areas.length + first.edits.length ? 'colours' : 'image' }
      this.undoStack = []; this.redoStack = []; this.lastKey = ''
      this.image = { name, ...original }
      this.result = null; this.preview = null; this.previewKey = ''
      this.deselect()
      this.sourceTool = 'pan'; this.resultTool = 'select'; this.cropPreview = null
      this.view = { zoom: 1, x: 0.5, y: 0.5 }; this.sheet = 0
      this.convert(false)
      return true
    } catch (e) { this.fail(e); return false } finally { this.loading = false }
  }

  // ---- Saving ----------------------------------------------------------------

  private async snapshot(project: Project): Promise<Frozen | null> { return (await this.engine.send({ type: 'freeze', project, what: 'all', as: 'saved' })).frozen ?? null }
  private async describe(): Promise<SavedProject> {
    const project = this.project, image = this.image!, type = this.imageFile!.type, ending = /^image\/([a-z0-9]+)/.exec(type)?.[1] ?? 'image'
    return { app: 'tessela', version: versionOf(project), saved: new Date().toISOString(), image: { ...image, file: `image.${ending}`, type: ending === 'image' ? '' : type }, project, result: (await this.snapshot(project)) ?? undefined }
  }
  /** The whole project as one file, to keep or to continue on another computer */
  async projectFile(): Promise<{ name: string; data: Blob }> {
    const file = this.imageFile!, name = (this.image!.name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'project') + '.tessela'
    return { name, data: await packProject(await this.describe(), file) }
  }
  async openRecent(k: Kept) {
    try {
      const image = await imageOf(k.id)
      if (!image) throw new Error('This project is no longer in the browser.')
      await this.restore(k.saved, image, k.id)
    } catch (e) { this.fail(e) }
  }
  async listRecent() { try { this.recent = await kept() } catch { this.recent = [] } }
  async forgetRecent(id: string) { try { await forget(id) } catch (e) { this.fail(e) } await this.listRecent() }
  /** Back to the start screen. The project stays in the browser. */
  async close() {
    await this.flush()
    await this.listRecent()
    const own = forNewImage(this.own(this.project.params))
    this.lent = null; this.image = null; this.result = null; this.preview = null; this.imageFile = null
    this.project = blank(this.flow, own)
    this.undoStack = []; this.redoStack = []; this.message = null
    this.deselect()
  }
  /** Every change is kept in the browser shortly after it was made. */
  private keepSoon() {
    if (!this.image) return
    this.saved = this.saved === 'failed' ? 'failed' : 'no'
    clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => void this.flush(), 1200)
  }
  async flush() {
    if (!this.saveTimer || !this.image || !this.imageFile) return
    clearTimeout(this.saveTimer)
    this.saveTimer = 0
    const project = this.project, id = this.projectId, image = this.imageKept ? null : this.imageFile
    try {
      const saved = await this.describe(), c = document.createElement('canvas'), from = this.preview
      if (from) { const k = 320 / Math.max(from.width, from.height); c.width = Math.max(1, from.width * k); c.height = Math.max(1, from.height * k); c.getContext('2d')!.drawImage(from, 0, 0, c.width, c.height) }
      await keep({ id, name: saved.image.name, when: Date.now(), thumb: from ? c.toDataURL('image/jpeg', 0.8) : '', saved }, image)
      if (id !== this.projectId) return
      this.imageKept = true
      if (project === this.project) this.saved = 'yes'
    } catch {
      if (id === this.projectId && this.saved !== 'failed') { this.saved = 'failed'; this.message = { error: true, text: 'This browser cannot keep your project. Use "Save project" to keep it as a file.' } }
    }
  }

  /** Latest request wins: while one conversion runs, only the newest change waits. */
  convert(draft: boolean) {
    if (!this.image) return
    this.queued = { draft }
    if (!this.running) this.work = this.pump()
  }
  private async pump() {
    this.running = true
    while (this.queued) {
      const { draft } = this.queued
      this.queued = null
      const project = this.project, p = project.params, stop = this.stop
      const key = JSON.stringify([[...FRAME_KEYS, ...ADJUST_KEYS].map((k) => p[k]), draft])
      const slow = setTimeout(() => (this.busy = true), 120)
      try {
        const image = this.image
        const r = await this.engine.send({ type: 'run', project, preview: key !== this.previewKey, draft, stop })
        if (image === this.image) {
          if (r.preview) { this.preview = toCanvas(r.preview); this.previewKey = key }
          this.result = r.result!
          this.resultParams = p
          this.bare = !!stop
        }
      } catch (e) { this.fail(e) }
      clearTimeout(slow)
    }
    this.busy = false
    this.running = false
  }
  fail(e: unknown) { this.message = { text: e instanceof Error ? e.message : String(e), error: true } }
  say(text: string) { this.message = { text, error: false } }

  // ---- Result editing -------------------------------------------------------

  regionAt([u, v]: Pt): number {
    const r = this.result
    if (!r || u < 0 || v < 0 || u >= 1 || v >= 1) return -1
    return r.regionMap[Math.floor(v * r.height) * r.width + Math.floor(u * r.width)]
  }
  toOriginal(p: Pt): Pt { return toOriginal(this.project.params, p) }

  /** Select a region (or nothing) by a point on the artwork */
  select(p: Pt | null) { this.deselect(); this.sheet = 0; if (p) this.selected = this.toOriginal(p) }

  // ---- Areas on the original --------------------------------------------------

  area = $derived(this.project.areas.find((a) => a.id === this.areaId) ?? null)
  nameOf(a: Area): string {
    if (a.covers === 'rest') return 'The rest of the picture'
    if (a.covers === 'all') return 'The whole picture'
    if (!a.points.length) return (a.frozen?.colors.length ?? 1) > 1 ? 'Regions of one colour' : 'A single region'
    const n = this.project.areas.filter((x) => x.points.length).indexOf(a) + 1
    return a.covers === 'outside' ? `Outside area ${n}` : `Area ${n}`
  }
  /** From the list: a region frozen on its own has no outline to show, so the region itself is selected */
  showArea(a: Area) {
    const r = this.result, q = a.points.length || a.covers !== 'inside' || !a.frozen || !r ? -1 : r.regions.findIndex((g) => g.frozenBy.includes(a.frozen!.id))
    if (a.covers === 'all') { this.tab = a.frozen?.keeps === 'colours' ? 'colours' : 'regions'; this.sections.whole = true; return }
    if (q < 0) return this.selectArea(a.id)
    const at = r!.regionMap.indexOf(q)
    this.pick(-1)
    this.selected = toOriginal(this.resultParams, [((at % r!.width) + 0.5) / r!.width, (Math.floor(at / r!.width) + 0.5) / r!.height])
  }
  selectArea(id: string) { this.deselect(); this.sourceTool = 'pan'; this.areaId = id }
  addArea(points: Pt[], covers: Area['covers'] = 'inside') {
    const a: Area = { id: newId(), points: points.map((p) => this.toOriginal(p)), covers, use: 'none', level: null, outline: false }
    this.commit({ ...this.project, areas: [...this.project.areas, a] })
    this.selectArea(a.id)
  }
  /** Everything that no shape goes around. There is only one such area. */
  selectRest() {
    const a = this.project.areas.find((x) => x.covers === 'rest')
    if (a && this.areaId === a.id) this.areaId = null
    else if (a) this.selectArea(a.id)
    else this.addArea([], 'rest')
  }
  changeArea(id: string, change: Partial<Area>, key = '', draft = false) {
    this.commit({ ...this.project, areas: this.project.areas.map((a) => (a.id === id ? { ...a, ...change } : a)) }, key, draft)
  }
  removeArea(id: string) {
    if (this.areaId === id) this.areaId = null
    this.commit({ ...this.project, areas: this.project.areas.filter((a) => a.id !== id) })
  }
  /** Points in artwork coordinates. Use one key for the whole drag. */
  reshapeArea(id: string, points: Pt[], key: string, draft: boolean) { this.changeArea(id, { points: points.map((p) => this.toOriginal(p)) }, key, draft) }

  async freezeArea(id: string) {
    const project = this.project
    try {
      const { frozen } = await this.engine.send({ type: 'freeze', project, what: { area: id }, as: newId() })
      if (!this.project.areas.some((a) => a.id === id)) return
      if (frozen) this.changeArea(id, { frozen })
      else this.say('There is nothing to freeze here.')
    } catch (e) { this.fail(e) }
  }
  unfreezeArea(id: string) {
    const a = this.project.areas.find((x) => x.id === id)
    if (a && !a.points.length && a.covers === 'inside') this.removeArea(id)
    else this.changeArea(id, { frozen: undefined })
  }
  async freezeRegion() {
    const at = this.selected, project = this.project
    if (!at) return
    try {
      const { frozen } = await this.engine.send({ type: 'freeze', project, what: { at }, as: newId() })
      if (frozen) this.commit({ ...this.project, areas: [...this.project.areas, { id: newId(), points: [], covers: 'inside', use: 'none', level: null, outline: false, frozen }] })
    } catch (e) { this.fail(e) }
  }
  /** Lift every freeze the selected region is part of */
  unfreezeRegion() {
    const by = this.result?.regions[this.selectedRegion]?.frozenBy ?? []
    this.commit({ ...this.project, areas: this.project.areas.flatMap((a) => (!a.frozen || !by.includes(a.frozen.id) ? [a] : !a.points.length && a.covers === 'inside' ? [] : [{ ...a, frozen: undefined }])) })
  }

  // ---- Freezing, step by step: regions and colours each on their own

  private takeFreeze = async (what: Target, keeps: Keeps) => (await this.engine.send({ type: 'freeze', project: this.project, what, as: newId(), keeps, stop: keeps === 'regions' ? this.stop : undefined })).frozen ?? null
  /** Everything at once, whatever the areas are */
  whole = $derived(this.project.areas.find((a) => a.covers === 'all') ?? null)
  /** Freeze or free one aspect of an area, or of the whole picture when no id is given */
  async holdArea(id: string | null, what: Aspect, on: boolean) {
    const area = id ? this.project.areas.find((a) => a.id === id) : this.whole, now = aspects(area?.frozen)
    const next = (['regions', 'colours'] as const).filter((x) => (x === what ? on : now.includes(x)))
    try {
      const frozen = !next.length ? undefined : on ? await this.takeFreeze(id ? { area: id } : 'all', both(next)) : { ...area!.frozen!, id: newId(), keeps: both(next) }
      if (frozen === null) return this.say('There is nothing to freeze here.')
      if (area && !this.project.areas.some((a) => a.id === area.id)) return
      if (!area) this.commit({ ...this.project, areas: [...this.project.areas, loose(frozen!, 'all')] })
      else if (!frozen && area.covers === 'all') this.removeArea(area.id)
      else this.changeArea(area.id, { frozen })
    } catch (e) { this.fail(e) }
  }
  /** The same for the selected region, or for every region of the picked colour */
  async holdPicked(what: Aspect, on: boolean) {
    const r = this.result, q = this.selectedRegion, k = this.pickedIndex
    if (!r || (q < 0 && k < 0)) return
    if (on) {
      try { const f = await this.takeFreeze(q >= 0 ? { at: this.selected! } : { colour: r.palette[k].hex }, what); if (f) this.commit({ ...this.project, areas: [...this.project.areas, loose(f)] }) } catch (e) { this.fail(e) }
      return
    }
    const at = r.regions.flatMap((g, i) => ((q >= 0 ? i === q : g.color === k) ? sampleRegion(r, i, this.resultParams).pts : []))
    const areas = this.project.areas.flatMap((a): Area[] => {
      if (!a.frozen) return [a]
      const [first, ...rest] = release(a.frozen, at, what, newId)
      if (first === a.frozen) return [a]
      return [...(first || a.points.length || a.covers === 'rest' ? [{ ...a, frozen: first }] : []), ...rest.map((f) => loose(f))]
    })
    this.commit({ ...this.project, areas })
  }

  addStroke(s: Stroke) {
    this.commit({ ...this.project, strokes: [...this.project.strokes, s] })
    const r = this.result, cold = r?.frozen && s.points.filter((p) => { const [u, v] = toArt(this.resultParams, p); return u >= 0 && v >= 0 && u < 1 && v < 1 && r.frozen![Math.floor(v * r.height) * r.width + Math.floor(u * r.width)] & 1 }).length
    if (cold && cold > s.points.length * 0.6) this.say('This part is frozen, so its regions stay as they are.')
  }
  pick(index: number) {
    const c = this.result?.palette[index]
    this.deselect()
    this.sheet = 0
    if (c) this.picked = { hex: c.hex, edit: null }
  }
  deselect() { this.areaId = null; this.selected = null; this.picked = null; this.regionEdit = null }

  recolourRegion(hex: string, fromPalette: boolean, live: boolean) {
    const r = this.result, q = this.selectedRegion
    if (!r || q < 0) return
    const last = this.project.edits.at(-1), area = r.regions[q].area
    // Keep adjusting the same change, unless the region has since joined a neighbour and so means something else
    if (last?.kind === 'region' && last.id === this.regionEdit?.id && (live || Math.abs(area / this.regionEdit.area - 1) < 0.01))
      return this.commit({ ...this.project, edits: [...this.project.edits.slice(0, -1), { ...last, color: hex, snap: fromPalette }] }, last.id)
    if (r.palette[r.regions[q].color].hex === hex) return
    if (r.regions[q].frozen === 'all') return this.say('This region is frozen, so its colour was not changed. Unfreeze it first.')
    const id = newId()
    this.regionEdit = { id, area }
    this.commit({ ...this.project, edits: [...this.project.edits, { id, kind: 'region', at: sampleRegion(r, q, this.resultParams), color: hex, snap: fromPalette }] }, id)
  }
  mergeRegions(into: number, from: number) {
    const [a, b] = [into, from].map((q) => this.result!.regions[q].shape)
    if (b === 'all') return this.say(a === 'all' ? 'Both regions are frozen, so they were not merged. Unfreeze one of them first.' : 'The second region is frozen, so the two were not merged. To join them in the frozen colour, click the frozen region first.')
    // Beyond a crop they may still touch, which only the conversion can tell
    const { regionMap: m, width: W } = this.result!, c = cropOf(this.resultParams)
    const touch = c.w < 1 || c.h < 1 || m.some((q, i) => (q === into || q === from) && [(i + 1) % W ? m[i + 1] : q, m[i + W] ?? q].some((x) => x !== q && (x === into || x === from)))
    if (!touch) return this.say('These two regions do not touch, so they were not merged.')
    const s = (q: number) => sampleRegion(this.result!, q, this.resultParams)
    this.addEdit({ id: newId(), kind: 'merge', into: s(into), from: s(from) })
  }
  splitRegion(region: number, line: Pt[]) {
    if (this.result!.regions[region].shape === 'all') return this.say('This region is frozen, so it was not cut. Unfreeze it first.')
    this.addEdit({ id: newId(), kind: 'split', at: sampleRegion(this.result!, region, this.resultParams), line: line.map((p) => this.toOriginal(p)) })
  }
  /** Change the picked colour everywhere. Successive changes in one go are a single change. */
  replaceColour(hex: string, existing: boolean) {
    const p = this.picked, c = this.result?.palette[this.pickedIndex], last = this.project.edits.at(-1)
    if (!p || !c) return
    if (this.pickedFrozen === 'all') return this.say('Only frozen parts use this colour, so it was not changed. Unfreeze them first.')
    // Once joined, the two are one colour: the next change must be a new one that affects both
    const joined = c.joined && !p.edit
    if (last?.kind === 'palette' && last.id === (p.edit ?? c.editId) && !joined)
      this.commit({ ...this.project, edits: [...this.project.edits.slice(0, -1), { ...last, to: hex }] }, last.id)
    else {
      if (c.hex === hex) return
      const id = newId()
      this.commit({ ...this.project, edits: [...this.project.edits, { id, kind: 'palette', from: c.hex, to: hex }] }, id)
      this.picked = existing ? { hex, edit: null } : { hex: c.hex, edit: id }
      return
    }
    this.picked = existing ? { hex, edit: null } : { hex: p.hex, edit: last.id }
  }
  removeColour() {
    const c = this.result?.palette[this.pickedIndex]
    if (!c) return
    if (this.pickedFrozen === 'all') return this.say('Only frozen parts use this colour, so it was not removed. Unfreeze them first.')
    const some = this.pickedFrozen === 'some'
    this.addEdit({ id: newId(), kind: 'remove', color: c.hex })
    this.deselect()
    this.say(some ? 'Colour removed, except in frozen parts, which keep it.' : 'Colour removed. Its regions took the closest remaining colours.')
  }

  // ---- Crop -----------------------------------------------------------------

  /** Degrees the frame is tilted while cropping, the way round it is seen */
  cropAngle = $state(0)
  /** The frame before it was made smaller to fit when tilted. Levelling it again brings this back. */
  cropBase = $state.raw({ ...FULL_CROP })
  async startCrop() {
    const p = { ...this.project.params, crop: { ...FULL_CROP }, angle: 0, stretch: 100 }
    const seen = (c: typeof FULL_CROP) => { const a = toArt(p, [c.x, c.y]), b = toArt(p, [c.x + c.w, c.y + c.h]); return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) } }
    this.cropAngle = p.flipH !== p.flipV ? -this.project.params.angle : this.project.params.angle
    this.cropRect = seen(cropOf(this.project.params))
    this.cropBase = seen(this.project.params.crop)
    try {
      const r = await this.engine.send({ type: 'preview', params: { ...p, resolution: 900 } })
      this.cropPreview = toCanvas(r.preview!)
      this.sourceTool = 'crop'
      this.view = { zoom: 1, x: 0.5, y: 0.5 }
    } catch (e) { this.fail(e) }
  }
  endCrop(apply: boolean) {
    if (apply) {
      const full = { ...this.project.params, crop: FULL_CROP, angle: 0 }, { x, y, w, h } = this.cropBase, angle = full.flipH !== full.flipV ? -this.cropAngle : this.cropAngle
      const a = toOriginal(full, [x, y]), b = toOriginal(full, [x + w, y + h])
      const crop = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) }, change = { crop, angle }
      const inside = contains(this.project.params.basis.crop, boundsOf({ ...this.project.params, ...change }))
      this.patch(change)
      if (!inside) this.say('This shows parts of the image that had not been converted, so the regions were made again.')
      else if (this.misfit === 'crop') this.message = { error: false, text: 'Cropped. Regions and colours are the same as before.', action: { name: 'Recalculate for this crop', run: () => this.refit() } }
    }
    this.sourceTool = 'pan'
    this.cropPreview = null
  }
}

/** The two ways of working, side by side */
export const apps: Record<Flow, App> = { auto: new App('auto'), steps: new App('steps') }
export const here = $state<{ flow: Flow }>({ flow: 'auto' })
/** The one on screen. The editor is built anew when it changes, so a component can keep what it gets here. */
export const useApp = () => apps[here.flow]
