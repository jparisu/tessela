import { describe, expect, it } from 'vitest'
import { deltaE, hexToLab, labToHex } from '../src/engine/color'
import { ringPoints } from '../src/engine/contours'
import { toArt, toOriginal } from '../src/engine/geometry'
import { edgeDistance } from '../src/engine/regions'
import type { Method, Params } from '../src/engine/types'
import { area, image, hexAt, noisy, params, project, quadrants, regionAt, run } from './helpers'

describe('colour', () => {
  it('round-trips hex through Lab', () => {
    for (const h of ['#000000', '#ffffff', '#c8325a', '#0f7f3e']) expect(labToHex(hexToLab(h))).toBe(h)
  })
  it('matches published CIEDE2000 reference pairs', () => {
    expect(deltaE([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3)
    expect(deltaE([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3)
    expect(deltaE([2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514])).toBeCloseTo(0.9082, 3)
  })
})

describe('geometry', () => {
  it('toOriginal undoes toArt for every rotation and flip', () => {
    for (const rotate of [0, 90, 180, 270] as const) for (const flipH of [false, true]) for (const flipV of [false, true]) for (const angle of [0, 12, -45]) {
      const v = { rotate, flipH, flipV, angle, aspect: 1.5, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } }
      const [x, y] = toOriginal(v, toArt(v, [0.3, 0.7]))
      expect(x).toBeCloseTo(0.3); expect(y).toBeCloseTo(0.7)
    }
  })
  it('rotates and flips the picture itself the same way', () => {
    const r = run(quadrants(), project({ rotate: 90, flipH: true }))
    const v = params({ rotate: 90, flipH: true })
    const [u, w] = toArt(v, [0.75, 0.25]) // green quadrant
    expect(deltaE(hexToLab(hexAt(r, u, w)), hexToLab('#28b43c'))).toBeLessThan(4)
  })
})

describe('edge distance', () => {
  it('equals brute force', () => {
    const W = 23, H = 17, map = Int32Array.from({ length: W * H }, (_, i) => ((i % W) * 3 + Math.floor(i / W) * 2 > 45 ? 1 : 0))
    const d = edgeDistance(map, W, H)
    const edge = (x: number, y: number) => !x || !y || x === W - 1 || y === H - 1 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => map[(y + b) * W + x + a] !== map[y * W + x])
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let best = Infinity
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (edge(i, j)) best = Math.min(best, Math.hypot(i - x, j - y))
      expect(d[y * W + x]).toBeCloseTo(best + 0.5, 4)
    }
  })
})

describe.each<Method>(['edges', 'smooth-kmeans', 'meanshift', 'kmeans'])('conversion: %s', (method) => {
  const r = run(noisy(), project({ method, detail: 60, minArea: 60 }))
  it('covers every pixel with a valid region and colour', () => {
    expect(Math.min(...r.regionMap)).toBe(0)
    expect(Math.max(...r.regionMap)).toBe(r.regions.length - 1)
    for (const g of r.regions) expect(r.palette[g.color]).toBeDefined()
  })
  it('respects the maximum number of colours and the minimum difference between them', () => {
    expect(r.palette.length).toBeLessThanOrEqual(params().maxColors)
    r.palette.forEach((a, i) => r.palette.slice(i + 1).forEach((b) => expect(deltaE(hexToLab(a.hex), hexToLab(b.hex))).toBeGreaterThan(params().minColorDistance - 1)))
  })
  it('leaves no region below the minimum size', () => {
    // 400 px wide artwork on A4 landscape with 10 mm margins: 277 mm at most
    const mm = 277 / r.width
    for (const g of r.regions) expect(g.area * mm * mm).toBeGreaterThan(60 * 0.6)
  })
  it('never leaves two touching regions with the same colour', () => {
    for (const a of r.arcs) if (a.l >= 0 && a.r >= 0) expect(r.regions[a.l].color).not.toBe(r.regions[a.r].color)
  })
  it('outlines close and enclose the right area', () => {
    for (const g of r.regions) {
      let area = 0
      for (const ring of g.rings) {
        const p = ringPoints(r.arcs, ring)
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) area += (p[j] * p[i + 1] - p[i] * p[j + 1]) / 2
      }
      expect(Math.abs(Math.abs(area) - g.area) / g.area).toBeLessThan(0.15)
    }
  })
  it('numbers every region, inside it or with a line to it', () => {
    const seen = new Set<number>()
    for (const l of r.labels) {
      const [x, y] = l.to ?? [l.x, l.y]
      expect(r.regionMap[Math.floor(y) * r.width + Math.floor(x)]).toBe(l.region)
      seen.add(l.region)
    }
    expect(seen.size + r.unlabelled).toBe(r.regions.length)
  })
})

describe('colour rules', () => {
  const near = (a: string, b: string) => deltaE(hexToLab(a), hexToLab(b))
  it('uses fewer colours than the maximum when the image has fewer', () => {
    expect(run(quadrants(), project({ maxColors: 30 })).palette.length).toBe(5)
  })
  it('merges similar colours and gives the slot to a different one', () => {
    // Four near-identical blues and one red stripe: with 3 slots, red and grey must both survive
    const img = image(200, 100, (x) => (x < 140 ? [40, 60, 180 + Math.floor(x / 35) * 6] : x < 170 ? [200, 30, 30] : [150, 150, 150]))
    const r = run(img, project({ maxColors: 3, minColorDistance: 10 }))
    expect(r.palette.length).toBe(3)
    expect(r.palette.some((c) => near(c.hex, '#c81e1e') < 6)).toBe(true)
    expect(r.palette.some((c) => near(c.hex, '#969696') < 6)).toBe(true)
  })
  it('mixed mode keeps locked colours exactly', () => {
    const r = run(quadrants(), project({ colorMode: 'mixed', lockedColors: ['#ff0000'] }))
    expect(hexAt(r, 0.1, 0.1)).toBe('#ff0000')
    expect(r.palette.length).toBe(5)
  })
  it('uses a forced colour even when nothing in the image is close to it', () => {
    const r = run(quadrants(), project({ colorMode: 'mixed', lockedColors: ['#ff00ff'] }))
    expect(r.palette.some((c) => c.hex === '#ff00ff' && c.origin === 'locked')).toBe(true)
  })
  it('"only" mode uses nothing else, and still respects the maximum', () => {
    const box = ['#ff0000', '#00aa00', '#0000ff', '#ffff00', '#ffffff', '#ff00ff', '#00ffff']
    const r = run(quadrants(), project({ colorMode: 'only', lockedColors: box, maxColors: 4 }))
    expect(r.palette.length).toBeLessThanOrEqual(4)
    for (const c of r.palette) expect(box).toContain(c.hex)
  })
  it('does not give a shape the colour of its background when a slot can be found', () => {
    // A beige disc on a grey wall, plus several strong browns competing for four colours
    const img = image(200, 200, (x, y) => ((x - 70) ** 2 + (y - 100) ** 2 < 45 ** 2 ? [208, 172, 140] : x < 140 ? [200, 192, 192] : y < 66 ? [90, 60, 30] : y < 132 ? [120, 85, 45] : [10, 10, 10]))
    const r = run(img, project({ maxColors: 4, minColorDistance: 8 }))
    expect(hexAt(r, 0.35, 0.5)).not.toBe(hexAt(r, 0.03, 0.03))
  })
})

describe('hand-drawn guides', () => {
  const ellipse = (cx: number, cy: number, rx: number, ry = rx): [number, number][] => Array.from({ length: 48 }, (_, i) => [cx + rx * Math.cos((i / 24) * Math.PI), cy + ry * Math.sin((i / 24) * Math.PI)])
  const one = (points: [number, number][], id = 'a') => area(points, 'single', { id })
  /** Regions nobody could colour, in square millimetres on the default page */
  const specks = (r: ReturnType<typeof run>) => { const mm = 210 / r.height; return r.regions.filter((g) => g.area * mm * mm < 16) }
  it('a loop that crosses itself leaves no holes', () => {
    // Overshoots its start, and has a small knot on the way
    const pts = Array.from({ length: 70 }, (_, i): [number, number] => { const t = (i / 62) * 2 * Math.PI, w = i % 7 === 0 ? 0.03 : 0; return [0.5 + (0.3 + w) * Math.cos(t), 0.5 + (0.3 - w) * Math.sin(t)] })
    pts.splice(20, 0, pts[24], pts[22])
    const r = run(noisy(), project({}, { areas: [one(pts)] }))
    expect(specks(r)).toEqual([])
    expect(r.regions.filter((g) => g.drawn).length).toBe(1)
  })
  it('shapes near the edge of the picture or each other cut off no specks', () => {
    const flat = image(300, 200, () => [120, 160, 200])
    for (const areas of [[one(ellipse(0.5, 0.5, 0.45, 0.505))], [one(ellipse(0.32, 0.5, 0.2, 0.3)), one(ellipse(0.68, 0.5, 0.2, 0.3), 'b'), one(ellipse(0.5, 0.72, 0.2, 0.26), 'c')]]) {
      const r = run(flat, project({}, { areas }))
      expect(specks(r)).toEqual([])
      expect(r.regions.filter((g) => g.drawn).length).toBe(areas.length)
    }
  })
  it('leaves no thin ring when a shape is a little smaller than its object', () => {
    const disc = image(300, 300, (x, y) => (Math.hypot(x - 150, y - 150) < 60 ? [250, 200, 60] : [90, 150, 210]))
    expect(run(disc, project({}, { areas: [one(ellipse(0.5, 0.5, 0.185))] })).regions.length).toBe(2)
    // Across two bands, each band keeps its own side
    const bands = image(300, 300, (x, y) => (Math.hypot(x - 150, y - 150) < 60 ? [250, 200, 60] : y < 150 ? [90, 150, 210] : [60, 120, 60]))
    const b = run(bands, project({}, { areas: [one(ellipse(0.5, 0.5, 0.185))] }))
    expect(b.regions.length).toBe(3)
    expect(hexAt(b, 0.5, 0.31)).toBe(hexAt(b, 0.5, 0.05))
    expect(hexAt(b, 0.5, 0.69)).toBe(hexAt(b, 0.5, 0.95))
    // Clearly smaller on purpose: the ring is worth colouring
    expect(run(disc, project({}, { areas: [one(ellipse(0.5, 0.5, 0.1))] })).regions.length).toBe(3)
  })
  it('a shape drawn inside another keeps both', () => {
    const r = run(quadrants(), project({}, { areas: [one(ellipse(0.5, 0.5, 0.4)), one(ellipse(0.5, 0.5, 0.38), 'b')] }))
    expect(r.regions.filter((g) => g.drawn).length).toBe(2)
  })
  const square: Params['crop'] = { x: 0.6, y: 0.6, w: 0.3, h: 0.3 }
  const points = [[square.x, square.y], [square.x + square.w, square.y], [square.x + square.w, square.y + square.h], [square.x, square.y + square.h]] as [number, number][]
  it('a drawn region exists even where the image is flat', () => {
    const plain = run(quadrants(), project())
    const r = run(quadrants(), project({}, { areas: [area(points, 'single')] }))
    expect(r.regions.length).toBe(plain.regions.length + 1)
    const g = r.regions[regionAt(r, 0.75, 0.75)]
    expect(g.drawn).toBe(true)
    expect(g.area / (r.width * r.height)).toBeCloseTo(0.09, 2)
  })
  it('stays on the same part of the image after a crop', () => {
    const r = run(quadrants(), project({ crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } }, { areas: [area(points, 'single')] }))
    expect(r.regions[regionAt(r, 0.5, 0.5)].drawn).toBe(true)
    expect(r.regions[regionAt(r, 0.05, 0.05)].drawn).toBe(false)
  })
  it('the detail brush adds regions where it is used', () => {
    const p = { detail: 25, minArea: 20 }
    const count = (r: ReturnType<typeof run>) => new Set(Array.from(r.regionMap).filter((_, i) => i % r.width < r.width / 2)).size
    const a = run(noisy(), project(p))
    const b = run(noisy(), project(p, { strokes: [{ level: 95, radius: 0.25, points: [[0.2, 0.2], [0.2, 0.8]] }] }))
    expect(count(b)).toBeGreaterThan(count(a))
  })
})
