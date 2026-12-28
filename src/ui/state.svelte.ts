import { buildPages } from '../export/scene'
import { toArt, toOriginal } from '../engine/geometry'
import { sampleRegion } from '../engine/samples'
import { DEFAULTS, FIELDS, IMAGE_KEYS, levelParams, styleParams } from '../engine/schema'
import type { Edit, Params, Project, Pt, Result, Style } from '../engine/types'
import { Engine, readImage, toCanvas } from './client'

export type SourceTool = 'pan' | 'lasso' | 'polygon' | 'rect' | 'ellipse' | 'more' | 'less' | 'erase' | 'pick' | 'crop'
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
const STORE = 'tessela-changed-settings'
/** Settings from the last visit. Anything missing or of the wrong type falls back to its default. */
function remembered(): Params {
  const p: Record<string, unknown> = { ...DEFAULTS }
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    for (const [k, v] of Object.entries(DEFAULTS))
      if (!(IMAGE_KEYS as readonly string[]).includes(k) && typeof saved[k] === typeof v && Array.isArray(saved[k]) === Array.isArray(v)) p[k] = saved[k]
    if (!['kids', 'standard', 'detailed'].includes(p.style as string)) p.style = 'standard'
  } catch { /* storage may be blocked: start from the defaults */ }
  return p as unknown as Params
}
function remember(p: Params) {
  try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k, v]) => !(IMAGE_KEYS as readonly string[]).includes(k) && JSON.stringify(v) !== JSON.stringify(DEFAULTS[k as keyof Params]))))) } catch { /* not essential */ }
}
const empty = (): Project => ({ params: remembered(), drawn: [], strokes: [], edits: [] })

class App {
  engine = new Engine()

  project = $state.raw<Project>(empty())
  image = $state.raw<{ name: string; width: number; height: number } | null>(null)
  result = $state.raw<Result | null>(null)
  /** Parameters the current result was made with: the page is drawn with matching settings */
  resultParams = $state.raw<Params>(DEFAULTS)
  preview = $state.raw<HTMLCanvasElement | null>(null)
  cropPreview = $state.raw<HTMLCanvasElement | null>(null)
  cropRect = $state<{ x: number; y: number; w: number; h: number }>({ ...FULL_CROP })

  loading = $state(false)
  busy = $state(false)
  message = $state<{ text: string; error: boolean } | null>(null)

  view = $state({ zoom: 1, x: 0.5, y: 0.5 })
  sourceTool = $state<SourceTool>('pan')
  resultTool = $state<ResultTool>('select')
  look = $state<Look>('page')
  /** Page on show: 0 is the picture, 1 the legend when it has its own page */
  sheet = $state(0)
  brush = $state(0.04)
  /** Selected place, in original-image coordinates, so the selection survives a new conversion */
  selected = $state.raw<Pt | null>(null)
  /** Palette colour being edited: its colour when picked, and the change made to it since, if any */
  picked = $state.raw<{ hex: string; edit: string | null } | null>(null)
  /** Shape drawn on the original that shows its handles */
  drawnId = $state<string | null>(null)
  /** The region change in progress, so that dragging in the colour picker makes one change, not dozens */
  private regionEdit: { id: string; area: number } | null = null

  // Side panel
  tab = $state<'picture' | 'page' | 'mine'>('picture')
  sections = $state<Record<string, boolean>>({
    main: true, regions: false, colours: false, image: false, paper: true, numbers: false, lines: false,
    framing: true, drawn: true, recoloured: true, edited: true, start: true,
  })
  /** Which picture a phone shows */
  pane = $state<'source' | 'result'>('result')

  private undoStack = $state.raw<Project[]>([])
  private redoStack = $state.raw<Project[]>([])
  canUndo = $derived(this.undoStack.length > 0)
  canRedo = $derived(this.redoStack.length > 0)
  private lastKey = ''
  private lastTime = 0

  /** Settings that came with a sample. They are not the person's own, so they go when the next image opens, unless changed. */
  lent = $state.raw<{ given: Params; own: Params } | null>(null)

  private running = false
  private queued: { draft: boolean } | null = null
  private previewKey = ''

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
  /** Everything done by hand on this image */
  changeCount = $derived.by(() => {
    const { params: p, drawn, strokes, edits } = this.project
    return drawn.length + (strokes.length ? 1 : 0) + edits.length + (p.crop.w < 0.9999 || p.crop.h < 0.9999 ? 1 : 0) + (p.rotate || p.flipH || p.flipV ? 1 : 0)
  })
  pages = $derived(this.result ? buildPages(this.result, { ...this.resultParams, ...LOOKS[this.look] }, this.image ?? undefined) : null)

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
    remember(this.own(next.params))
    this.convert(draft)
  }
  set<K extends keyof Params>(key: K, value: Params[K], live = false) {
    if (this.project.params[key] === value && live) return
    // The detail level is a shortcut that moves all region settings together
    const more = key === 'level' ? levelParams(value as number) : {}
    if (key === 'legend') this.sheet = value === 'page' ? 1 : 0 // show what was just asked for
    this.commit({ ...this.project, params: { ...this.project.params, ...more, [key]: value } }, key, live && !CHEAP.has(key))
  }
  patch(p: Partial<Params>) { this.commit({ ...this.project, params: { ...this.project.params, ...p } }) }
  private keepImage(p: Params): Params {
    const { crop, rotate, flipH, flipV } = this.project.params
    return { ...p, crop, rotate, flipH, flipV }
  }
  /** A style replaces what it defines; paper, own colours and image adjustments stay as they are. */
  applyStyle(style: Style) {
    this.lent = null
    const s = styleParams(style), { level, maxColors, minColorDistance, lineWidth, numberSize, numberMin, numberRepeat, numberBridge } = s
    this.patch({ style, level, maxColors, minColorDistance, lineWidth, numberSize, numberMin, numberRepeat, numberBridge, ...levelParams(level) })
  }
  resetSettings() {
    this.lent = null
    this.patch(this.keepImage(DEFAULTS))
    this.say('All settings are back to their defaults. Your changes to this image were kept.')
  }
  clearChanges() {
    this.commit({ params: { ...this.project.params, crop: { ...FULL_CROP }, rotate: 0, flipH: false, flipV: false }, drawn: [], strokes: [], edits: [] })
    this.deselect()
    this.say('Your changes were removed. Undo brings them back.')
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
    const shape = this.drawnId
    this.deselect()
    this.drawnId = shape
    this.project = p
    remember(this.own(p.params))
    this.convert(false)
  }

  // ---- Conversion -----------------------------------------------------------

  /** @param settings what suits this picture, for a sample. Page settings such as the paper stay the person's own. */
  async open(file: Parameters<typeof readImage>[0], name: string, settings?: Partial<Params>) {
    this.loading = true
    this.message = null
    try {
      const { rgba, original } = await readImage(file)
      await this.engine.send({ type: 'image', image: rgba })
      // Settings carry over to the next image; anything tied to places in the old one does not
      const own: Params = { ...this.own(this.project.params), crop: { ...FULL_CROP }, rotate: 0, flipH: false, flipV: false }
      const given = settings && { ...own, ...Object.fromEntries(Object.entries({ ...styleParams('standard'), ...settings }).filter(([k]) => !PAGE_KEYS.has(k as keyof Params) && !(IMAGE_KEYS as readonly string[]).includes(k))) } as Params
      this.lent = given ? { given, own } : null
      this.project = { params: given ?? own, drawn: [], strokes: [], edits: [] }
      this.undoStack = []; this.redoStack = []
      this.image = { name: name.replace(/\.[^.]+$/, '') || 'image', ...original }
      this.result = null; this.preview = null; this.previewKey = ''
      this.deselect()
      this.sourceTool = 'pan'; this.resultTool = 'select'
      this.view = { zoom: 1, x: 0.5, y: 0.5 }; this.sheet = 0
      this.convert(false)
      if (given) this.say('Opened with settings chosen for this picture. Yours come back with the next image.')
    } catch (e) { this.fail(e) } finally { this.loading = false }
  }

  /** Latest request wins: while one conversion runs, only the newest change waits. */
  convert(draft: boolean) {
    if (!this.image) return
    this.queued = { draft }
    if (!this.running) void this.pump()
  }
  private async pump() {
    this.running = true
    while (this.queued) {
      const { draft } = this.queued
      this.queued = null
      const project = this.project, p = project.params
      const key = JSON.stringify([p.crop, p.rotate, p.flipH, p.flipV, p.brightness, p.contrast, p.saturation, p.resolution, draft])
      const slow = setTimeout(() => (this.busy = true), 120)
      try {
        const image = this.image
        const r = await this.engine.send({ type: 'run', project, preview: key !== this.previewKey, draft })
        if (image === this.image) {
          if (r.preview) { this.preview = toCanvas(r.preview); this.previewKey = key }
          this.result = r.result!
          this.resultParams = p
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
  selectDrawn(id: string) { this.deselect(); this.sourceTool = 'pan'; this.drawnId = id }
  removeDrawn(id: string) {
    if (this.drawnId === id) this.drawnId = null
    this.commit({ ...this.project, drawn: this.project.drawn.filter((d) => d.id !== id) })
  }
  /** Points in artwork coordinates. Use one key for the whole drag. */
  reshapeDrawn(id: string, points: Pt[], key: string, draft: boolean) {
    this.commit({ ...this.project, drawn: this.project.drawn.map((d) => (d.id === id ? { ...d, points: points.map((p) => this.toOriginal(p)) } : d)) }, key, draft)
  }
  pick(index: number) {
    const c = this.result?.palette[index]
    this.deselect()
    this.sheet = 0
    if (c) this.picked = { hex: c.hex, edit: null }
  }
  deselect() { this.drawnId = null; this.selected = null; this.picked = null; this.regionEdit = null }

  recolourRegion(hex: string, fromPalette: boolean, live: boolean) {
    const r = this.result, q = this.selectedRegion
    if (!r || q < 0) return
    const last = this.project.edits.at(-1), area = r.regions[q].area
    // Keep adjusting the same change, unless the region has since joined a neighbour and so means something else
    if (last?.kind === 'region' && last.id === this.regionEdit?.id && (live || Math.abs(area / this.regionEdit.area - 1) < 0.01))
      return this.commit({ ...this.project, edits: [...this.project.edits.slice(0, -1), { ...last, color: hex, snap: fromPalette }] }, last.id)
    if (r.palette[r.regions[q].color].hex === hex) return
    const id = newId()
    this.regionEdit = { id, area }
    this.commit({ ...this.project, edits: [...this.project.edits, { id, kind: 'region', at: sampleRegion(r, q, this.resultParams), color: hex, snap: fromPalette }] }, id)
  }
  mergeRegions(into: number, from: number) {
    const s = (q: number) => sampleRegion(this.result!, q, this.resultParams)
    this.addEdit({ id: newId(), kind: 'merge', into: s(into), from: s(from) })
  }
  splitRegion(region: number, line: Pt[]) {
    this.addEdit({ id: newId(), kind: 'split', at: sampleRegion(this.result!, region, this.resultParams), line: line.map((p) => this.toOriginal(p)) })
  }
  /** Change the picked colour everywhere. Successive changes in one go are a single change. */
  replaceColour(hex: string, existing: boolean) {
    const p = this.picked, c = this.result?.palette[this.pickedIndex], last = this.project.edits.at(-1)
    if (!p || !c) return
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
    this.addEdit({ id: newId(), kind: 'remove', color: c.hex })
    this.deselect()
    this.say('Colour removed. Its regions took the closest remaining colours.')
  }

  // ---- Crop -----------------------------------------------------------------

  async startCrop() {
    const p = { ...this.project.params, crop: { ...FULL_CROP } }
    const a = toArt(p, [this.project.params.crop.x, this.project.params.crop.y])
    const b = toArt(p, [this.project.params.crop.x + this.project.params.crop.w, this.project.params.crop.y + this.project.params.crop.h])
    this.cropRect = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) }
    try {
      const r = await this.engine.send({ type: 'preview', params: { ...p, resolution: 900 } })
      this.cropPreview = toCanvas(r.preview!)
      this.sourceTool = 'crop'
      this.view = { zoom: 1, x: 0.5, y: 0.5 }
    } catch (e) { this.fail(e) }
  }
  endCrop(apply: boolean) {
    if (apply) {
      const full = { ...this.project.params, crop: FULL_CROP }, { x, y, w, h } = this.cropRect
      const a = toOriginal(full, [x, y]), b = toOriginal(full, [x + w, y + h])
      this.patch({ crop: { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) } })
    }
    this.sourceTool = 'pan'
    this.cropPreview = null
  }
}

export const app = new App()
