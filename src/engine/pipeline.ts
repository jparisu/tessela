import { hexToLab, type Lab } from './color'
import { applyEdits, type EditedState } from './edits'
import { absorbPockets, edgeDistance, buildMergeTree, components, cutTree, dissolveStrips, fuse, Graph, majority, mergeSmall, relabel, trimThin, watershed, type Colored, type MergeTree } from './regions'
import { gradient, meanShift, smoothImage } from './filters'
import { toArt } from './geometry'
import { conversionScale, layout } from './paper'
import { choosePalette, claimLocked, nearest, protectBorders, type Border, type Swatch } from './palette'
import { placeLabels } from './labels'
import { prepare, toLabImage, type RGBA } from './prepare'
import { traceArcs } from './contours'
import type { Params, Project, Result } from './types'

/** Remembers the last output of each step and reuses it while the inputs are unchanged. */
class Stage<T> {
  private key = ''
  private value!: T
  get(key: string, make: () => T): [T, boolean] {
    if (key === this.key) return [this.value, false]
    this.value = make()
    this.key = key
    return [this.value, true]
  }
}

interface Prepared { img: RGBA; lab: Float32Array; W: number; H: number }
interface Guides { group: Int32Array; singles: Set<number>; detail: Float32Array | null }
interface Base { map: Int32Array; tree: MergeTree }
interface Cut { map: Int32Array; count: number; mean: Float32Array; area: Float64Array; radius: Float32Array; borders: Border[] }

export class Pipeline {
  private src: RGBA | null = null
  private srcId = 0
  private s = {
    prep: new Stage<Prepared>(), guides: new Stage<Guides>(), pockets: new Stage<Int32Array>(), smooth: new Stage<Float32Array>(), base: new Stage<Base>(),
    cut: new Stage<Cut>(), palette: new Stage<Swatch[]>(), clean: new Stage<Colored>(), edit: new Stage<EditedState>(),
    dist: new Stage<Float32Array>(), arcs: new Stage<ReturnType<typeof traceArcs>>(),
  }

  setImage(src: RGBA) { this.src = src; this.srcId++ }

  prepared(p: Params): RGBA { return this.prep(p, '')[0].img }

  private prep(p: Params, _: string): [Prepared, string] {
    const key = JSON.stringify([this.srcId, p.rotate, p.flipH, p.flipV, p.crop, p.brightness, p.contrast, p.saturation, p.resolution])
    const [v] = this.s.prep.get(key, () => {
      const img = prepare(this.src!, p)
      return { img, lab: toLabImage(img), W: img.width, H: img.height }
    })
    return [v, key]
  }

  /**
   * @param base parameters that set the physical scale; a download variant on another paper passes the main
   *             settings here so that it keeps the same regions.
   */
  run({ params: p, drawn, strokes, edits }: Project, base: Params = p): Result {
    if (!this.src) throw new Error('No image loaded')
    const timings: Record<string, number> = {}
    const s = this.s
    const step = <T>(name: string, stage: Stage<T>, key: string, make: () => T): T => {
      const t = performance.now()
      const [v, fresh] = stage.get(key, make)
      if (fresh) timings[name] = performance.now() - t
      return v
    }
    const t0 = performance.now()
    const [{ lab, W, H }, k0] = this.prep(p, '')
    timings.prepare = performance.now() - t0
    const N = W * H
    const mm = conversionScale({ ...p, paper: base.paper, paperW: base.paperW, paperH: base.paperH, margin: base.margin, orientation: base.orientation }, W, H)

    const kGuide = JSON.stringify([k0, drawn, strokes])
    const guides = step('guides', s.guides, kGuide, () => makeGuides(p, drawn, strokes, W, H))
    const { group: outlines, singles, detail } = guides

    // 1. Divide into many small pieces, using the chosen method
    const strength = p.method === 'kmeans' ? 0 : p.smoothing
    const kSmooth = JSON.stringify([k0, p.method === 'meanshift', strength])
    const smooth = step('smooth', s.smooth, kSmooth, () =>
      p.method === 'meanshift' ? meanShift(lab, W, H, 6 + p.smoothing / 12, 5 + p.smoothing / 5)
        : strength ? smoothImage(lab, W, H, 2 + strength / 4, 6 + strength * 0.45) : lab)
    const clusters = p.method === 'edges' || p.method === 'meanshift' ? 0 : p.maxColors
    const kBase = JSON.stringify([kSmooth, kGuide, p.method, p.edgeScale, p.smallShapes, clusters])
    const pieces = step('regions', s.base, kBase, () => {
      let guide = smooth
      if (detail && smooth !== lab) {
        guide = Float32Array.from(smooth)
        for (let i = 0; i < N; i++) if (detail[i] > 1) for (let c = i * 3; c < i * 3 + 3; c++) guide[c] = guide[c] * 0.4 + lab[c] * 0.6
      }
      const g = gradient(guide, W, H, p.edgeScale)
      const label = p.method === 'edges' ? watershed(g, W, H).map : p.method === 'meanshift' ? flatAreas(guide, W, H, 2.5) : quantise(guide, N, p)
      if (singles.size) for (let i = 0; i < N; i++) if (singles.has(outlines[i])) label[i] = -1 - outlines[i]
      const c = components(label, W, H, outlines)
      const gr = new Graph(c.map, c.count, W, H, lab, outlines, g)
      let det: Float32Array | null = null
      if (detail) { det = new Float32Array(c.count); for (let i = 0; i < N; i++) det[c.map[i]] += detail[i] }
      return { map: c.map, tree: buildMergeTree(gr, p.smallShapes, det) }
    })

    // 2. Merge similar neighbours down to the requested level of detail
    const target = Math.round(30 * 100 ** (p.detail / 100)) + drawn.length
    const kCut = kBase + target
    const cut = step('merge', s.cut, kCut, () => {
      const r = relabel(pieces.map, cutTree(pieces.tree, target, 3))
      const area = new Float64Array(r.count), mean = new Float32Array(r.count * 3)
      for (let i = 0; i < N; i++) { const q = r.map[i]; area[q]++; for (let c = 0; c < 3; c++) mean[q * 3 + c] += lab[i * 3 + c] }
      for (let q = 0; q < r.count; q++) for (let c = 0; c < 3; c++) mean[q * 3 + c] /= area[q]
      const radius = new Float32Array(r.count), d = edgeDistance(r.map, W, H)
      for (let i = 0; i < N; i++) if (d[i] > radius[r.map[i]]) radius[r.map[i]] = d[i]
      return { map: r.map, count: r.count, mean, area, radius, borders: bordersOf(r.map, W, H) }
    })

    // 3. Choose the colours
    const minArea = p.minArea / (mm * mm), minWidth = p.minWidth / mm
    const kPal = JSON.stringify([kCut, p.maxColors, p.minColorDistance, p.distinctive, p.colorMode, p.colorMode === 'auto' ? 0 : p.lockedColors, minArea, minWidth])
    const palette = step('palette', s.palette, kPal, () => {
      // Pieces that step 4 will absorb anyway must not use up colours
      let keep = Array.from(cut.area.keys()).filter((q) => cut.area[q] >= minArea && 2 * cut.radius[q] >= minWidth)
      if (keep.length < 2) keep = Array.from(cut.area.keys())
      const lab = keep.flatMap((q) => Array.from(cut.mean.subarray(q * 3, q * 3 + 3))), area = keep.map((q) => cut.area[q])
      const o = { max: p.maxColors, minDistance: p.minColorDistance, distinctive: p.distinctive, mode: p.colorMode, locked: p.lockedColors, minWeight: minArea }
      let cs = choosePalette(lab, area, o)
      if (o.mode !== 'only' || !o.locked.length) {
        const at = new Map(keep.map((q, i) => [q, i]))
        cs = protectBorders(cs, lab, area, cut.borders.flatMap(({ a, b, len }) => (at.has(a) && at.has(b) ? [{ a: at.get(a)!, b: at.get(b)!, len }] : [])), o)
        cs = claimLocked(cs, lab, area.length)
      }
      return cs.sort((a, b) => hueKey(hexToLab(a.hex)) - hueKey(hexToLab(b.hex)))
    })

    // 4. Make every region big enough to colour
    const group = step('pockets', s.pockets, JSON.stringify([kGuide, minArea, minWidth]), () => (drawn.length ? absorbPockets(outlines, W, H, minArea, minWidth) : outlines))
    const kClean = JSON.stringify([kPal, minWidth, p.trimThin, Math.ceil(Math.min(p.outlineSmooth, 61) / 30)])
    const clean = step('cleanup', s.clean, kClean, () => {
      const of = Int32Array.from({ length: cut.count }, (_, q) => nearest(palette, [cut.mean[q * 3], cut.mean[q * 3 + 1], cut.mean[q * 3 + 2]]))
      let map = cut.map
      if (group !== outlines) {
        // A pocket given to a shape that is one region becomes part of that region
        const own = new Map<number, number>()
        for (let i = 0; i < N; i++) if (singles.has(outlines[i])) own.set(outlines[i], map[i])
        map = map.map((q, i) => (group[i] !== outlines[i] ? own.get(group[i]) ?? q : q))
      }
      let r = fuse(map, of, W, H, group)
      if (p.outlineSmooth > 0) {
        const px = Int32Array.from(r.map, (q) => r.color[q])
        const rad = 1 + Math.ceil(Math.min(p.outlineSmooth, 61) / 30)
        const m = majority(majority(px, W, H, group, rad, palette.length), W, H, group, 2, palette.length)
        const c = components(m, W, H, group), col = new Int32Array(c.count)
        for (let i = 0; i < N; i++) col[c.map[i]] = m[i]
        r = { ...c, color: col }
      }
      r = mergeSmall(r, W, H, lab, group, minArea, minWidth, detail)
      if (drawn.length) r = mergeSmall(dissolveStrips(r, W, H, group, 2 * minWidth), W, H, lab, group, minArea, minWidth, detail)
      if (p.trimThin > 0) {
        r = trimThin(r, W, H, group, (minWidth / 2) * (p.trimThin / 100), detail)
        r = mergeSmall(r, W, H, lab, group, minArea, minWidth, detail)
      }
      return r
    })

    // 5. The user's own changes
    const kEdit = JSON.stringify([kClean, edits])
    const done = step('edits', s.edit, kEdit, () =>
      applyEdits(clean, W, H, group, singles, palette.map((c) => ({ hex: c.hex, origin: c.locked ? 'locked' as const : 'auto' as const })), edits, p, lab))

    // 6. Outlines and numbers
    const smoothness = Math.round((p.outlineSmooth / 100) ** 1.5 * 60)
    const { arcs, rings } = step('outlines', s.arcs, JSON.stringify([kEdit, smoothness]), () => traceArcs(done.map, W, H, smoothness, 0.18, 0.5 - 0.42 * (p.outlineSmooth / 100)))
    const dist = step('distance', s.dist, kEdit, () => edgeDistance(done.map, W, H))
    const real = layout(p, W, H, done.palette.length).scale
    const t1 = performance.now()
    const { labels, unlabelled } = p.numbers
      ? placeLabels(done.map, dist, W, H, done.color, done.count, {
        size: Math.max(p.numberSize, p.numberMin) / real, min: p.numberMin / real, repeat: p.numberRepeat / real, bridge: p.numberBridge / real, tiny: p.tinyRegions,
      })
      : { labels: [], unlabelled: 0 }
    timings.numbers = performance.now() - t1

    const area = new Float64Array(done.count)
    for (let i = 0; i < N; i++) area[done.map[i]]++
    const pal = done.palette.map((c) => ({ ...c, regions: 0, area: 0 }))
    done.color.forEach((c, r) => { pal[c].regions++; pal[c].area += area[r] / N })
    timings.total = performance.now() - t0
    return {
      width: W, height: H, regionMap: done.map, arcs, labels, unlabelled, palette: pal, issues: done.issues, timings,
      regions: Array.from({ length: done.count }, (_, r) => ({ color: done.color[r], area: area[r], rings: rings[r], drawn: !!done.drawn[r] })),
    }
  }
}

function bordersOf(map: Int32Array, W: number, H: number): Border[] {
  const m = new Map<number, Border>()
  const add = (p: number, q: number) => {
    if (p === q) return
    const a = Math.min(p, q), b = Math.max(p, q), k = a * 1e6 + b, e = m.get(k)
    if (e) e.len++
    else m.set(k, { a, b, len: 1 })
  }
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    if (x < W - 1) add(map[i], map[i + 1])
    if (y < H - 1) add(map[i], map[i + W])
  }
  return [...m.values()]
}

/** Neutrals first, then around the colour wheel, light to dark inside each hue family. */
function hueKey([L, a, b]: Lab): number {
  if (Math.hypot(a, b) < 9) return -L / 1000
  const family = Math.floor((((Math.atan2(b, a) * 180) / Math.PI + 360 + 15) % 360) / 45)
  return 1 + family + (100 - L) / 101
}

/** Pixel clustering: the classic method. Works on a colour histogram, so its cost does not grow with the image. */
function quantise(lab: Float32Array, N: number, p: Params): Int32Array {
  const bins = new Map<number, number>(), sum: number[] = [], area: number[] = [], of = new Int32Array(N)
  for (let i = 0; i < N; i++) {
    const k = ((lab[i * 3] / 4) | 0) * 16384 + (((lab[i * 3 + 1] + 128) / 4) | 0) * 128 + (((lab[i * 3 + 2] + 128) / 4) | 0)
    let b = bins.get(k)
    if (b === undefined) { bins.set(k, (b = area.length)); area.push(0); sum.push(0, 0, 0) }
    of[i] = b
    area[b]++
    for (let c = 0; c < 3; c++) sum[b * 3 + c] += lab[i * 3 + c]
  }
  const mean = Float32Array.from(sum, (v, i) => v / area[(i / 3) | 0])
  const cs = choosePalette(mean, area, { max: p.maxColors, minDistance: 0, distinctive: p.distinctive / 2, mode: 'auto', locked: [], minWeight: N / 5000 })
  const best = area.map((_, b) => nearest(cs, [mean[b * 3], mean[b * 3 + 1], mean[b * 3 + 2]]))
  return Int32Array.from(of, (b) => best[b])
}

/** Connected areas whose neighbouring pixels differ by less than `tol`. */
function flatAreas(lab: Float32Array, W: number, H: number, tol: number): Int32Array {
  const N = W * H, out = new Int32Array(N).fill(-1), stack: number[] = [], t2 = tol * tol
  let n = 0
  for (let s = 0; s < N; s++) {
    if (out[s] >= 0) continue
    out[s] = n; stack.push(s)
    while (stack.length) {
      const i = stack.pop()!, x = i % W
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= N || out[j] >= 0) continue
        if ((lab[i * 3] - lab[j * 3]) ** 2 + (lab[i * 3 + 1] - lab[j * 3 + 1]) ** 2 + (lab[i * 3 + 2] - lab[j * 3 + 2]) ** 2 > t2) continue
        out[j] = n; stack.push(j)
      }
    }
    n++
  }
  return out
}

function makeGuides(p: Params, drawn: Project['drawn'], strokes: Project['strokes'], W: number, H: number): Guides {
  const group = new Int32Array(W * H), singles = new Set<number>()
  drawn.forEach((d, k) => {
    const pts = d.points.map((q) => toArt(p, q))
    fillPolygon(pts.map(([u, v]) => [u * W, v * H]), W, H, (i) => { group[i] = k + 1 })
    if (d.mode === 'single') singles.add(k + 1)
  })
  let detail: Float32Array | null = null
  if (strokes.length) {
    detail = new Float32Array(W * H).fill(1)
    const perUnit = p.rotate % 180 ? [H / p.crop.w, W / p.crop.h] : [W / p.crop.w, H / p.crop.h]
    for (const s of strokes) {
      const v = s.kind === 'more' ? 2.5 : s.kind === 'less' ? 0.4 : 1
      // Radius is relative to the longer side of the original
      const r = Math.max(1, s.radius * Math.max(perUnit[0], perUnit[1]))
      const pts = s.points.map((q) => toArt(p, q)).map(([a, b]) => [a * W, b * H])
      let prev = pts[0]
      for (const q of pts) {
        const n = Math.max(1, Math.ceil(Math.hypot(q[0] - prev[0], q[1] - prev[1]) / (r / 2)))
        for (let t = 1; t <= n; t++) {
          const cx = prev[0] + ((q[0] - prev[0]) * t) / n, cy = prev[1] + ((q[1] - prev[1]) * t) / n
          for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, cx + r); x++)
            if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) detail[y * W + x] = v
        }
        prev = q
      }
    }
  }
  return { group, singles, detail }
}

/** Everything the outline goes around counts as inside, also where a hand-drawn loop crosses itself. */
function fillPolygon(pts: number[][], W: number, H: number, put: (i: number) => void) {
  for (let y = 0; y < H; y++) {
    const xs: [number, number][] = [], cy = y + 0.5
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[j]
      if (y1 <= cy !== y2 <= cy) xs.push([x1 + ((cy - y1) * (x2 - x1)) / (y2 - y1), y1 < y2 ? 1 : -1])
    }
    xs.sort((a, b) => a[0] - b[0])
    for (let k = 0, turns = 0; k + 1 < xs.length; k++) {
      turns += xs[k][1]
      if (turns) for (let x = Math.max(0, Math.ceil(xs[k][0] - 0.5)); x < Math.min(W, xs[k + 1][0] - 0.5 + 1e-9); x++) put(y * W + x)
    }
  }
}

