import { hexToLab, type Lab } from './color'
import { applyEdits, type EditedState } from './edits'
import { layIce, takeFrozen, type Ice } from './frozen'
import { absorbPockets, edgeDistance, buildMergeTree, components, cutTree, dissolveStrips, fuse, Graph, majority, mergeSmall, priceOf, relabel, trimThin, watershed, type Colored, type MergeTree } from './regions'
import { gradient, meanShift, smoothImage } from './filters'
import { basisView, contains, toArt, toOriginal, type View } from './geometry'
import { conversionScale, layout } from './paper'
import { choosePalette, claimLocked, followFrozen, nearest, protectBorders, type Border, type PaletteOptions, type Swatch } from './palette'
import { placeLabels } from './labels'
import { prepare, toLabImage, type RGBA } from './prepare'
import { traceArcs } from './contours'
import { localParams } from './schema'
import type { Area, Frozen, Issue, Params, Project, Pt, Result, Stroke } from './types'

/** Remembers the last output of each step and reuses it while the inputs are unchanged. */
class Stage<T> {
  private key = ''
  private value!: T
  get last(): T | undefined { return this.key ? this.value : undefined }
  get(key: string, make: () => T): [T, boolean] {
    if (key === this.key) return [this.value, false]
    this.value = make()
    this.key = key
    return [this.value, true]
  }
}

interface Prepared { img: RGBA; lab: Float32Array; W: number; H: number }
interface Guides { group: Int32Array; singles: Set<number>; outlined: Map<number, string>; level: Float32Array | null }
interface Base { map: Int32Array; tree: MergeTree }
interface Framed { map: Int32Array; W: number; H: number; ids: number[]; frozen: Uint8Array | null }
interface Cut { map: Int32Array; count: number; mean: Float32Array; area: Float64Array; radius: Float32Array; borders: Border[] }

export class Pipeline {
  private src: RGBA | null = null
  private srcId = 0
  private s = {
    prep: new Stage<Prepared>(), view: new Stage<RGBA>(), guides: new Stage<Guides>(), pockets: new Stage<Int32Array>(), smooth: new Stage<Float32Array>(),
    base: new Stage<Base>(), areas: new Stage<Base>(), cut: new Stage<Cut>(), palette: new Stage<Swatch[]>(), clean: new Stage<Colored>(), ice: new Stage<Ice | null>(),
    edit: new Stage<EditedState>(), frame: new Stage<Framed>(), dist: new Stage<Float32Array>(), arcs: new Stage<ReturnType<typeof traceArcs>>(),
  }

  setImage(src: RGBA) { this.src = src; this.srcId++ }

  /** The adjusted image as shown: cropped, turned and flipped */
  prepared(p: Params): RGBA {
    return this.s.view.get(JSON.stringify([this.srcId, p.rotate, p.flipH, p.flipV, p.crop, p.brightness, p.contrast, p.saturation, p.resolution]), () => prepare(this.src!, p))[0]
  }

  private prep(p: Params): [Prepared, string] {
    const key = JSON.stringify([this.srcId, p.basis.crop, p.brightness, p.contrast, p.saturation, p.resolution])
    const [v] = this.s.prep.get(key, () => {
      const img = prepare(this.src!, { ...p, ...basisView(p) })
      return { img, lab: toLabImage(img), W: img.width, H: img.height }
    })
    return [v, key]
  }

  /** Regions and colours of a part of the picture as they are now, to be kept. Null if there is nothing there. */
  freeze(project: Project, what: { area: string } | { at: Pt } | 'all', id: string): Frozen | null {
    this.run(project)
    const { params: p, areas, edits } = project, done = this.s.edit.last!, { W, H } = this.s.prep.last!
    let inside: (i: number) => boolean
    if (what === 'all') inside = () => true
    else if ('area' in what) {
      const a = areas.find((x) => x.id === what.area)
      if (!a) return null
      const m = maskOf(a, areas, basisView(p), W, H)
      inside = (i) => !!m[i]
    } else {
      const [u, v] = toArt(basisView(p), what.at)
      if (u < 0 || v < 0 || u >= 1 || v >= 1) return null
      const r = done.map[Math.floor(v * H) * W + Math.floor(u * W)]
      inside = (i) => done.map[i] === r
    }
    return takeFrozen(done, W, H, p, inside, id, [...edits, ...areas].map((e) => e.id))
  }

  run({ params: p, areas, strokes, edits }: Project): Result {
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
    const [{ lab, W, H }, k0] = this.prep(p)
    timings.prepare = performance.now() - t0
    const N = W * H
    const mm = conversionScale(p, W, H)

    // A frozen area keeps the purpose it had, so that freezing alone changes nothing around it
    const kGuide = JSON.stringify([k0, areas.filter((a) => a.points.length || a.use !== 'none').map(({ frozen: _, ...a }) => a), strokes])
    const guides = step('guides', s.guides, kGuide, () => makeGuides(basisView(p), areas, strokes, W, H))
    const { group: outlines, singles, outlined, level } = guides, walls = outlined.size > 0

    // 1. Divide into many small pieces, using the chosen method
    const strength = p.method === 'kmeans' ? 0 : p.smoothing
    const kSmooth = JSON.stringify([k0, p.method === 'meanshift', strength])
    const smooth = step('smooth', s.smooth, kSmooth, () =>
      p.method === 'meanshift' ? meanShift(lab, W, H, 6 + p.smoothing / 12, 5 + p.smoothing / 5)
        : strength ? smoothImage(lab, W, H, 2 + strength / 4, 6 + strength * 0.45) : lab)
    const clusters = p.method === 'edges' || p.method === 'meanshift' ? 0 : p.maxColors
    const kBase = JSON.stringify([kSmooth, p.method, p.edgeScale, p.smallShapes, clusters])
    const divide = (guide: Float32Array, weight: Float32Array | null, group: Int32Array): Base => {
      const g = gradient(guide, W, H, p.edgeScale)
      const label = p.method === 'edges' ? watershed(g, W, H).map : p.method === 'meanshift' ? flatAreas(guide, W, H, 2.5) : quantise(guide, N, p)
      if (singles.size && group === outlines) for (let i = 0; i < N; i++) if (singles.has(outlines[i])) label[i] = -1 - outlines[i]
      const c = components(label, W, H, group)
      const gr = new Graph(c.map, c.count, W, H, lab, group, g)
      let w: Float32Array | null = null
      if (weight) { w = new Float32Array(c.count); for (let i = 0; i < N; i++) w[c.map[i]] += weight[i] }
      return { map: c.map, tree: buildMergeTree(gr, p.smallShapes, w) }
    }
    // The picture without any areas. It sets the price at which merging stops, for areas too.
    const plain = step('regions', s.base, kBase, () => divide(smooth, null, new Int32Array(N)))

    // 2. Merge similar neighbours down to the requested level of detail
    const NOISE = 3, regionsAt = (detail: number) => Math.round(30 * 100 ** (detail / 100))
    const price = priceOf(plain.tree, regionsAt(p.detail), NOISE)
    const kLevel = level ? [p.level, p.detail, p.smoothing] : 0
    let detail: Float32Array | null = null, pieces = plain
    let kPieces = kBase
    if (level) detail = perLevel(level, 1, (l) => Math.sqrt(p.minArea / localParams(p, l).minArea))
    if (level || walls) {
      kPieces = JSON.stringify([kBase, kGuide, kLevel])
      pieces = step('areas', s.areas, kPieces, () => {
        if (!level) return divide(smooth, null, outlines)
        let guide = smooth
        if (smooth !== lab) {
          // More detail also means less smoothing
          const keep = perLevel(level, 0, (l) => 0.8 * Math.max(0, 1 - localParams(p, l).smoothing / p.smoothing))
          guide = Float32Array.from(smooth)
          for (let i = 0; i < N; i++) if (keep[i] > 0) for (let c = i * 3; c < i * 3 + 3; c++) guide[c] += (lab[c] - guide[c]) * keep[i]
        }
        return divide(guide, perLevel(level, 1, (l) => price / priceOf(plain.tree, regionsAt(localParams(p, l).detail), NOISE)), outlines)
      })
    }
    const kCut = kPieces + price
    const cut = step('merge', s.cut, kCut, () => {
      const r = relabel(pieces.map, cutTree(pieces.tree, price))
      const area = new Float64Array(r.count), mean = new Float32Array(r.count * 3)
      for (let i = 0; i < N; i++) { const q = r.map[i]; area[q]++; for (let c = 0; c < 3; c++) mean[q * 3 + c] += lab[i * 3 + c] }
      for (let q = 0; q < r.count; q++) for (let c = 0; c < 3; c++) mean[q * 3 + c] /= area[q]
      const radius = new Float32Array(r.count), d = edgeDistance(r.map, W, H)
      for (let i = 0; i < N; i++) if (d[i] > radius[r.map[i]]) radius[r.map[i]] = d[i]
      return { map: r.map, count: r.count, mean, area, radius, borders: bordersOf(r.map, W, H) }
    })

    // 3. Choose the colours
    const minArea = p.minArea / (mm * mm), minWidth = p.minWidth / mm
    const ice = step('frozen', s.ice, JSON.stringify([k0, areas.map((a) => a.frozen?.id)]), () => layIce(areas.flatMap((a) => a.frozen ?? []), p, W, H))
    const kIce = areas.flatMap((a) => a.frozen?.id ?? [])
    const kPal = JSON.stringify([kIce, kCut, p.maxColors, p.minColorDistance, p.distinctive, p.colorMode, p.colorMode === 'auto' ? 0 : p.lockedColors, minArea, minWidth])
    const palette = step('palette', s.palette, kPal, () => {
      // Pieces that step 4 will absorb anyway must not use up colours
      let keep = Array.from(cut.area.keys()).filter((q) => cut.area[q] >= minArea && 2 * cut.radius[q] >= minWidth)
      if (keep.length < 2) keep = Array.from(cut.area.keys())
      const lab = keep.flatMap((q) => Array.from(cut.mean.subarray(q * 3, q * 3 + 3))), area = keep.map((q) => cut.area[q])
      const o = { max: p.maxColors, minDistance: p.minColorDistance, distinctive: p.distinctive, mode: p.colorMode, locked: p.lockedColors, minWeight: minArea }
      let cs: Swatch[]
      if (o.mode === 'only' && o.locked.length) cs = choosePalette(lab, area, o)
      else {
        const at = new Map(keep.map((q, i) => [q, i]))
        const borders = cut.borders.flatMap(({ a, b, len }) => (at.has(a) && at.has(b) ? [{ a: at.get(a)!, b: at.get(b)!, len }] : []))
        const choose = (o: PaletteOptions) => protectBorders(choosePalette(lab, area, o), lab, area, borders, o)
        cs = choose(o)
        // Colours in frozen parts count towards the maximum, except those the user made by hand
        const cold = [...new Set((ice?.regions ?? []).filter((r) => r.origin !== 'edited').map((r) => r.hex))]
        if (cold.length) {
          cs = followFrozen(cs, cold, o.minDistance)
          const extra = cold.filter((h) => !cs.some((c) => c.hex === h)).length
          if (extra && cs.length + extra > o.max) {
            const own = o.mode === 'auto' ? [] : o.locked
            cs = choose({ ...o, mode: 'mixed', locked: [...own, ...cold] }).map((c) => ({ ...c, locked: c.locked && own.includes(c.hex) }))
          }
        }
        cs = claimLocked(cs, lab, area.length)
      }
      const cold = [...new Set((ice?.regions ?? []).filter((r) => r.origin !== 'edited').map((r) => r.hex))].filter((h) => !cs.some((c) => c.hex === h))
      return [...cs, ...cold.map((hex) => ({ hex, lab: hexToLab(hex), locked: false, cold: true }))].sort((a, b) => hueKey(hexToLab(a.hex)) - hueKey(hexToLab(b.hex)))
    })

    // 4. Make every region big enough to colour
    const group = step('pockets', s.pockets, JSON.stringify([kGuide, minArea, minWidth]), () => (walls ? absorbPockets(outlines, W, H, minArea, minWidth) : outlines))
    const kClean = JSON.stringify([kPal, kLevel, minWidth, p.trimThin, Math.ceil(Math.min(p.outlineSmooth, 61) / 30)])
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
      if (walls) r = mergeSmall(dissolveStrips(r, W, H, group, 2 * minWidth), W, H, lab, group, minArea, minWidth, detail)
      if (p.trimThin > 0) {
        r = trimThin(r, W, H, group, (minWidth / 2) * (p.trimThin / 100), detail)
        r = mergeSmall(r, W, H, lab, group, minArea, minWidth, detail)
      }
      return r
    })

    // 5. The user's own changes
    const kEdit = JSON.stringify([kClean, edits])
    const done = step('edits', s.edit, kEdit, () => applyEdits({
      base: clean, W, H, lab, group, singles, ice, edits, view: basisView(p), minArea, minWidth, detail,
      palette: palette.map((c) => ({ hex: c.hex, origin: c.locked ? 'locked' as const : 'auto' as const })),
    }))

    // 6. The part of it on show, the way round it is shown
    const kFrame = JSON.stringify([kEdit, p.crop, p.rotate, p.flipH, p.flipV])
    const seen = step('frame', s.frame, kFrame, () => frame(done.map, done.count, W, H, ice?.at ?? null, p, minArea / 4)), { W: w, H: h } = seen

    // 7. Outlines and numbers
    const smoothness = Math.round((p.outlineSmooth / 100) ** 1.5 * 60)
    const { arcs, rings } = step('outlines', s.arcs, JSON.stringify([kFrame, smoothness]), () => traceArcs(seen.map, w, h, smoothness, 0.18, 0.5 - 0.42 * (p.outlineSmooth / 100)))
    const dist = step('distance', s.dist, kFrame, () => edgeDistance(seen.map, w, h))
    // Colours that were cropped away need no number
    const used = new Set(seen.ids.map((r) => done.color[r])), number = new Map<number, number>()
    const pal = done.palette.flatMap((c, k) => { if (!used.has(k)) return []; number.set(k, number.size); return [{ ...c, regions: 0, area: 0 }] })
    const color = seen.ids.map((r) => number.get(done.color[r])!)
    const real = layout(p, w, h, pal.length).scale
    const t1 = performance.now()
    const { labels, unlabelled } = p.numbers
      ? placeLabels(seen.map, dist, w, h, color, color.length, {
        size: Math.max(p.numberSize, p.numberMin) / real, min: p.numberMin / real, repeat: p.numberRepeat / real, bridge: p.numberBridge / real, tiny: p.tinyRegions,
      })
      : { labels: [], unlabelled: 0 }
    timings.numbers = performance.now() - t1

    const area = new Float64Array(color.length)
    for (let i = 0; i < seen.map.length; i++) area[seen.map[i]]++
    color.forEach((c, r) => { pal[c].regions++; pal[c].area += area[r] / (w * h) })
    timings.total = performance.now() - t0
    return {
      width: w, height: h, regionMap: seen.map, full: { width: W, height: H, map: done.map }, frozen: seen.frozen, arcs, labels, unlabelled, palette: pal, timings,
      issues: [...done.issues, ...(ice ? hiddenAreas(areas, outlined, outlines, ice) : [])],
      regions: seen.ids.map((id, r) => ({ id, color: color[r], area: area[r], rings: rings[r], drawn: !!done.drawn[id], frozen: (['no', 'part', 'all'] as const)[done.frozen[id]], frozenBy: done.frozenBy[id] })),
    }
  }
}

/** A value for every pixel that has a detail level of its own, and `rest` for the others. */
function perLevel(level: Float32Array, rest: number, value: (l: number) => number): Float32Array {
  const known = new Map<number, number>()
  return level.map((l) => {
    if (Number.isNaN(l)) return rest
    let v = known.get(l)
    if (v === undefined) known.set(l, (v = value(l)))
    return v
  })
}

/** Areas that want to change the regions where these are frozen */
function hiddenAreas(areas: Area[], outlined: Map<number, string>, group: Int32Array, ice: Ice): Issue[] {
  const out: Issue[] = []
  for (const [g, id] of outlined) {
    if (areas.find((a) => a.id === id)?.frozen) continue
    let all = 0, cold = 0
    for (let i = 0; i < group.length; i++) if (group[i] === g) { all++; if (ice.at[i] >= 0 && !ice.regions[ice.at[i]].from.done.includes(id)) cold++ }
    if (all && cold > all * 0.5) out.push({ id, message: 'Most of this area is frozen, and stays as it is there.' })
  }
  return out
}

/**
 * Crop, flip and turn a finished conversion, by looking up where each visible pixel comes from. A region cut by the
 * new edge keeps its colour and number; only slivers smaller than `speck` pixels are left to their neighbours.
 */
function frame(full: Int32Array, count: number, W: number, H: number, ice: Int32Array | null, p: Params, speck: number): Framed {
  const c = p.crop, b = p.basis.crop, cropped = !contains(c, b)
  const mask = (at: (i: number) => number, n: number) => (ice ? Uint8Array.from({ length: n }, (_, i) => +(ice[at(i)] >= 0)) : null)
  if (!cropped && !p.rotate && !p.flipH && !p.flipV) return { map: full, W, H, ids: Array.from({ length: count }, (_, i) => i), frozen: mask((i) => i, W * H) }
  const cw = Math.max(4, Math.round((W * c.w) / b.w)), ch = Math.max(4, Math.round((H * c.h) / b.h))
  const turned = p.rotate % 180 !== 0, [w, h] = turned ? [ch, cw] : [cw, ch]
  const px = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)))
  const across = Array.from({ length: w }, (_, x) => toOriginal(p, [(x + 0.5) / w, 0.5])), down = Array.from({ length: h }, (_, y) => toOriginal(p, [0.5, (y + 0.5) / h]))
  const X = (turned ? down : across).map(([u]) => px((u - b.x) / b.w, W)), Y = (turned ? across : down).map(([, v]) => px((v - b.y) / b.h, H))
  const at = (i: number) => { const x = i % w, y = (i / w) | 0; return turned ? Y[x] * W + X[y] : Y[y] * W + X[x] }
  const map = Int32Array.from({ length: w * h }, (_, i) => full[at(i)])
  if (cropped) {
    const parts = components(map, w, h), size = new Float64Array(parts.count), edge = new Uint8Array(parts.count), whole = new Float64Array(count)
    for (let i = 0; i < full.length; i++) whole[full[i]]++
    const own = new Int32Array(parts.count)
    for (let i = 0; i < map.length; i++) { const q = parts.map[i], x = i % w; size[q]++; own[q] = map[i]; if (!x || x === w - 1 || i < w || i >= map.length - w) edge[q] = 1 }
    const drop = size.map((s, q) => +(edge[q] && s < speck && s < 0.5 * whole[own[q]]))
    if (drop.includes(1) && drop.includes(0)) {
      const queue: number[] = []
      for (let i = 0; i < map.length; i++) if (drop[parts.map[i]]) map[i] = -1; else queue.push(i)
      for (let k = 0; k < queue.length; k++) {
        const i = queue[k], x = i % w
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < map.length && map[j] < 0) { map[j] = map[i]; queue.push(j) }
      }
    }
  }
  const r = relabel(map, Int32Array.from({ length: count }, (_, i) => i))
  return { map: r.map, W: w, H: h, ids: r.from, frozen: mask(at, w * h) }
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

function makeGuides(view: View, areas: Area[], strokes: Stroke[], W: number, H: number): Guides {
  const group = new Int32Array(W * H), singles = new Set<number>(), outlined = new Map<number, string>()
  const level = new Float32Array(W * H).fill(NaN)
  // What lies outside a shape goes under the shapes themselves
  const order = areas.map((a, k) => [a, k + 1] as const).filter(([a]) => a.use !== 'none').sort(([a], [b]) => +(b.covers !== 'inside') - +(a.covers !== 'inside'))
  for (const [a, g] of order) {
    const wall = a.use === 'single' || a.outline, own = a.use === 'detail' && a.level !== null
    if (!wall && !own) continue
    const m = maskOf(a, areas, view, W, H)
    for (let i = 0; i < m.length; i++) if (m[i]) { if (wall) group[i] = g; if (a.use === 'detail') level[i] = a.level ?? NaN }
    if (wall) outlined.set(g, a.id)
    if (a.use === 'single') singles.add(g)
  }
  if (strokes.length) {
    const marks = new Float32Array(W * H).fill(NaN), across = Math.max(W / view.crop.w, H / view.crop.h)
    for (const s of strokes) {
      const r = Math.max(1, s.radius * across), v = s.level ?? NaN // the radius is relative to the longer side of the original
      const pts = s.points.map((q) => toArt(view, q)).map(([a, b]) => [a * W, b * H])
      let prev = pts[0]
      for (const q of pts) {
        const n = Math.max(1, Math.ceil(Math.hypot(q[0] - prev[0], q[1] - prev[1]) / (r / 2)))
        for (let t = 1; t <= n; t++) {
          const cx = prev[0] + ((q[0] - prev[0]) * t) / n, cy = prev[1] + ((q[1] - prev[1]) * t) / n
          for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, cx + r); x++)
            if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) marks[y * W + x] = v
        }
        prev = q
      }
    }
    marks.forEach((v, i) => { if (!Number.isNaN(v)) level[i] = v })
  }
  return { group, singles, outlined, level: level.some((v) => !Number.isNaN(v)) ? level : null }
}

/** 1 for each pixel of an area */
export function maskOf(a: Area, all: Area[], view: View, W: number, H: number): Uint8Array {
  const m = new Uint8Array(W * H), other = a.covers === 'inside' ? 1 : 0
  if (a.covers !== 'inside') m.fill(1)
  for (const s of a.covers === 'rest' ? all.filter((x) => x.covers !== 'rest') : [a])
    if (s.points.length) fillPolygon(s.points.map((q) => toArt(view, q)).map(([u, v]) => [u * W, v * H]), W, H, (i) => { m[i] = other })
  return m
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

