import { deltaE, hexToLab, type Lab } from './color'
import { freezeOver, type Ice } from './frozen'
import { toArt, type View } from './geometry'
import { edgeDistance, resolve, type Colored } from './regions'
import type { Edit, Issue, PaletteEntry, Pt, Samples } from './types'

type Swatch = { hex: string; origin: PaletteEntry['origin']; editId?: string; joined?: boolean }
export interface EditedState {
  map: Int32Array
  count: number
  color: Int32Array
  drawn: Uint8Array
  /** 0 = not frozen, 1 = in part, 2 = completely */
  frozen: Uint8Array
  frozenBy: string[][]
  palette: Swatch[]
  issues: Issue[]
  /** Pairs of regions that were cut apart, or that an outline divides */
  apart: [number, number][]
}
export interface EditInput {
  /**
   * Step by step, the changes are made in two rounds. In the first every region counts as a colour of its own, so none
   * join. In the second only colours change, and touching regions of one colour join only if `join` says so; those in
   * `hold` never do.
   */
  round?: { of: 'regions' } | { of: 'colours'; join: boolean; hold: Uint8Array; apart: [number, number][] }
  base: Colored
  W: number
  H: number
  lab: Float32Array
  /** Which drawn outline each pixel belongs to, 0 = none, and which of them are one region */
  group: Int32Array
  singles: Set<number>
  ice: Ice | null
  palette: Swatch[]
  edits: Edit[]
  view: View
  /** Smallest useful region, in pixels, and how much finer each place is */
  minArea: number
  minWidth: number
  detail: Float32Array | null
}

/** How far a colour may drift between runs and still count as "the same" palette colour */
const SAME_SLOT = 12
const IDENTICAL = 1
/** Pieces smaller than this are crumbs of a cut, not parts */
const CRUMB = 9

interface Region { color: number; ice: Ice['regions'][number] | null; /** What a frozen part left of it */ left: boolean; drawn: boolean }

/**
 * Lay the frozen parts and re-apply the user's changes on top of a fresh conversion. Edits remember *where* they were
 * made, not region ids, so they survive parameter changes; one that no longer fits is reported and skipped.
 */
export function applyEdits({ round, base, W, H, lab, group, singles, ice, palette, edits, view, minArea, minWidth, detail }: EditInput): EditedState {
  const N = W * H, issues: Issue[] = []
  const pal = palette.map((p) => ({ ...p, lab: hexToLab(p.hex), gone: false }))
  /** Colours made by hand that only a frozen part has yet. The change that made them, if it is still there, gives them their number. */
  const early = new Set<number>()
  const exact = (c: { hex: string; origin: PaletteEntry['origin'] }) => {
    const k = round?.of === 'regions' ? -1 : pal.findIndex((p) => p.hex === c.hex)
    if (k < 0) early.add(pal.length)
    return k >= 0 ? k : pal.push({ ...c, lab: hexToLab(c.hex), gone: false }) - 1
  }
  let map: Int32Array, regions: Region[]
  if (ice) {
    const over = freezeOver(base.map, base.count, ice, W, H)
    map = over.map
    regions = Array.from(over.of, (q, k) => {
      const f = q < base.count ? null : ice.regions[q - base.count]
      return { color: f ? exact(f) : base.color[q], ice: f, left: !!over.left[k], drawn: false }
    })
  } else {
    map = Int32Array.from(base.map)
    regions = Array.from(base.color, (color) => ({ color, ice: null, left: false, drawn: false }))
  }
  if (singles.size) for (let i = 0; i < N; i++) if (singles.has(group[i])) regions[map[i]].drawn = true

  // ---- Regions kept apart although their colours may be the same: by a drawn outline, a cut, or inside a frozen part
  let apart = new Map<number, Set<number>>()
  const separate = (p: number, q: number) => {
    if (p === q) return
    for (const [a, b] of [[p, q], [q, p]]) { const s = apart.get(a); if (s) s.add(b); else apart.set(a, new Set([b])) }
  }
  const pairs = (visit: (p: number, q: number, i: number, j: number) => void) => {
    for (let i = 0; i < N; i++) {
      if (i % W < W - 1 && map[i] !== map[i + 1]) visit(map[i], map[i + 1], i, i + 1)
      if (i < N - W && map[i] !== map[i + W]) visit(map[i], map[i + W], i, i + W)
    }
  }
  if (singles.size || ice || group.some((g) => g > 0)) pairs((p, q, i, j) => {
    const a = regions[p], b = regions[q]
    if (group[i] !== group[j] || (!round && a.ice && b.ice && a.ice.from === b.ice.from && a.color === b.color)) separate(p, q)
  })

  if (round?.of === 'colours' && round.join) {
    const now = new Int32Array(base.count), before = new Int32Array(regions.length)
    for (let i = 0; i < N; i++) { now[base.map[i]] = map[i]; before[map[i]] = base.map[i] }
    for (const [p, q] of round.apart) separate(now[p], now[q])
    pairs((p, q) => { if (round.hold[before[p]] || round.hold[before[q]]) separate(p, q) })
  }

  /** Join touching regions of the same colour. Frozen ones stay out of it until the end, so that edits can tell them apart. */
  const settle = (all: boolean) => {
    if (round?.of === 'colours' && !round.join) return
    const parent = Int32Array.from({ length: regions.length }, (_, i) => i)
    const root = (i: number) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
    let any = false
    pairs((p, q) => {
      if (regions[p].color !== regions[q].color || (!all && (regions[p].ice || regions[q].ice))) return
      const a = root(p), b = root(q)
      if (a === b || apart.get(a)?.has(b)) return
      for (const x of apart.get(a) ?? []) { apart.get(x)!.delete(a); separate(x, b) }
      apart.delete(a)
      parent[a] = b
      any = true
    })
    if (!any) return
    resolve(parent)
    const next: Region[] = [], id = new Int32Array(regions.length).fill(-1)
    regions.forEach((r, i) => {
      const k = parent[i]
      if (id[k] < 0) { id[k] = next.length; next.push({ ...r }) }
      else { const n = next[id[k]]; n.left &&= r.left; n.drawn ||= r.drawn; n.ice ??= r.ice }
    })
    const old = apart
    apart = new Map()
    for (const [p, s] of old) for (const q of s) separate(id[p], id[q])
    for (let i = 0; i < N; i++) map[i] = id[parent[map[i]]]
    regions = next
  }

  // ---- Colours
  const closest = (lab: Lab, allowed: (k: number) => boolean = () => true) => {
    let b = -1, bd = Infinity
    pal.forEach((p, k) => { const d = p.gone || !allowed(k) ? Infinity : deltaE(p.lab, lab); if (d < bd) { bd = d; b = k } })
    return b
  }
  const claim = (from: number, to: number) => { early.delete(from); for (const r of regions) if (r.color === from) r.color = to }
  const slot = (hex: string, tolerance: number, editId: string): number => {
    const lab = hexToLab(hex), k = closest(lab)
    if (k >= 0 && deltaE(pal[k].lab, lab) <= tolerance && !early.has(k)) return k
    if (k >= 0 && pal[k].hex === hex) { claim(k, pal.length); pal[k].gone = true }
    return pal.push({ hex, lab, origin: 'edited', editId, gone: false }) - 1
  }
  /** Whether a frozen region was taken after this change, and so already has it */
  const has = (r: Region, id: string) => r.ice!.from.done.includes(id)
  const baked = (id: string) => !!ice?.regions.some((r) => r.from.done.includes(id))
  const fail = (id: string, message: string, soft = false) => { if (!baked(id)) issues.push({ id, message, ...(soft && { soft }) }) }
  /** The palette colour a change is about. Colours only frozen parts use are not up for change. */
  const target = (id: string, hex: string): number => {
    const lab = hexToLab(hex), used = new Set<number>(), stuck = new Set<number>()
    for (const r of regions) (r.ice ? stuck : used).add(r.color)
    const near = (k: number) => k >= 0 && deltaE(pal[k].lab, lab) <= SAME_SLOT
    const k = closest(lab, (q) => used.has(q))
    if (near(k)) return k
    fail(id, near(closest(lab, (q) => stuck.has(q))) ? 'Only frozen parts use this colour. Unfreeze them to change it.' : 'This colour is no longer in the palette.')
    return -1
  }
  /** Before colour k changes: frozen regions go on with a copy of it */
  const keepFrozen = (k: number, id: string): number => {
    const mine = regions.filter((r) => r.ice && r.color === k)
    if (!mine.length) return -1
    const { hex, lab, origin } = pal[k], copy = pal.push({ hex, lab, origin, gone: false }) - 1
    for (const r of mine) r.color = copy
    if (!mine.every((r) => has(r, id))) issues.push({ id, message: 'Frozen parts kept this colour.', soft: true })
    return copy
  }

  // ---- Places
  const pixel = (p: Pt): number => {
    const [u, v] = toArt(view, p)
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return -1
    return Math.floor(v * H) * W + Math.floor(u * W)
  }
  /** Present-day regions that lie mostly inside the remembered one */
  const find = (s: Samples, id: string): { regions: number[]; main: number } | null => {
    const hits = new Map<number, number>()
    let seen = 0
    for (const p of s.pts) {
      const i = pixel(p)
      if (i < 0) continue
      seen++
      hits.set(map[i], (hits.get(map[i]) ?? 0) + 1)
    }
    if (seen < s.pts.length * 0.3) { fail(id, 'Outside the part of the image in use.', true); return null }
    const cell = (s.cell * W * H) / (view.crop.w * view.crop.h), area = new Map<number, number>([...hits.keys()].map((r) => [r, 0]))
    for (let i = 0; i < N; i++) { const a = area.get(map[i]); if (a !== undefined) area.set(map[i], a + 1) }
    const found: number[] = []
    let used = 0, main = -1, top = 0
    for (const [r, n] of hits) {
      if (n > top) { top = n; main = r }
      const covered = (n * cell) / area.get(r)!
      if (covered >= 0.5 || (covered >= 0.3 && n >= seen * 0.6)) { found.push(r); used += n }
    }
    if (used < seen * 0.4) { fail(id, 'The region is now part of something much larger.'); return null }
    return { regions: found, main }
  }
  /** Those of the regions that may change. Says so when some may not. */
  const loose = (list: number[], id: string, none: string, some: string): number[] => {
    const free = list.filter((r) => !regions[r].ice)
    if (list.some((r) => regions[r].ice && !has(regions[r], id))) issues.push(free.length ? { id, message: some, soft: true } : { id, message: none })
    return free
  }
  let waiting: { id: string; px: Set<number> }[] = []

  for (const e of edits) {
    if (e.kind === 'palette') {
      const k = target(e.id, e.from)
      if (k < 0) continue
      keepFrozen(k, e.id)
      const lab = hexToLab(e.to), j = pal.findIndex((p, q) => q !== k && !p.gone && deltaE(p.lab, lab) <= IDENTICAL)
      if (j >= 0 && early.has(j) && pal[j].hex === e.to) {
        claim(j, k)
        pal[j].gone = true
        pal[k] = { hex: e.to, lab, origin: 'edited', editId: e.id, gone: false }
      } else if (j >= 0) {
        // Same as an existing colour: the two become one, and touching regions join
        for (const r of regions) if (r.color === k) { r.color = j; r.left = false }
        Object.assign(pal[j], { origin: 'edited', editId: e.id, joined: true })
        pal[k].gone = true
      } else pal[k] = { hex: e.to, lab, origin: 'edited', editId: e.id, gone: false }
    } else if (e.kind === 'remove') {
      const k = target(e.id, e.color)
      if (k < 0) continue
      if (new Set(regions.map((r) => r.color)).size < 2) { issues.push({ id: e.id, message: 'The last colour cannot be removed.' }); continue }
      const copy = keepFrozen(k, e.id)
      pal[k].gone = true
      // Each region takes the remaining colour closest to what the image shows there
      const mean = new Float64Array(regions.length * 4)
      for (let i = 0; i < N; i++) if (regions[map[i]].color === k) { const m = map[i] * 4; mean[m]++; for (let c = 0; c < 3; c++) mean[m + 1 + c] += lab[i * 3 + c] }
      const others = new Set(regions.map((r) => r.color))
      regions.forEach((r, q) => {
        if (r.color !== k) return
        const n = mean[q * 4] || 1
        r.color = Math.max(0, closest([mean[q * 4 + 1] / n, mean[q * 4 + 2] / n, mean[q * 4 + 3] / n], (x) => x !== copy && (others.has(x) || copy < 0)))
      })
      if (regions.some((r) => pal[r.color].gone)) for (const r of regions) if (pal[r.color].gone) r.color = copy
    } else if (e.kind === 'region') {
      const f = find(e.at, e.id)
      if (!f) continue
      const free = loose(f.regions, e.id, 'This region is frozen. Unfreeze it to change its colour.', 'The frozen part kept its colour.')
      if (!free.length) continue
      const k = slot(e.color, e.snap ? SAME_SLOT : IDENTICAL, e.id)
      for (const r of free) { regions[r].color = k; regions[r].left = false }
    } else if (e.kind === 'merge') {
      const a = find(e.into, e.id), b = a && find(e.from, e.id)
      if (!a || !b) continue
      const into = new Set([...a.regions, a.main]), wanted = b.regions.filter((r) => !into.has(r))
      if (!wanted.length) continue // already one region
      const from = loose(wanted, e.id, 'The second region is frozen, so the two were not merged.', 'The frozen part was not merged.')
      if (!from.length) continue
      const ids = new Set(from)
      let touch = false
      pairs((p, q) => { touch ||= (into.has(p) && ids.has(q)) || (into.has(q) && ids.has(p)) })
      if (!touch) { fail(e.id, 'The two regions do not touch.'); continue }
      for (const r of from) {
        Object.assign(regions[r], { color: regions[a.main].color, left: false })
        // Asked for: this wins over any earlier cut or outline between them
        for (const q of into) { apart.get(r)?.delete(q); apart.get(q)?.delete(r) }
      }
    } else {
      settle(false) // what looks like one region is cut as one
      const cut = rasterLine(e.line.map((p) => toArt(view, p)).map(([u, v]): Pt => [u * W, v * H]), W, H)
      const votes = new Map<number, number>()
      for (const i of cut) votes.set(map[i], (votes.get(map[i]) ?? 0) + 1)
      // What this cut separated stays separate when one side, or each of them, has been frozen since. The border then
      // runs along the cut; one that the cut merely crosses is a different matter.
      if (ice) {
        const along = new Map<string, number>()
        for (const i of cut) for (const q of new Set([i - 1, i + 1, i - W, i + W].filter((j) => j >= 0 && j < N).map((j) => map[j])))
          if (q !== map[i] && (regions[map[i]].ice || regions[q].ice)) { const k = `${Math.min(q, map[i])} ${Math.max(q, map[i])}`; along.set(k, (along.get(k) ?? 0) + 1) }
        for (const [k, n] of along) { const [p, q] = k.split(' ').map(Number); if (n > 0.4 * (votes.get(p) ?? 0) + 0.4 * (votes.get(q) ?? 0)) separate(p, q) }
      }
      const f = find(e.at, e.id)
      if (!f) continue
      const free = loose(f.regions, e.id, 'This region is frozen. Unfreeze it to cut it.', 'The frozen part was not cut.').filter((r) => votes.has(r)).sort((p, q) => votes.get(q)! - votes.get(p)!)
      if (!free.length) { if (!issues.some((i) => i.id === e.id)) fail(e.id, 'The cut no longer crosses this region.'); continue }
      const line = new Set(cut)
      for (const w of waiting) for (const i of w.px) line.add(i)
      let done = false
      for (const r of free) {
        const parts = splitRegion(map, W, H, r, line)
        if (!parts) continue
        done = true
        waiting = waiting.filter((w) => ![...w.px].some((i) => map[i] === r))
        regions[r].left = false
        const ids = parts.map((px, k) => {
          if (!k) return r
          const id = regions.push({ ...regions[r] }) - 1
          for (const i of px) map[i] = id
          // Whatever the whole was kept apart from, the part is too
          for (const q of [...(apart.get(r) ?? [])]) separate(id, q)
          return id
        })
        ids.forEach((p, k) => ids.slice(k + 1).forEach((q) => separate(p, q)))
        break
      }
      if (!done) waiting.push({ id: e.id, px: cut })
    }
  }
  for (const w of waiting) fail(w.id, 'The two sides are still joined somewhere else. Cut there too.', true)

  settle(true)
  if (ice && absorbLeftovers()) settle(true)

  /** A frozen part can leave slivers of the regions around it. Those too small to colour go to their neighbours. */
  function absorbLeftovers(): boolean {
    if (!regions.some((r) => r.left)) return false
    const area = new Float64Array(regions.length), radius = new Float32Array(regions.length), fine = new Float64Array(regions.length), dist = edgeDistance(map, W, H)
    for (let i = 0; i < N; i++) { const r = map[i]; area[r]++; fine[r] += detail ? detail[i] : 1; if (dist[i] > radius[r]) radius[r] = dist[i] }
    const small = regions.map((r, q) => { const d = fine[q] / area[q]; return r.left && (area[q] < minArea / (d * d) || 2 * radius[q] < minWidth / d) })
    if (!small.includes(true) || !small.includes(false)) return false
    const to = Int32Array.from(map, (q) => (small[q] ? -1 : q)), queue: number[] = []
    // Neighbours that are not frozen first; only what they cannot reach goes to a frozen one
    for (const frozen of [false, true]) {
      queue.length = 0
      for (let i = 0; i < N; i++) if (to[i] >= 0 && (frozen || ice!.at[i] < 0)) queue.push(i)
      for (let h = 0; h < queue.length; h++) {
        const i = queue[h], x = i % W
        for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && to[j] < 0) { to[j] = to[i]; queue.push(j) }
      }
    }
    map.set(to)
    return true
  }

  // Number regions in order of appearance, and drop unused colours so the numbers run 1..n without gaps
  const id = new Int32Array(regions.length).fill(-1), kept: Region[] = []
  for (let i = 0; i < N; i++) { const r = map[i]; if (id[r] < 0) { id[r] = kept.length; kept.push(regions[r]) } map[i] = id[r] }
  const frozen = new Uint8Array(kept.length), by = kept.map(() => new Set<string>())
  if (ice) {
    const cold = new Uint8Array(kept.length), warm = new Uint8Array(kept.length)
    let last = -1, at = -1
    for (let i = 0; i < N; i++) {
      const q = ice.at[i], r = map[i]
      if (q < 0) { warm[r] = 1; continue }
      cold[r] = 1
      if (q !== last || r !== at) { by[r].add(ice.regions[q].from.id); last = q; at = r }
    }
    frozen.set(cold.map((c, r) => (c ? (warm[r] ? 1 : 2) : 0)))
  }
  const usedBy = new Set(kept.map((r) => r.color)), index = new Map<number, number>(), outPal: Swatch[] = []
  pal.forEach(({ lab: _, gone: __, ...p }, k) => { if (usedBy.has(k)) { index.set(k, outPal.length); outPal.push(p) } })
  const pairsApart = [...apart].flatMap(([p, s]) => [...s].filter((q) => p < q && id[p] >= 0 && id[q] >= 0).map((q): [number, number] => [id[p], id[q]]))
  return {
    apart: pairsApart, map, count: kept.length, color: Int32Array.from(kept, (r) => index.get(r.color)!),
    drawn: Uint8Array.from(kept, (r) => +r.drawn), frozen, frozenBy: by.map((s) => [...s]), palette: outPal, issues,
  }
}

/** Pixels under a stroke, extended a little at both ends so a cut that stops just short still works. */
export function rasterLine(pts: Pt[], W: number, H: number): Set<number> {
  const out = new Set<number>()
  if (pts.length < 2) return out
  const p = pts.map((q): Pt => [...q])
  const extend = (a: Pt, b: Pt) => {
    const L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1
    a[0] += ((a[0] - b[0]) / L) * 5; a[1] += ((a[1] - b[1]) / L) * 5
  }
  extend(p[0], pts[Math.min(3, pts.length - 1)])
  extend(p[p.length - 1], pts[Math.max(0, pts.length - 4)])
  for (let k = 1; k < p.length; k++) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(p[k][0] - p[k - 1][0]), Math.abs(p[k][1] - p[k - 1][1]))))
    for (let t = 0; t <= n; t++) {
      const x = Math.floor(p[k - 1][0] + ((p[k][0] - p[k - 1][0]) * t) / n), y = Math.floor(p[k - 1][1] + ((p[k][1] - p[k - 1][1]) * t) / n)
      if (x >= 0 && y >= 0 && x < W && y < H) out.add(y * W + x)
    }
  }
  return out
}

/** Pixel lists of the pieces, largest first, or null if the cut leaves the region whole. */
export function splitRegion(map: Int32Array, W: number, H: number, r: number, cut: Set<number>): number[][] | null {
  const N = W * H, part = new Map<number, number>(), parts: number[][] = []
  const around = (i: number) => [i % W ? i - 1 : -1, i % W < W - 1 ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < N && map[j] === r)
  for (let s = 0; s < N; s++) {
    if (map[s] !== r || cut.has(s) || part.has(s)) continue
    const px = [s]
    part.set(s, parts.length)
    for (let h = 0; h < px.length; h++) for (const j of around(px[h])) if (!cut.has(j) && !part.has(j)) { part.set(j, parts.length); px.push(j) }
    parts.push(px)
  }
  const good = parts.map((p, k) => ({ p, k })).filter((q) => q.p.length >= CRUMB).sort((a, b) => b.p.length - a.p.length)
  if (good.length < 2) return null
  // The cut itself and any crumbs go to whichever piece they touch
  const out = good.map((q) => q.p)
  const owner = new Map<number, number>()
  out.forEach((p, k) => p.forEach((i) => owner.set(i, k)))
  for (const px of out.map((p) => p.slice())) for (let h = 0; h < px.length; h++) {
    const k = owner.get(px[h])!
    for (const j of around(px[h])) if (!owner.has(j)) { owner.set(j, k); out[k].push(j); px.push(j) }
  }
  return out
}
