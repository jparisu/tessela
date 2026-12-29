import { describe, expect, it } from 'vitest'
import { packRuns, unpackRuns } from '../src/engine/frozen'
import { toOriginal } from '../src/engine/geometry'
import { Pipeline } from '../src/engine/pipeline'
import { sampleRegion } from '../src/engine/samples'
import type { Area, Edit, Params, Project, Pt, Result } from '../src/engine/types'
import { area, box, hexAt, image, noisy, paint, project, quadrants, regionAt, run } from './helpers'

/** Two blobs joined by a thin bridge, on grey */
const dumbbell = (ring = false) => image(300, 200, (x, y) =>
  Math.hypot(x - 80, y - 100) < 50 || Math.hypot(x - 220, y - 100) < 50 || (Math.abs(y - 100) < 6 && x > 80 && x < 220) || (ring && Math.abs(y - 60) < 6 && x > 90 && x < 210) ? [230, 90, 40] : [200, 205, 210])
let made = 0
const pipe = (img = noisy()) => { const pl = new Pipeline(); pl.setImage(img); return pl }
const freeze = (pl: Pipeline, p: Project, a: Area): Project => {
  const with_ = { ...p, areas: [...p.areas, a] }, frozen = pl.freeze(with_, { area: a.id }, 'f' + a.id + made++)!
  return { ...p, areas: [...p.areas, { ...a, frozen }] }
}
/** Borders and colours inside a box, as a comparable list */
const inside = (r: Result, [x0, y0, x1, y1]: number[]) => {
  const out: string[] = [], c = paint(r)
  for (let y = Math.ceil(y0 * r.height); y < y1 * r.height - 2; y++) for (let x = Math.ceil(x0 * r.width); x < x1 * r.width - 2; x++) {
    const i = y * r.width + x
    out.push(`${c[i]}${+(r.regionMap[i] !== r.regionMap[i + 1])}${+(r.regionMap[i] !== r.regionMap[i + r.width])}`)
  }
  return out
}
const same = (a: Result, b: Result) => { expect(b.palette.map((c) => c.hex)).toEqual(a.palette.map((c) => c.hex)); expect(paint(b)).toEqual(paint(a)); expect(b.regions.length).toBe(a.regions.length) }

describe('framing never changes the conversion', () => {
  const plain = run(noisy(), project())
  const looks = (view: Partial<Params>) => {
    const p = project(view), r = run(noisy(), p)
    let wrong = 0, seen = 0
    for (let y = 4; y < r.height; y += 9) for (let x = 4; x < r.width; x += 9) {
      const at: Pt = [(x + 0.5) / r.width, (y + 0.5) / r.height], [u, v] = toOriginal(p.params, at)
      seen++
      if (hexAt(r, ...at) !== hexAt(plain, u, v)) wrong++
    }
    return { r, wrong: wrong / seen }
  }
  it.each<[string, Partial<Params>]>([
    ['rotation', { rotate: 90 }], ['half a turn', { rotate: 180 }], ['a flip', { flipH: true }], ['all together', { rotate: 270, flipV: true, crop: { x: 0.2, y: 0.1, w: 0.6, h: 0.7 } }],
    ['a level horizon', { angle: 7, aspect: 1.5 }], ['levelled, turned, flipped and cropped', { angle: -20, aspect: 1.5, rotate: 90, flipH: true, crop: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 } }], ['a stretch', { stretch: 140 }],
    ['another paper', { paper: 'a2' }], ['a small paper, upright', { paper: 'a6', orientation: 'portrait', margin: 0 }],
  ])('%s', (_, view) => expect(looks(view).wrong).toBeLessThan(0.01))
  it('a crop keeps regions and colours, and numbers what is left from 1', () => {
    const { r, wrong } = looks({ crop: { x: 0.25, y: 0.25, w: 0.4, h: 0.5 } })
    expect(wrong).toBeLessThan(0.02)
    expect(new Set(r.regions.map((g) => g.color)).size).toBe(r.palette.length)
    expect(r.width / r.height).toBeCloseTo((240 * 0.4) / (160 * 0.5), 1)
    const known = new Set(plain.palette.map((c) => c.hex))
    for (const c of r.palette) expect(known.has(c.hex)).toBe(true)
  })
  it('converts again for the crop when asked', () => {
    const crop = { x: 0.25, y: 0.25, w: 0.4, h: 0.5 }, p = project({ crop })
    p.params.basis = { ...p.params.basis, crop }
    expect(run(noisy(), p).regions.length).toBeGreaterThan(run(noisy(), project({ crop })).regions.length)
  })
  it('finds a region again that was changed while partly cropped away', () => {
    const crop = { x: 0, y: 0, w: 0.6, h: 0.6 }, p = project({ crop }), r = run(quadrants(), p)
    const e: Edit = { id: '1', kind: 'region', at: sampleRegion(r, regionAt(r, 0.95, 0.95), p.params), color: '#ff00ff', snap: false }
    const whole = run(quadrants(), project({}, { edits: [e] }))
    expect(whole.issues).toEqual([])
    expect(hexAt(whole, 0.9, 0.9)).toBe('#ff00ff')
  })
})

describe('frozen areas', () => {
  const B = [0.2, 0.2, 0.7, 0.75], a = area(box(B[0], B[1], B[2], B[3]), 'none')
  const start = project({ detail: 60 })
  it('stores runs of any length', () => {
    const v = Int32Array.from({ length: 70000 }, (_, i) => (i < 40000 ? -1 : i % 700 < 300 ? 200 : i % 7))
    expect(unpackRuns(packRuns(v), v.length)).toEqual(v)
  })
  it('freezing alone changes nothing', () => {
    const pl = pipe(), before = pl.run(start)
    same(before, pl.run(freeze(pl, start, a)))
    for (const other of [{ ...a, covers: 'outside' as const }, { ...a, use: 'single' as const }, { ...a, use: 'detail' as const, level: 85, outline: true }, area([], 'none', { covers: 'rest' })]) {
      const p = { ...start, areas: [other] }, was = pl.run(p)
      same(was, pl.run(freeze(pl, start, other)))
    }
  })
  it.each<[string, Partial<Params>]>([
    ['less detail', { detail: 10, minArea: 200, minWidth: 6 }], ['more detail', { detail: 90, minArea: 6, minWidth: 1 }], ['fewer colours', { maxColors: 4 }], ['another method', { method: 'kmeans' }],
    ['black and white', { saturation: -100 }], ['only my colours', { colorMode: 'only', lockedColors: ['#ff0000', '#00ff00', '#0000ff'] }], ['very different colours', { minColorDistance: 30 }],
  ])('keeps regions and colours inside with %s', (_, change) => {
    const pl = pipe(), before = pl.run(start), p = freeze(pl, start, a)
    const r = pl.run({ ...p, params: { ...p.params, ...change } })
    expect(inside(r, B)).toEqual(inside(before, B))
    const free = pl.run({ ...start, params: { ...start.params, ...change } })
    expect(paint(r)).not.toEqual(paint(before))
    if (change.maxColors) expect(r.palette.length).toBeLessThanOrEqual(Math.max(change.maxColors, before.palette.length))
    // Far from the frozen part, a pure change of detail does what it does without one
    if (change.detail === 10) expect(r.regions.length).toBeGreaterThan(free.regions.length)
    for (const g of r.arcs) if (g.l >= 0 && g.r >= 0 && r.regions[g.l].frozen === 'no' && r.regions[g.r].frozen === 'no') expect(r.regions[g.l].color).not.toBe(r.regions[g.r].color)
  })
  it('works together with a crop, a rotation and another working size', () => {
    const pl = pipe(), before = pl.run(start), p = freeze(pl, start, a)
    const v = { rotate: 90 as const, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, detail: 5, resolution: 700 }, r = pl.run({ ...p, params: { ...p.params, ...v } })
    let wrong = 0, n = 0
    for (let y = 0; y < r.height; y += 5) for (let x = 0; x < r.width; x += 5) {
      const q: Pt = [(x + 0.5) / r.width, (y + 0.5) / r.height], [u, w] = toOriginal({ ...start.params, ...v }, q)
      if (u < B[0] || w < B[1] || u > B[2] || w > B[3]) continue
      n++; if (hexAt(r, ...q) !== hexAt(before, u, w)) wrong++
      expect(r.frozen![y * r.width + x]).toBe(1)
    }
    expect(n).toBeGreaterThan(100); expect(wrong / n).toBeLessThan(0.02)
  })

  const pl = pipe(quadrants()), base = pl.run(project())
  const at = (r: Result, u: number, v: number) => sampleRegion(r, regionAt(r, u, v), project().params)
  const RED = hexAt(base, 0.1, 0.1), GREEN = hexAt(base, 0.75, 0.25)
  const icy = freeze(pl, project(), area(box(0.02, 0.02, 0.48, 0.48), 'none'))
  it('refuses to recolour, cut or swallow a frozen region, and says so', () => {
    const edits: Edit[] = [
      { id: 'c', kind: 'region', at: at(base, 0.1, 0.1), color: '#00ffff', snap: false }, { id: 's', kind: 'split', at: at(base, 0.1, 0.1), line: [[0.1, 0], [0.1, 0.51]] },
      { id: 'm', kind: 'merge', into: at(base, 0.75, 0.25), from: at(base, 0.1, 0.1) }, { id: 'p', kind: 'palette', from: RED, to: '#112233' }, { id: 'r', kind: 'remove', color: RED },
    ]
    const r = pl.run({ ...icy, edits })
    same(base, r)
    expect(r.issues.map((i) => i.id).sort()).toEqual(['c', 'm', 'p', 'r', 's'])
    expect(r.issues.every((i) => /frozen/i.test(i.message) && !i.soft)).toBe(true)
  })
  it('lets a frozen region take over a neighbour', () => {
    const r = pl.run({ ...icy, edits: [{ id: 'm', kind: 'merge', into: at(base, 0.1, 0.1), from: at(base, 0.75, 0.25) }] })
    expect(r.issues).toEqual([])
    expect(regionAt(r, 0.75, 0.25)).toBe(regionAt(r, 0.1, 0.1))
    expect(r.regions[regionAt(r, 0.75, 0.25)].frozen).toBe('part')
  })
  it('changes a colour elsewhere and keeps it in the frozen part', () => {
    // Freeze the left half; blue there and, after the merge, also at the right
    const p = project({}, { edits: [{ id: 'm', kind: 'palette', from: GREEN, to: RED }] })
    const q = freeze(pl, p, area(box(0, 0, 0.5, 0.5), 'none')), was = pl.run(p)
    same(was, pl.run(q))
    const r = pl.run({ ...q, edits: [...q.edits, { id: 'x', kind: 'palette', from: RED, to: '#123456' }] })
    expect(hexAt(r, 0.1, 0.1)).toBe(RED)
    expect(r.issues.map((i) => [i.id, !!i.soft])).toEqual(expect.arrayContaining([['x', expect.any(Boolean)]]))
  })
  it('keeps changes made before freezing, silently', () => {
    const p = project({}, { edits: [{ id: 'c', kind: 'region', at: at(base, 0.1, 0.1), color: '#00ffff', snap: false }] })
    const q = freeze(pl, p, area(box(0.02, 0.02, 0.48, 0.48), 'none'))
    const r = pl.run(q)
    expect(r.issues).toEqual([]); expect(hexAt(r, 0.1, 0.1)).toBe('#00ffff')
    const gone = pl.run({ ...q, edits: [] }) // also when the change itself is deleted
    expect(hexAt(gone, 0.1, 0.1)).toBe('#00ffff')
  })
  it('tells when an area lies on a frozen part', () => {
    const r = pl.run({ ...icy, areas: [...icy.areas, area(box(0.1, 0.1, 0.4, 0.4), 'single', { id: 'z' })] })
    same(base, r); expect(r.issues.map((i) => i.id)).toEqual(['z'])
  })
  it('freezes a single region by a point in it', () => {
    const f = pl.freeze(project(), { at: [0.75, 0.75] }, 'f')!
    expect(f.colors).toHaveLength(1)
    const r = pl.run(project({ saturation: -100 }, { areas: [area([], 'none', { frozen: f })] }))
    expect(hexAt(r, 0.75, 0.75)).toBe(hexAt(base, 0.75, 0.75)); expect(r.regions[regionAt(r, 0.75, 0.75)].frozen).toBe('all')
  })
})

describe('cutting a region in two', () => {
  const p = project(), r0 = run(dumbbell(), p), L: Pt = [80 / 300, 0.5], R: Pt = [220 / 300, 0.5]
  const cut = (x = 0.5, id = 'k', y0 = 0.44, y1 = 0.56): Edit => ({ id, kind: 'split', at: sampleRegion(r0, regionAt(r0, ...L), p.params), line: [[x, y0], [x, y1]] })
  const apart = (r: Result) => regionAt(r, ...L) !== regionAt(r, ...R)
  const recolour = (r: Result, at: Pt, color: string, id = 'c'): Edit => ({ id, kind: 'region', at: sampleRegion(r, regionAt(r, ...at), p.params), color, snap: false })
  it('separates two parts joined by a thin bridge, with the same colour', () => {
    expect(apart(r0)).toBe(false)
    const r = run(dumbbell(), project({}, { edits: [cut()] }))
    expect(r.issues).toEqual([]); expect(apart(r)).toBe(true); expect(hexAt(r, ...L)).toBe(hexAt(r, ...R))
  })
  it('stays separate when the region was recoloured before, or both parts get one colour after', () => {
    const c = recolour(r0, L, '#3366ff')
    const r = run(dumbbell(), project({}, { edits: [c, cut()] }))
    expect(apart(r)).toBe(true); expect(hexAt(r, ...R)).toBe('#3366ff')
    const r2 = run(dumbbell(), project({}, { edits: [cut(), recolour(r, L, '#00aa00', '1'), recolour(r, R, '#00aa00', '2')] }))
    expect(hexAt(r2, ...L)).toBe('#00aa00'); expect(hexAt(r2, ...R)).toBe('#00aa00'); expect(apart(r2)).toBe(true)
    const all = run(dumbbell(), project({}, { edits: [cut(), { id: 'p', kind: 'palette', from: hexAt(r0, ...L), to: '#abcdef' }] }))
    expect(hexAt(all, ...L)).toBe('#abcdef'); expect(apart(all)).toBe(true)
  })
  it('also through a third region of the same colour', () => {
    const r = run(dumbbell(), project({}, { edits: [cut()] })), bg = regionAt(r, 0.5, 0.05)
    const same = run(dumbbell(), project({}, { edits: [cut(), { id: 'c', kind: 'region', at: sampleRegion(r, bg, p.params), color: hexAt(r, ...L), snap: true }] }))
    expect(apart(same)).toBe(true)
  })
  it('merging joins them again', () => {
    const r = run(dumbbell(), project({}, { edits: [cut()] })), s = (q: Pt) => sampleRegion(r, regionAt(r, ...q), p.params)
    expect(apart(run(dumbbell(), project({}, { edits: [cut(), { id: 'm', kind: 'merge', into: s(L), from: s(R) }] })))).toBe(false)
  })
  it('needs one cut per bridge, and says so', () => {
    const one = run(dumbbell(true), project({}, { edits: [cut()] }))
    expect(apart(one)).toBe(false); expect(one.issues).toMatchObject([{ id: 'k', soft: true }])
    const two = run(dumbbell(true), project({}, { edits: [cut(), cut(0.5, 'k2', 0.24, 0.36)] }))
    expect(two.issues).toEqual([]); expect(apart(two)).toBe(true)
  })
  it('survives freezing the two parts one by one', () => {
    const pl = pipe(dumbbell()); let q = project({}, { edits: [cut()] }); pl.run(q)
    for (const [id, at] of [['l', L], ['r', R]] as const) q = { ...q, areas: [...q.areas, area([], 'none', { id, frozen: pl.freeze(q, { at }, id)! })] }
    const r = pl.run({ ...q, params: { ...q.params, detail: 20 } })
    expect(r.issues).toEqual([]); expect(apart(r)).toBe(true); expect(hexAt(r, ...L)).toBe(hexAt(r, ...R))
  })
})

describe('detail levels by area', () => {
  const img = noisy(), base = { detail: 35, minArea: 30 }, left = box(-0.1, -0.1, 0.5, 1.1)
  const count = (r: Result, x0: number, x1: number) => new Set(Array.from(r.regionMap).filter((_, i) => (i % r.width) >= x0 * r.width && (i % r.width) < x1 * r.width)).size
  const plain = run(img, project(base))
  const at = (level: number | null, more: Partial<Area> = {}) => run(img, project(base, { areas: [area(left, 'detail', { level, ...more })] }))
  it('follow the level, both ways', () => {
    const n = [5, 70, 95].map((l) => count(at(l), 0, 0.45))
    expect([...n].sort((a, b) => a - b)).toEqual(n); expect(n[2]).toBeGreaterThan(1.5 * n[0])
  })
  it('the level of the picture, or none, changes nothing', () => { same(plain, at(50)); same(plain, at(null)) })
  it('leave the rest of the picture alone', () => {
    // Borders only: the palette is shared, so a colour may shift a little
    const edges = (r: Result) => { let n = 0, k = 0; for (let y = 2; y < r.height - 2; y++) for (let x = Math.ceil(r.width * 0.62); x < r.width - 2; x++) { const i = y * r.width + x, j = i + 1; k++; if ((r.regionMap[i] !== r.regionMap[j]) !== (plain.regionMap[i] !== plain.regionMap[j])) n++ } return n / k }
    expect(edges(at(95))).toBeLessThan(0.035)
  })
  it('the other side of an area, and the rest of the picture', () => {
    expect(count(at(90, { covers: 'outside' }), 0.55, 1)).toBeGreaterThan(count(plain, 0.55, 1)); expect(count(at(90, { covers: 'outside' }), 0, 0.45)).toBeLessThanOrEqual(count(plain, 0, 0.45) + 2)
    const three = [area(box(0, 0, 0.33, 1), 'detail', { level: 5 }), area(box(0.66, 0, 1, 1), 'detail', { id: 'b', level: 5 }), area([], 'detail', { id: 'r', covers: 'rest', level: 95 })]
    const r = run(img, project(base, { areas: three }))
    expect(count(r, 0.36, 0.63)).toBeGreaterThan(2 * count(r, 0, 0.3)); expect(count(r, 0.36, 0.63)).toBeGreaterThan(2 * count(r, 0.7, 1))
  })
  it('the brush paints over areas, and its eraser uncovers them', () => {
    const areas = [area(left, 'detail', { level: 90 })], s = { radius: 0.6, points: [[0.2, 0.5]] as Pt[] }
    expect(count(run(img, project(base, { areas, strokes: [{ ...s, level: 5 }] })), 0, 0.45)).toBeLessThan(count(at(90), 0, 0.45))
    same(at(90), run(img, project(base, { areas, strokes: [{ ...s, level: 5 }, { ...s, radius: 2, level: null }] })))
  })
  it('a fixed outline is not crossed', () => {
    const r = at(null, { outline: true, points: box(0.3, 0.3, 0.7, 0.7) }), W = r.width
    const y = Math.round(r.height * 0.5), x = Math.round(W * 0.3)
    expect(r.regionMap[y * W + x - 3]).not.toBe(r.regionMap[y * W + x + 3])
  })
})
