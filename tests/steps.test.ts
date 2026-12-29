import { describe, expect, it } from 'vitest'
import { release } from '../src/engine/frozen'
import { Pipeline } from '../src/engine/pipeline'
import { sampleRegion } from '../src/engine/samples'
import { levelParams } from '../src/engine/schema'
import type { Area, Edit, Keeps, Params, Project, Pt, Result } from '../src/engine/types'
import { area, box, hexAt, image, noisy, paint, project, quadrants, regionAt } from './helpers'

const pipe = (img = noisy()) => { const pl = new Pipeline(); pl.setImage(img); return pl }
const steps = (p: Partial<Params> = {}, rest: Partial<Project> = {}): Project => ({ ...project({ alike: 0, ...p }, rest), flow: 'steps' })
let made = 0
/** A freeze as the app keeps it, over whatever `what` means */
const freeze = (pl: Pipeline, p: Project, what: Parameters<Pipeline['freeze']>[1], keeps: Keeps): Project => {
  const f = pl.freeze(p, what, 'f' + made++, keeps)!
  return { ...p, areas: [...p.areas, { ...area([], 'none'), id: 'x' + made, covers: what === 'all' ? 'all' : 'inside', frozen: f }] }
}
const at = (r: Result, p: Project, u: number, v: number) => sampleRegion(r, regionAt(r, u, v), p.params)
const level = (l: number) => ({ level: l, ...levelParams(l), alike: 0 })
const sameMap = (a: Result, b: Result) => expect(b.regionMap).toEqual(a.regionMap)

describe('first the regions, then the colours', () => {
  const pl = pipe(), plain = pl.run(steps())
  it.each<[string, Partial<Params>]>([['few colours', { maxColors: 3 }], ['many colours', { maxColors: 40, minColorDistance: 0 }], ['only distinct colours', { minColorDistance: 30 }], ['own pencils', { colorMode: 'only', lockedColors: ['#000000', '#ffffff'] }]])('%s move no border', (_, p) => {
    const r = pl.run(steps(p))
    sameMap(plain, r)
    expect(r.regions.length).toBe(plain.regions.length)
  })
  it('shows the same regions before any colour is chosen, each in its own average colour', () => {
    const r = pl.run(steps(), 'regions')
    sameMap(plain, r)
    expect(r.palette.length).toBe(r.regions.length)
    expect(r.labels).toEqual([])
  })
  it('keeps the border between neighbours of one colour until they are to be joined, and a cut even then', () => {
    const q = pipe(quadrants()), own: Partial<Params> = { colorMode: 'only', lockedColors: ['#cc2222'] }
    const apart = q.run(steps(own))
    expect(apart.regions.length).toBe(5)
    expect(q.run(steps({ ...own, joinSame: true })).regions.length).toBe(1)
    const p = steps(own), cut: Edit = { id: 'c', kind: 'split', at: at(apart, p, 0.25, 0.75), line: [[0.25, 0.4], [0.25, 1]] }
    expect(q.run({ ...p, edits: [cut] }).regions.length).toBe(6)
    const both = q.run({ ...steps({ ...own, joinSame: true }), edits: [cut] })
    expect(regionAt(both, 0.1, 0.8)).not.toBe(regionAt(both, 0.4, 0.8))
  })
  it('joins neighbours that look alike, more of them the higher the limit', () => {
    const sky = pipe(image(200, 160, (_, y) => [80 + y / 2, 150 + y / 4, 230 - y / 8])), count = (alike: number) => sky.run(steps({ alike, minWidth: 1, minArea: 4 })).regions.length
    expect(count(0)).toBeGreaterThan(count(6))
    expect(count(30)).toBe(1)
  })
  it('merges, cuts and recolours by hand, and all of it survives other settings', () => {
    const p = steps(), a = at(plain, p, 0.1, 0.1), b = at(plain, p, 0.9, 0.9)
    const edits: Edit[] = [{ id: 'r', kind: 'region', at: a, color: '#ff00ff', snap: false }, { id: 'p', kind: 'palette', from: hexAt(plain, 0.9, 0.9), to: '#00ff00' }]
    const r = pl.run({ ...steps({ maxColors: 14 }), edits })
    sameMap(plain, r)
    expect(hexAt(r, 0.1, 0.1)).toBe('#ff00ff'); expect(hexAt(r, 0.9, 0.9)).toBe('#00ff00')
    expect(b.pts.length).toBeGreaterThan(0)
    const q = pipe(quadrants()), four = q.run(steps()), m = q.run({ ...steps(), edits: [{ id: 'm', kind: 'merge', into: at(four, steps(), 0.8, 0.2), from: at(four, steps(), 0.8, 0.8) }] })
    expect(m.regions.length).toBe(four.regions.length - 1); expect(m.issues).toEqual([])
  })
})

describe('freezing step by step', () => {
  const pl = pipe()
  it.each<[string, Parameters<Pipeline['freeze']>[1]]>([['everything', 'all'], ['a region', { at: [0.3, 0.3] }]])('%s changes nothing by itself', (_, what) => {
    const p = steps(), before = pl.run(p)
    for (const keeps of ['regions', 'colours', 'both'] as const) {
      const r = pl.run(freeze(pl, p, what, keeps))
      sameMap(before, r); expect(paint(r)).toEqual(paint(before)); expect(r.issues).toEqual([])
    }
  })
  it('of an area leaves no border along its outline', () => {
    const a: Area = area(box(0.2, 0.2, 0.7, 0.8), 'none'), p = steps({}, { areas: [a] }), before = pl.run(p)
    const r = pl.run({ ...p, areas: [{ ...a, frozen: pl.freeze(p, { area: 'a' }, 'ar', 'both')! }] })
    sameMap(before, r)
    expect(r.regions.every((g) => g.shape !== 'part')).toBe(true)
    expect(r.regions.some((g) => g.shape === 'all') && r.regions.some((g) => g.shape === 'no')).toBe(true)
  })
  it('regions stay while colours change', () => {
    const p = steps(), before = pl.run(p), f = freeze(pl, p, 'all', 'regions')
    const r = pl.run({ ...f, params: { ...f.params, ...level(95), maxColors: 3 } })
    sameMap(before, r)
    expect(r.palette.length).toBeLessThanOrEqual(3)
    expect(r.regions.every((g) => g.shape === 'all' && g.frozen === 'no')).toBe(true)
  })
  it('colours stay while there are fewer pencils, and at their place while regions change', () => {
    const p = steps({ maxColors: 12, minColorDistance: 2 }), before = pl.run(p), f = freeze(pl, p, 'all', 'colours')
    const fewer = pl.run({ ...f, params: { ...f.params, maxColors: 2 } })
    expect(paint(fewer)).toEqual(paint(before))
    const finer = pl.run({ ...f, params: { ...f.params, ...level(90) } }), known = new Set(before.palette.map((c) => c.hex)), was = paint(before), now = paint(finer)
    expect(finer.regions.length).not.toBe(before.regions.length)
    expect(finer.palette.every((c) => known.has(c.hex))).toBe(true)
    expect(now.filter((h, i) => h === was[i]).length / now.length).toBeGreaterThan(0.7)
  })
  it('a region with its colour, and every region of one colour', () => {
    const p = steps(), before = pl.run(p), spot: Pt = [0.3, 0.3], hex = hexAt(before, ...spot)
    const one = pl.run({ ...freeze(pl, p, { at: spot }, 'both'), params: { ...p.params, ...level(10), maxColors: 2 } }), q = regionAt(before, ...spot)
    before.regionMap.forEach((v, i) => { if (v === q) expect(one.palette[one.regions[one.regionMap[i]].color].hex).toBe(hex) })
    const all = pl.run({ ...freeze(pl, p, { colour: hex }, 'colours'), params: { ...p.params, maxColors: 2 } }), was = paint(before), now = paint(all)
    was.forEach((h, i) => { if (h === hex) expect(now[i]).toBe(hex) })
  })
  it('refuses changes to what is frozen, and only that', () => {
    const p = steps(), before = pl.run(p), a = at(before, p, 0.3, 0.3), paintIt: Edit = { id: 'r', kind: 'region', at: a, color: '#ff00ff', snap: false }
    const colours = pl.run({ ...freeze(pl, p, { at: [0.3, 0.3] }, 'colours'), edits: [paintIt] })
    expect(hexAt(colours, 0.3, 0.3)).toBe(hexAt(before, 0.3, 0.3)); expect(colours.issues[0].message).toContain('frozen')
    const regions = pl.run({ ...freeze(pl, p, { at: [0.3, 0.3] }, 'regions'), edits: [paintIt] })
    expect(hexAt(regions, 0.3, 0.3)).toBe('#ff00ff'); expect(regions.issues).toEqual([])
  })
  it('lets go of one region, or of one half of what is protected', () => {
    const p = steps(), before = pl.run(p), f = pl.freeze(p, 'all', 'w', 'both')!, a = at(before, p, 0.3, 0.3)
    let n = 0
    const left = release(f, a.pts, 'regions', () => 'n' + n++)
    expect(left.map((x) => [x.keeps ?? 'both', x.colors.length])).toEqual([['both', before.regions.length - 1], ['colours', 1]])
    expect(release(left[1], a.pts, 'colours', () => 'z')).toEqual([])
    expect(release(left[0], a.pts, 'colours', () => 'z')).toEqual([left[0]])
    const r = pl.run({ ...p, areas: left.map((x, i) => ({ ...area([], 'none'), id: 'l' + i, frozen: x })) })
    sameMap(before, r)
    const g = r.regions[regionAt(r, 0.3, 0.3)]
    expect([g.shape, g.frozen]).toEqual(['no', 'all'])
  })
})

describe('a part with its own colours', () => {
  const pl = pipe(), a = area(box(0, 0, 0.5, 1), 'none', { colors: 2 })
  it('uses no more than it may, and leaves the regions and the rest alone', () => {
    const p = steps({ maxColors: 12, minColorDistance: 2 }), before = pl.run(p), r = pl.run({ ...p, areas: [a] })
    sameMap(before, r)
    const inside = new Set<number>(), side = new Float64Array(r.regions.length)
    r.regionMap.forEach((q, i) => { if (i % r.width < r.width / 2) side[q]++ })
    r.regions.forEach((g, q) => { if (side[q] > g.area * 0.5) inside.add(g.color) })
    expect(inside.size).toBeLessThanOrEqual(2)
    expect(r.palette.length).toBeGreaterThan(4)
  })
  it('is not known to the automatic way', () => {
    const p = project(), before = pl.run(p), r = pl.run({ ...p, areas: [a], params: { ...p.params, alike: 25, joinSame: true } })
    expect(paint(r)).toEqual(paint(before))
  })
})
