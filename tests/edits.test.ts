import { describe, expect, it } from 'vitest'
import { Pipeline } from '../src/engine/pipeline'
import { sampleRegion } from '../src/engine/samples'
import type { Edit } from '../src/engine/types'
import { hexAt, project, quadrants, regionAt, run } from './helpers'

const img = quadrants()
const base = run(img, project())
const p = project().params
const at = (u: number, v: number) => sampleRegion(base, regionAt(base, u, v), p)
type P = [number, number]
const RED: P = [0.1, 0.1], GREEN: P = [0.75, 0.25], BLUE: P = [0.25, 0.75], YELLOW: P = [0.75, 0.75], WHITE: P = [0.25, 0.25]

describe('changing colours', () => {
  it('gives one region another colour and joins it with its neighbour', () => {
    const e: Edit = { id: '1', kind: 'region', at: at(...WHITE), color: hexAt(base, ...RED), snap: true }
    const r = run(img, project({}, { edits: [e] }))
    expect(r.issues).toEqual([])
    expect(r.regions.length).toBe(base.regions.length - 1)
    expect(regionAt(r, ...WHITE)).toBe(regionAt(r, ...RED))
    expect(r.palette.length).toBe(base.palette.length - 1) // white is no longer used
  })
  it('replaces a palette colour everywhere and leaves the others untouched', () => {
    const r = run(img, project({}, { edits: [{ id: '1', kind: 'palette', from: hexAt(base, ...BLUE), to: '#00ffcc' }] }))
    expect(hexAt(r, ...BLUE)).toBe('#00ffcc')
    for (const q of [RED, GREEN, YELLOW, WHITE]) expect(hexAt(r, ...q)).toBe(hexAt(base, ...q))
    expect(r.palette.find((c) => c.hex === '#00ffcc')).toMatchObject({ origin: 'edited', editId: '1' })
  })
  it('merges two colours, and their touching regions, when one is changed into the other', () => {
    const r = run(img, project({}, { edits: [{ id: '1', kind: 'palette', from: hexAt(base, ...BLUE), to: hexAt(base, ...RED) }] }))
    expect(r.palette.length).toBe(base.palette.length - 1)
    expect(regionAt(r, ...BLUE)).toBe(regionAt(r, ...RED))
  })
  it('does not recalculate the conversion', () => {
    const pl = new Pipeline()
    pl.setImage(img)
    pl.run(project())
    const r = pl.run(project({}, { edits: [{ id: '1', kind: 'palette', from: hexAt(base, ...BLUE), to: '#00ffcc' }] }))
    for (const step of ['smooth', 'regions', 'merge', 'palette', 'cleanup']) expect(r.timings).not.toHaveProperty(step)
  })
})

describe('removing a colour', () => {
  it('gives its regions the closest remaining colours', () => {
    const r = run(img, project({}, { edits: [{ id: '1', kind: 'remove', color: hexAt(base, ...WHITE) }] }))
    expect(r.issues).toEqual([])
    expect(r.palette.length).toBe(base.palette.length - 1)
    expect(r.palette.map((c) => c.hex)).not.toContain(hexAt(base, ...WHITE))
    expect(hexAt(r, ...RED)).toBe(hexAt(base, ...RED))
  })
  it('never removes the last one', () => {
    const edits: Edit[] = base.palette.map((c, i) => ({ id: String(i), kind: 'remove', color: c.hex }))
    const r = run(img, project({}, { edits }))
    expect(r.palette.length).toBe(1)
    expect(r.issues.map((i) => i.id)).toEqual([String(base.palette.length - 1)])
  })
  it('marks a colour that another one was changed into', () => {
    const r = run(img, project({}, { edits: [{ id: '1', kind: 'palette', from: hexAt(base, ...BLUE), to: hexAt(base, ...RED) }] }))
    expect(r.palette.find((c) => c.hex === hexAt(base, ...RED))?.joined).toBe(true)
  })
})

describe('merge and split', () => {
  it('merges two touching regions into the first one', () => {
    const r = run(img, project({}, { edits: [{ id: '1', kind: 'merge', into: at(...RED), from: at(...GREEN) }] }))
    expect(regionAt(r, ...GREEN)).toBe(regionAt(r, ...RED))
    expect(hexAt(r, ...GREEN)).toBe(hexAt(base, ...RED))
  })
  it('refuses regions that do not touch', () => {
    const r = run(img, project({}, { edits: [{ id: '1', kind: 'merge', into: at(...WHITE), from: at(...YELLOW) }] }))
    expect(r.issues).toHaveLength(1)
    expect(r.regions.length).toBe(base.regions.length)
  })
  const cut: Edit = { id: '1', kind: 'split', at: at(...YELLOW), line: [[0.75, 0.505], [0.75, 0.995]] }
  it('splits a region along a line, keeping both halves the same colour until changed', () => {
    const r = run(img, project({}, { edits: [cut] }))
    expect(r.issues).toEqual([])
    expect(regionAt(r, 0.6, 0.75)).not.toBe(regionAt(r, 0.9, 0.75))
    expect(hexAt(r, 0.6, 0.75)).toBe(hexAt(r, 0.9, 0.75))
    const half = sampleRegion(r, regionAt(r, 0.9, 0.75), p)
    const s = run(img, project({}, { edits: [cut, { id: '2', kind: 'region', at: half, color: '#ff00ff', snap: false }] }))
    expect(hexAt(s, 0.9, 0.75)).toBe('#ff00ff')
    expect(hexAt(s, 0.6, 0.75)).toBe(hexAt(base, ...YELLOW))
  })
  it('reports a cut that does not divide the region', () => {
    const r = run(img, project({}, { edits: [{ ...cut, line: [[0.7, 0.7], [0.75, 0.75]] } as Edit] }))
    expect(r.issues).toHaveLength(1)
  })
})

describe('re-applying after other changes', () => {
  const recolour: Edit = { id: '1', kind: 'region', at: at(...GREEN), color: '#ff8800', snap: false }
  it.each([
    ['another method', { method: 'kmeans' as const }], ['a rotation', { rotate: 90 as const }], ['a flip', { flipH: true }],
    ['fewer colours', { maxColors: 4 }], ['another working size', { resolution: 300 }],
  ])('survives %s', (_, change) => {
    const r = run(img, project(change, { edits: [recolour] }))
    expect(r.issues).toEqual([])
    const c = r.palette.findIndex((q) => q.hex === '#ff8800')
    const share = r.regions.filter((g) => g.color === c).reduce((s, g) => s + g.area, 0) / (r.width * r.height)
    expect(share).toBeCloseTo(0.25, 1)
  })
  it('waits, without a warning, when that part has been cropped away', () => {
    const crop = { x: 0, y: 0, w: 0.45, h: 1 }, p = project({ crop }, { edits: [recolour] })
    expect(run(img, p).issues).toEqual([])
    p.params.basis = { ...p.params.basis, crop }
    const r = run(img, p)
    expect(r.issues).toMatchObject([{ id: '1', soft: true }])
    expect(r.palette.some((c) => c.hex === '#ff8800')).toBe(false)
  })
  it('is flagged when the region has been swallowed by a much larger one', () => {
    const r = run(img, project({ minArea: 300, minWidth: 40 }, { edits: [{ id: 'w', kind: 'region', at: at(...WHITE), color: '#ff8800', snap: false }] }))
    expect(r.issues.map((i) => i.id)).toEqual(['w'])
  })
  it('flags a palette change whose colour is gone', () => {
    const r = run(img, project({ saturation: -100 }, { edits: [{ id: '1', kind: 'palette', from: hexAt(base, ...BLUE), to: '#00ffcc' }] }))
    expect(r.issues).toHaveLength(1)
  })
})
