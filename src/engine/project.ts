import { normaliseHex } from './color'
import { unpackRuns } from './frozen'
import { PAPERS } from './paper'
import { DEFAULTS, FIELDS, STYLES } from './schema'
import type { Area, Basis, Edit, Frozen, Params, Project, Pt, Rect, Samples, Stroke } from './types'

/** The newest kind of file this app reads. A project says which kind it needs: 2 only when it was made step by step */
export const VERSION = 2
export const versionOf = (p: Project) => (p.flow === 'steps' ? 2 : 1)
export interface SavedProject {
  app: 'tessela'
  version: number
  saved: string
  /** `file` is the name of the picture inside the project file */
  image: { name: string; file: string; type: string; width: number; height: number }
  project: Project
  /** The complete result when it was saved. If a later version of the app converts differently, it can be kept. */
  result?: Frozen
}

// A project file may come from anyone. Everything is checked and copied field by field, so that nothing unexpected
// reaches the page, the downloads or the settings kept in the browser.
class Bad extends Error { constructor(what: string) { super(`This project file is damaged (${what}).`) } }
type Any = Record<string, unknown>
const obj = (v: unknown, what: string): Any => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(what); return v as Any }
const list = (v: unknown, what: string, most = 20000): unknown[] => { if (!Array.isArray(v) || v.length > most) throw new Bad(what); return v }
const num = (v: unknown, what: string, min = -1e6, max = 1e6): number => { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Bad(what); return v }
const str = (v: unknown, what: string, most = 300): string => { if (typeof v !== 'string' || v.length > most) throw new Bad(what); return v }
const hex = (v: unknown, what: string): string => { const h = typeof v === 'string' ? normaliseHex(v) : null; if (!h) throw new Bad(what); return h }
const one = <T extends string>(v: unknown, of: readonly T[], what: string): T => { if (!of.includes(v as T)) throw new Bad(what); return v as T }
const name = (v: unknown, what: string): string => { const s = str(v, what, 40); if (!/^[\w-]+$/.test(s)) throw new Bad(what); return s }
const pts = (v: unknown, what: string): Pt[] => list(v, what).map((p) => { const q = list(p, what, 2); return [num(q[0], what, -10, 10), num(q[1], what, -10, 10)] })
const rect = (v: unknown, what: string): Rect => { const r = obj(v, what), w = num(r.w, what, 0.001, 1.0001), h = num(r.h, what, 0.001, 1.0001); return { x: num(r.x, what, -0.0001, 1 - w + 0.0001), y: num(r.y, what, -0.0001, 1 - h + 0.0001), w, h } }
const samples = (v: unknown): Samples => { const s = obj(v, 'a change'), p = pts(s.pts, 'a change'); if (!p.length) throw new Bad('a change'); return { pts: p, cell: num(s.cell, 'a change', 0, 1) } }
const ORIGINS = ['auto', 'locked', 'edited'] as const

/** Settings of any version: what is missing or out of range falls back to its default */
export function readParams(v: unknown): Params {
  const s = obj(v, 'settings'), p = structuredClone(DEFAULTS) as unknown as Any
  for (const f of FIELDS) {
    const x = s[f.key]
    if (f.type === 'range') { if (typeof x === 'number' && Number.isFinite(x)) p[f.key] = Math.min(f.max!, Math.max(f.min!, x)) }
    else if (f.type === 'toggle') { if (typeof x === 'boolean') p[f.key] = x }
    else if (f.type === 'color') p[f.key] = (typeof x === 'string' && normaliseHex(x)) || p[f.key]
    else if (f.options!.some((o) => o.value === x)) p[f.key] = x
  }
  if (STYLES.some((x) => x.id === s.style)) p.style = s.style
  if (['auto', 'mixed', 'only'].includes(s.colorMode as string)) p.colorMode = s.colorMode
  if (Array.isArray(s.lockedColors)) p.lockedColors = s.lockedColors.slice(0, 200).map((c) => hex(c, 'your colours'))
  if ([0, 90, 180, 270].includes(s.rotate as number)) p.rotate = s.rotate
  p.flipH = s.flipH === true; p.flipV = s.flipV === true
  if (s.crop) p.crop = rect(s.crop, 'crop')
  if (typeof s.aspect === 'number' && s.aspect > 0.001 && s.aspect < 1000) p.aspect = s.aspect
  if (s.basis) {
    const b = obj(s.basis, 'settings')
    p.basis = { crop: rect(b.crop, 'crop'), paper: one(b.paper, Object.keys(PAPERS), 'paper'), paperW: num(b.paperW, 'paper', 10, 5000), paperH: num(b.paperH, 'paper', 10, 5000), margin: num(b.margin, 'paper', 0, 500) } satisfies Basis
  }
  return p as unknown as Params
}
function readFrozen(v: unknown): Frozen {
  const what = 'a frozen part', f = obj(v, what), w = num(f.w, what, 1, 4000), h = num(f.h, what, 1, 4000), runs = str(f.runs, what, 4e7)
  if (!Number.isInteger(w) || !Number.isInteger(h) || !/^[A-Za-z0-9+/]*={0,2}$/.test(runs)) throw new Bad(what)
  const colors = list(f.colors, what, 1e6).map((c) => { const o = obj(c, what); return { hex: hex(o.hex, what), origin: one(o.origin, ORIGINS, what) } })
  const keeps = f.keeps === undefined ? 'both' : one(f.keeps, ['regions', 'colours', 'both'] as const, what)
  const out: Frozen = { id: name(f.id, what), ...(keeps !== 'both' && { keeps }), w, h, crop: rect(f.crop, what), runs, colors, done: list(f.done, what).map((d) => name(d, what)) }
  let v2: Int32Array
  try { v2 = unpackRuns(runs, w * h) } catch { throw new Bad(what) }
  for (const q of v2) if (q >= colors.length || q < -1) throw new Bad(what)
  return out
}
function readArea(v: unknown): Area {
  const what = 'an area', a = obj(v, what), covers = one(a.covers, ['inside', 'outside', 'rest', 'all'] as const, what)
  return {
    id: name(a.id, what), points: pts(a.points, what), covers, use: one(a.use, ['none', 'single', 'detail'] as const, what),
    level: a.level === null ? null : num(a.level, what, 0, 100), outline: a.outline === true, ...(a.colors !== undefined && { colors: Math.round(num(a.colors, what, 1, 60)) }), ...(a.frozen ? { frozen: readFrozen(a.frozen) } : {}),
  }
}
function readStroke(v: unknown): Stroke {
  const what = 'a detail mark', s = obj(v, what), p = pts(s.points, what)
  if (!p.length) throw new Bad(what)
  return { points: p, radius: num(s.radius, what, 0, 2), level: s.level === null ? null : num(s.level, what, 0, 100) }
}
function readEdit(v: unknown): Edit {
  const what = 'a change', e = obj(v, what), id = name(e.id, what)
  switch (e.kind) {
    case 'palette': return { id, kind: 'palette', from: hex(e.from, what), to: hex(e.to, what) }
    case 'remove': return { id, kind: 'remove', color: hex(e.color, what) }
    case 'region': return { id, kind: 'region', at: samples(e.at), color: hex(e.color, what), snap: e.snap === true }
    case 'merge': return { id, kind: 'merge', into: samples(e.into), from: samples(e.from) }
    case 'split': return { id, kind: 'split', at: samples(e.at), line: pts(e.line, what) }
    default: throw new Bad(what)
  }
}
export function readProject(v: unknown): SavedProject {
  const s = obj(v, 'project')
  if (s.app !== 'tessela') throw new Error('This is not a Tessela project.')
  if (num(s.version, 'version') > VERSION) throw new Error('This project was saved by a newer version of Tessela. Reload the page to update, then open it again.')
  const i = obj(s.image, 'image'), p = obj(s.project, 'project'), type = str(i.type, 'image')
  if (type && !/^image\/[\w.+-]+$/.test(type)) throw new Bad('image')
  return {
    app: 'tessela', version: num(s.version, 'version'), saved: str(s.saved, 'date'),
    image: { name: str(i.name, 'image'), file: str(i.file, 'image'), type, width: num(i.width, 'image', 1), height: num(i.height, 'image', 1) },
    project: {
      ...(p.flow === 'steps' && { flow: 'steps' as const }),
      params: readParams(p.params), areas: list(p.areas, 'an area', 2000).map(readArea), strokes: list(p.strokes, 'a detail mark').map(readStroke), edits: list(p.edits, 'a change').map(readEdit),
    },
    ...(s.result ? { result: readFrozen(s.result) } : {}),
  }
}
