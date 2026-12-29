import { deltaE, hexToLab, labToHex, type Lab } from './color'
import { applyEdits, type EditedState } from './edits'
import { colourIce, forgetOthers, layIce, takeFrozen, type Ice } from './frozen'
import { absorbPockets, edgeDistance, buildMergeTree, components, cutTree, dissolveStrips, fuse, Graph, majority, joinAlike, mergeSmall, priceOf, relabel, trimThin, watershed, type Colored, type MergeTree } from './regions'
import { gradient, meanShift, smoothImage } from './filters'
import { basisView, contains, cropOf, stretchOf, toArt, toOriginal, type View } from './geometry'
import { conversionScale, layout } from './paper'
import { choosePalette, claimLocked, followFrozen, nearest, protectBorders, type Border, type PaletteOptions, type Swatch } from './palette'
import { placeLabels } from './labels'
import { prepare, toLabImage, type RGBA } from './prepare'
import { traceArcs } from './contours'
import { ADJUST_KEYS, FRAME_KEYS, localParams } from './schema'
import type { Area, Frozen, Issue, Keeps, Params, Project, Pt, Result, Stroke } from './types'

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
interface Measured { mean: Float32Array; area: Float64Array; borders: Border[] }
interface Cut extends Measured { map: Int32Array; count: number; radius: Float32Array }
/** Step by step: the finished regions, before any colour is chosen */
interface Shaped extends EditedState, Measured {}
interface Coloured { palette: Swatch[]; color: Int32Array }
type Dyed = Coloured & { still: Ice | null }

/** What to freeze: a part of the picture, the region at a place, every region of a colour, or everything */
export type Target = { area: string } | { at: Pt } | { colour: string } | 'all'
/** 'regions' stops before colours are chosen, and shows each region in its own average colour */
export type Stop = 'regions' | undefined

const adjusted = (p: Params) => ADJUST_KEYS.map((k) => p[k])

export class Pipeline {
  private src: RGBA | null = null
  private srcId = 0
  private s = {
    prep: new Stage<Prepared>(), view: new Stage<RGBA>(), guides: new Stage<Guides>(), pockets: new Stage<Int32Array>(), smooth: new Stage<Float32Array>(),
    base: new Stage<Base>(), areas: new Stage<Base>(), cut: new Stage<Cut>(), palette: new Stage<Swatch[]>(), clean: new Stage<Colored>(), ice: new Stage<Ice | null>(),
    shaped: new Stage<Shaped>(), coloured: new Stage<Dyed>(), edit: new Stage<EditedState>(), frame: new Stage<Framed>(), dist: new Stage<Float32Array>(), arcs: new Stage<ReturnType<typeof traceArcs>>(),
  }

  setImage(src: RGBA) { this.src = src; this.srcId++ }

  /** The adjusted image as shown: cropped, turned and flipped */
  prepared(p: Params): RGBA {
    return this.s.view.get(JSON.stringify([this.srcId, FRAME_KEYS.map((k) => p[k]), adjusted(p)]), () => prepare(this.src!, p))[0]
  }

  private prep(p: Params): [Prepared, string] {
    const key = JSON.stringify([this.srcId, p.basis.crop, adjusted(p)])
    const [v] = this.s.prep.get(key, () => {
      const img = prepare(this.src!, { ...p, ...basisView(p), stretch: 100 })
      return { img, lab: toLabImage(img), W: img.width, H: img.height }
    })
    return [v, key]
  }

  /** Regions and colours of a part of the picture as they are now, to be kept. Null if there is nothing there. */
  freeze(project: Project, what: Target, id: string, keeps: Keeps = 'both', stop?: Stop): Frozen | null {
    this.run(project, stop)
    const { params: p, areas, edits } = project, done = this.s.edit.last!, { W, H } = this.s.prep.last!
    let inside: (i: number) => boolean
    if (what === 'all') inside = () => true
    else if ('area' in what) {
      const a = areas.find((x) => x.id === what.area)
      if (!a) return null
      const m = maskOf(a, areas, basisView(p), W, H)
      inside = (i) => !!m[i]
    } else if ('colour' in what) {
      const k = done.palette.findIndex((c) => c.hex === what.colour)
      inside = (i) => done.color[done.map[i]] === k
    } else {
      const [u, v] = toArt(basisView(p), what.at)
      if (u < 0 || v < 0 || u >= 1 || v >= 1) return null
      const r = done.map[Math.floor(v * H) * W + Math.floor(u * W)]
      inside = (i) => done.map[i] === r
    }
    return takeFrozen(done, W, H, p, inside, id, [...edits, ...areas].map((e) => e.id), keeps, project.flow === 'steps')
  }

  run({ flow, params: p, areas, strokes, edits }: Project, stop?: Stop): Result {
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
      const radius = new Float32Array(r.count), d = edgeDistance(r.map, W, H)
      for (let i = 0; i < N; i++) if (d[i] > radius[r.map[i]]) radius[r.map[i]] = d[i]
      return { map: r.map, count: r.count, radius, ...measure(r.map, r.count, lab, W, H) }
    })

    const minArea = p.minArea / (mm * mm), minWidth = p.minWidth / mm
    const group = step('pockets', s.pockets, JSON.stringify([kGuide, minArea, minWidth]), () => (walls ? absorbPockets(outlines, W, H, minArea, minWidth) : outlines))
    const kSize = JSON.stringify([kLevel, minArea, minWidth, p.trimThin, Math.ceil(Math.min(p.outlineSmooth, 61) / 30)])
    /** Make every region big enough to colour. `of` is the colour of each piece, or in steps its number, and `k` how many there are. */
    const tidy = (map: Int32Array, of: Int32Array, k: number): Colored => {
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
        const m = majority(majority(px, W, H, group, rad, k), W, H, group, 2, k)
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
    }
    const places = { W, H, lab, group, singles, view: basisView(p), minArea, minWidth, detail }
    const all = areas.flatMap((a) => a.frozen ?? [])
    forgetOthers(all)
    const look = { max: p.maxColors, minDistance: p.minColorDistance, distinctive: p.distinctive, mode: p.colorMode, locked: p.lockedColors, minWeight: minArea }
    const kLook = JSON.stringify([p.maxColors, p.minColorDistance, p.distinctive, p.colorMode, p.colorMode === 'auto' ? 0 : p.lockedColors, minArea])
    let done: EditedState, kEdit: string, ice: Ice | null, mask: Uint8Array | null = null, shape: Uint8Array | null = null, by: string[][] | null = null
    if (flow === 'steps') {
      // Step by step: first the regions, with all that was done to them, and only then their colours
      const shapes = all.filter((f) => f.keeps !== 'colours'), hues = all.filter((f) => f.keeps !== 'regions')
      const [made, dyed] = [true, false].map((shape) => edits.filter((e) => (e.kind === 'merge' || e.kind === 'split') === shape))
      ice = step('frozen', s.ice, JSON.stringify([k0, shapes.map((f) => f.id)]), () => layIce(shapes, p, W, H))
      const kTidy = JSON.stringify([kCut, kGuide, kSize, p.alike, level && p.level]), kShape = JSON.stringify([kTidy, shapes.map((f) => f.id), made])
      const join = (map: Int32Array, count: number, group: Int32Array) => joinAlike(map, count, W, H, lab, group, level ? perLevel(level, p.alike, (l) => localParams(p, l).alike) : p.alike)
      const shaped = step('shapes', s.shaped, kShape, () => {
        const r = step('cleanup', s.clean, kTidy, () => {
          const first = join(cut.map, cut.count, outlines), r = tidy(first.map, first.color, first.count)
          return join(r.map, r.count, group)
        })
        const e = applyEdits({ ...places, round: { of: 'regions' }, base: r, ice, edits: made, palette: Array.from({ length: r.count }, () => ({ hex: '#000000', origin: 'auto' as const })) })
        return { ...e, ...measure(e.map, e.count, lab, W, H) }
      })
      if (stop === 'regions') {
        kEdit = kShape + 'only'
        done = step('edits', s.edit, kEdit, () => ({
          ...shaped, color: Int32Array.from({ length: shaped.count }, (_, q) => q),
          palette: Array.from({ length: shaped.count }, (_, q) => ({ hex: labToHex(shaped.mean.subarray(q * 3, q * 3 + 3) as unknown as Lab), origin: 'auto' as const })),
        }))
      } else {
        const parts = areas.filter((a) => a.colors), kDye = JSON.stringify([kShape, kLook, hues.map((f) => f.id), parts.map((a) => [a.id, a.points, a.covers, a.colors]), parts.some((a) => a.covers === 'rest') && areas.map((a) => a.points)])
        const { palette, color, still } = step('palette', s.coloured, kDye, () => {
          const still = hues.length ? colourIce(layIce(hues, p, W, H)!, shaped.map, shaped.count) : null
          return { ...colourParts(shaped, partsOf(shaped, parts, areas, basisView(p), W, H), parts.map((a) => a.colors!), look, coldOf(still)), still }
        })
        kEdit = JSON.stringify([kDye, dyed, p.joinSame])
        done = step('edits', s.edit, kEdit, () => applyEdits({
          ...places, round: { of: 'colours', join: p.joinSame, hold: shaped.frozen, apart: shaped.apart }, base: { map: shaped.map, count: shaped.count, color }, ice: still, edits: dyed, palette: named(palette),
        }))
      }
      // Regions keep their place in both rounds, so any pixel tells which was which
      shape = new Uint8Array(done.count); by = done.frozenBy.map((x) => [...x])
      const seen = new Uint8Array(done.count)
      for (let i = 0; i < N; i++) { const r = done.map[i]; if (!seen[r]) { seen[r] = 1; shape[r] = shaped.frozen[shaped.map[i]]; for (const f of shaped.frozenBy[shaped.map[i]]) if (!by[r].includes(f)) by[r].push(f) } }
      const still = stop === 'regions' ? null : s.coloured.last!.still
      if (ice || still) mask = Uint8Array.from({ length: N }, (_, i) => (ice && ice.at[i] >= 0 ? 1 : 0) + (still && still.at[i] >= 0 ? 2 : 0))
      if (stop !== 'regions') done = { ...done, issues: [...shaped.issues, ...done.issues] }
    } else {
      // 3. Choose the colours
      ice = step('frozen', s.ice, JSON.stringify([k0, areas.map((a) => a.frozen?.id)]), () => layIce(all, p, W, H))
      const kPal = JSON.stringify([all.map((f) => f.id), kCut, kLook, minWidth])
      const palette = step('palette', s.palette, kPal, () => {
        // Pieces that step 4 will absorb anyway must not use up colours
        let keep = Array.from(cut.area.keys()).filter((q) => cut.area[q] >= minArea && 2 * cut.radius[q] >= minWidth)
        if (keep.length < 2) keep = Array.from(cut.area.keys())
        const at = new Map(keep.map((q, i) => [q, i]))
        const borders = cut.borders.flatMap(({ a, b, len }) => (at.has(a) && at.has(b) ? [{ a: at.get(a)!, b: at.get(b)!, len }] : []))
        return byHue(pickColours(keep.flatMap((q) => Array.from(cut.mean.subarray(q * 3, q * 3 + 3))), keep.map((q) => cut.area[q]), borders, look, coldOf(ice)))
      })

      // 4. Make every region big enough to colour
      const kClean = JSON.stringify([kPal, kSize])
      const clean = step('cleanup', s.clean, kClean, () => tidy(cut.map, Int32Array.from({ length: cut.count }, (_, q) => nearest(palette, [cut.mean[q * 3], cut.mean[q * 3 + 1], cut.mean[q * 3 + 2]])), palette.length))

      // 5. The user's own changes
      kEdit = JSON.stringify([kClean, edits])
      done = step('edits', s.edit, kEdit, () => applyEdits({ ...places, base: clean, ice, edits, palette: named(palette) }))
      const at = ice?.at
      if (at) mask = Uint8Array.from(at, (q) => +(q >= 0))
    }

    // 6. The part of it on show, the way round it is shown
    const kFrame = JSON.stringify([kEdit, FRAME_KEYS.map((k) => p[k])])
    const seen = step('frame', s.frame, kFrame, () => frame(done.map, done.count, W, H, mask, p, minArea / 4)), { W: w, H: h } = seen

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
    const { labels, unlabelled } = p.numbers && stop !== 'regions'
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
      regions: seen.ids.map((id, r) => ({ id, color: color[r], area: area[r], rings: rings[r], drawn: !!done.drawn[id], frozen: HOW_MUCH[done.frozen[id]], shape: HOW_MUCH[(shape ?? done.frozen)[id]], frozenBy: (by ?? done.frozenBy)[id] })),
    }
  }
}

const HOW_MUCH = ['no', 'part', 'all'] as const

/** Average colour and size of each region, and where they touch */
const measure = (map: Int32Array, count: number, lab: Float32Array, W: number, H: number): Measured => {
  const area = new Float64Array(count), mean = new Float32Array(count * 3)
  for (let i = 0; i < map.length; i++) { const q = map[i]; area[q]++; for (let c = 0; c < 3; c++) mean[q * 3 + c] += lab[i * 3 + c] }
  for (let q = 0; q < count; q++) for (let c = 0; c < 3; c++) mean[q * 3 + c] /= area[q]
  return { area, mean, borders: bordersOf(map, W, H) }
}

const named = (cs: Swatch[]) => cs.map((c) => ({ hex: c.hex, origin: c.locked ? 'locked' as const : 'auto' as const }))
const byHue = (cs: Swatch[]) => cs.sort((a, b) => hueKey(hexToLab(a.hex)) - hueKey(hexToLab(b.hex)))
/** Colours of frozen parts, except those the user made by hand */
const coldOf = (ice: Ice | null) => [...new Set((ice?.regions ?? []).filter((r) => r.origin !== 'edited').map((r) => r.hex))]

/** The palette for some regions. Colours only frozen parts have come last, marked as such. */
function pickColours(lab: number[], area: number[], borders: Border[], o: PaletteOptions, cold: string[]): Swatch[] {
  let cs: Swatch[]
  if (o.mode === 'only' && o.locked.length) cs = choosePalette(lab, area, o)
  else {
    const choose = (o: PaletteOptions) => protectBorders(choosePalette(lab, area, o), lab, area, borders, o)
    cs = choose(o)
    if (cold.length) {
      // Colours in frozen parts count towards the maximum
      cs = followFrozen(cs, cold, o.minDistance)
      const extra = cold.filter((h) => !cs.some((c) => c.hex === h)).length
      if (extra && cs.length + extra > o.max) {
        const own = o.mode === 'auto' ? [] : o.locked
        cs = choose({ ...o, mode: 'mixed', locked: [...own, ...cold] }).map((c) => ({ ...c, locked: c.locked && own.includes(c.hex) }))
      }
    }
    cs = claimLocked(cs, lab, area.length)
  }
  return [...cs, ...cold.filter((h) => !cs.some((c) => c.hex === h)).map((hex) => ({ hex, lab: hexToLab(hex), locked: false, cold: true }))]
}

/** Which part with its own number of colours each region belongs to: its place in the list, or -1. */
function partsOf(r: Shaped, parts: Area[], areas: Area[], view: View, W: number, H: number): Int32Array {
  const of = new Int32Array(r.count).fill(-1)
  // What lies outside a shape goes under the shapes themselves
  for (const inside of [false, true]) parts.forEach((a, k) => {
    if ((a.covers === 'inside') !== inside) return
    const m = maskOf(a, areas, view, W, H), n = new Float64Array(r.count)
    for (let i = 0; i < m.length; i++) if (m[i]) n[r.map[i]]++
    n.forEach((v, q) => { if (v >= 0.5 * r.area[q]) of[q] = k })
  })
  return of
}

/**
 * Colours for finished regions. Each part gets a palette of its own, and the rest of the picture shares one. Nearly
 * equal colours in two parts become one pencil.
 */
function colourParts(r: Shaped, part: Int32Array, limits: number[], o: PaletteOptions, cold: string[]): Coloured {
  const all: Swatch[] = [], allowed: Set<Swatch>[] = [], at = (q: number): Lab => [r.mean[q * 3], r.mean[q * 3 + 1], r.mean[q * 3 + 2]]
  for (let k = -1; k < limits.length; k++) {
    const list = Array.from(part.keys()).filter((q) => part[q] === k), index = new Map(list.map((q, i) => [q, i]))
    const mine = (allowed[k + 1] = new Set<Swatch>())
    if (!list.length) { if (k < 0) for (const c of cold) all.push({ hex: c, lab: hexToLab(c), locked: false, cold: true }); continue }
    const borders = r.borders.flatMap(({ a, b, len }) => (index.has(a) && index.has(b) ? [{ a: index.get(a)!, b: index.get(b)!, len }] : []))
    const own = pickColours(list.flatMap(at), list.map((q) => r.area[q]), borders, k < 0 ? o : { ...o, max: limits[k], mode: o.mode === 'only' ? 'only' : 'auto' }, k < 0 ? cold : [])
    for (const c of own) {
      let same = k < 0 ? undefined : all.find((x) => x.hex === c.hex), near = Math.max(o.minDistance, 5)
      if (k >= 0 && !same && !c.locked) for (const x of all) { const d = deltaE(x.lab, c.lab); if (d < near) { near = d; same = x } }
      if (!same) all.push((same = c))
      mine.add(same)
      if (k >= 0) same.cold = false
    }
  }
  const palette = byHue(all), sets = allowed.map((s) => palette.map((c) => (s.has(c) ? c : { ...c, cold: true })))
  // A colour that so far only frozen parts had may now serve another part, but not the ones that did not choose it
  return { palette, color: Int32Array.from(part, (k, q) => nearest(sets[k + 1], at(q))) }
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
function frame(full: Int32Array, count: number, W: number, H: number, ice: Uint8Array | null, p: Params, speck: number): Framed {
  const c = cropOf(p), b = p.basis.crop, cropped = !contains(c, b) || p.angle !== 0
  const mask = (at: (i: number) => number, n: number) => (ice ? Uint8Array.from({ length: n }, (_, i) => ice[at(i)]) : null)
  if (!cropped && !p.rotate && !p.flipH && !p.flipV && p.stretch === 100) return { map: full, W, H, ids: Array.from({ length: count }, (_, i) => i), frozen: mask((i) => i, W * H) }
  const cw = Math.max(4, Math.round((W * c.w) / b.w)), ch = Math.max(4, Math.round((H * c.h) / b.h))
  const turned = p.rotate % 180 !== 0, [sx, sy] = stretchOf(p), w = Math.max(4, Math.round((turned ? ch : cw) * sx)), h = Math.max(4, Math.round((turned ? cw : ch) * sy))
  const px = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)))
  const across = Array.from({ length: w }, (_, x) => toOriginal(p, [(x + 0.5) / w, 0.5])), down = Array.from({ length: h }, (_, y) => toOriginal(p, [0.5, (y + 0.5) / h]))
  const X = (turned ? down : across).map(([u]) => px((u - b.x) / b.w, W)), Y = (turned ? across : down).map(([, v]) => px((v - b.y) / b.h, H))
  const o = toOriginal(p, [0, 0]), u = toOriginal(p, [1, 0]), v = toOriginal(p, [0, 1])
  const at = (i: number) => {
    const x = i % w, y = (i / w) | 0
    // Levelled: rows and columns of the original no longer line up with those of the picture
    if (p.angle) { const s = (x + 0.5) / w, t = (y + 0.5) / h; return px((o[1] + s * (u[1] - o[1]) + t * (v[1] - o[1]) - b.y) / b.h, H) * W + px((o[0] + s * (u[0] - o[0]) + t * (v[0] - o[0]) - b.x) / b.w, W) }
    return turned ? Y[x] * W + X[y] : Y[y] * W + X[x]
  }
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
  if (a.covers === 'all') return m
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

