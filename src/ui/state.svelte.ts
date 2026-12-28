import { buildPages } from '../export/scene'
import { toArt, toOriginal } from '../engine/geometry'
import { sampleRegion } from '../engine/samples'
import { DEFAULTS, presetParams } from '../engine/schema'
import type { Edit, Params, Project, Pt, Result } from '../engine/types'
import type { RGBA } from '../engine/prepare'
import { Engine, readImage, toCanvas } from './client'

export type SourceTool = 'pan' | 'lasso' | 'polygon' | 'rect' | 'ellipse' | 'more' | 'less' | 'erase' | 'pick' | 'crop'
export type ResultTool = 'select' | 'merge' | 'split'
export type Look = 'page' | 'coloured' | 'overlay'

const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 }
/** Parameters that only change how the page is drawn; they are cheap enough to skip the draft copy */
const CHEAP = new Set<keyof Params>(['lineColor', 'lineWidth', 'lineStyle', 'frame', 'numbers', 'numberColor', 'numberSize', 'numberMin', 'numberBold', 'numberRepeat', 'numberBridge', 'tinyRegions', 'fill', 'tint', 'legend', 'dpi'])
export const newId = () => Math.random().toString(36).slice(2, 9)
const empty = (): Project => ({ params: { ...DEFAULTS }, drawn: [], strokes: [], edits: [] })

class App {
  engine = new Engine()

  project = $state.raw<Project>(empty())
  preset = $state<string | null>('standard')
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
  brush = $state(0.04)
  /** Selected place, in original-image coordinates, so the selection survives a new conversion */
  selected = $state.raw<Pt | null>(null)
  highlightColor = $state<number | null>(null)

  private undoStack = $state.raw<Project[]>([])
  private redoStack = $state.raw<Project[]>([])
  canUndo = $derived(this.undoStack.length > 0)
  canRedo = $derived(this.redoStack.length > 0)
  private lastKey = ''
  private lastTime = 0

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
  pages = $derived(this.result ? buildPages(this.result, { ...this.resultParams, ...(this.look === 'coloured' ? { fill: 'full' as const } : {}) }) : null)

  // ---- Changing the project -------------------------------------------------

  /** Every change goes through here. Repeated changes with the same key become one undo step. */
  commit(next: Project, key = '', draft = false) {
    const now = performance.now()
    if (!key || key !== this.lastKey || now - this.lastTime > 900) {
      this.undoStack = [...this.undoStack.slice(-99), this.project]
      this.redoStack = []
    }
    this.lastKey = key
    this.lastTime = now
    this.project = next
    this.convert(draft)
  }
  set<K extends keyof Params>(key: K, value: Params[K], live = false) {
    if (this.project.params[key] === value && live) return
    if (this.preset && key in presetParams(this.preset)) this.preset = null
    this.commit({ ...this.project, params: { ...this.project.params, [key]: value } }, key, live && !CHEAP.has(key))
  }
  patch(p: Partial<Params>) { this.commit({ ...this.project, params: { ...this.project.params, ...p } }) }
  applyPreset(id: string) { this.preset = id; this.patch(presetParams(id)) }
  resetParams() {
    this.preset = 'standard'
    const { crop, rotate, flipH, flipV } = this.project.params
    this.patch({ ...DEFAULTS, crop, rotate, flipH, flipV })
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
    this.preset = null
    this.project = p
    this.convert(false)
  }

  // ---- Conversion -----------------------------------------------------------

  async open(file: Blob, name: string) {
    this.loading = true
    this.message = null
    try {
      const rgba: RGBA = await readImage(file)
      await this.engine.send({ type: 'image', image: rgba })
      // Settings carry over to the next image; anything tied to places in the old one does not
      this.project = { params: { ...this.project.params, crop: { ...FULL_CROP }, rotate: 0, flipH: false, flipV: false }, drawn: [], strokes: [], edits: [] }
      this.undoStack = []; this.redoStack = []
      this.image = { name: name.replace(/\.[^.]+$/, '') || 'image', width: rgba.width, height: rgba.height }
      this.result = null; this.preview = null; this.previewKey = ''
      this.selected = null
      this.sourceTool = 'pan'; this.resultTool = 'select'
      this.view = { zoom: 1, x: 0.5, y: 0.5 }
      this.convert(false)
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

  recolourRegion(region: number, hex: string, fromPalette: boolean) {
    this.addEdit({ id: newId(), kind: 'region', at: sampleRegion(this.result!, region, this.resultParams), color: hex, snap: fromPalette })
  }
  mergeRegions(into: number, from: number) {
    const s = (q: number) => sampleRegion(this.result!, q, this.resultParams)
    this.addEdit({ id: newId(), kind: 'merge', into: s(into), from: s(from) })
  }
  splitRegion(region: number, line: Pt[]) {
    this.addEdit({ id: newId(), kind: 'split', at: sampleRegion(this.result!, region, this.resultParams), line: line.map((p) => this.toOriginal(p)) })
  }
  /** Changing a colour again updates the same change instead of stacking a second one. */
  replaceColour(index: number, hex: string) {
    const c = this.result!.palette[index]
    if (c.hex === hex) return
    const old = this.project.edits.find((e) => e.id === c.editId)
    if (old?.kind === 'palette' && old.to === c.hex)
      this.commit({ ...this.project, edits: this.project.edits.map((e) => (e === old ? { ...old, to: hex } : e)) }, 'palette' + old.id)
    else this.addEdit({ id: newId(), kind: 'palette', from: c.hex, to: hex })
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
