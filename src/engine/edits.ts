import { deltaE, hexToLab, type Lab } from './color'
import { toArt } from './geometry'
import { resolve, type Colored } from './regions'
import type { Edit, Params, PaletteEntry, Pt, Samples } from './types'

export interface EditedState {
  map: Int32Array
  count: number
  color: Int32Array
  drawn: Uint8Array
  palette: { hex: string; origin: PaletteEntry['origin']; editId?: string; joined?: boolean }[]
  issues: { id: string; message: string }[]
}

/** How far a colour may drift between runs and still count as "the same" palette colour */
const SAME_SLOT = 12
const IDENTICAL = 1

/**
 * Re-apply the user's changes on top of a fresh conversion. Edits remember *where* they were made, not region ids,
 * so they survive parameter changes; one that no longer fits is reported and skipped.
 */
export function applyEdits(
  base: Colored, W: number, H: number, group: Int32Array, singles: Set<number>,
  palette: EditedState['palette'], edits: Edit[], view: Params, lab: Float32Array,
): EditedState {
  const map = Int32Array.from(base.map), N = W * H
  const color = Array.from(base.color), gid: number[] = new Array(base.count).fill(0), area: number[] = new Array(base.count).fill(0)
  const free: boolean[] = new Array(base.count).fill(false)
  for (let i = 0; i < N; i++) { gid[map[i]] = group[i]; area[map[i]]++ }
  const drawnBase = gid.map((g) => singles.has(g))
  let nextGroup = -1
  const pal = palette.map((p) => ({ ...p, lab: hexToLab(p.hex), gone: false }))
  const issues: EditedState['issues'] = []

  const slot = (hex: string, tolerance: number, editId: string): number => {
    const lab = hexToLab(hex)
    const k = closest(lab)
    if (k >= 0 && deltaE(pal[k].lab, lab) <= tolerance) return k
    pal.push({ hex, lab, origin: 'edited', editId, gone: false })
    return pal.length - 1
  }
  const closest = (lab: Lab) => {
    let b = -1, bd = Infinity
    pal.forEach((p, k) => { const d = p.gone ? Infinity : deltaE(p.lab, lab); if (d < bd) { bd = d; b = k } })
    return b
  }
  const pixel = (p: Pt): number => {
    const [u, v] = toArt(view, p)
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return -1
    return Math.floor(v * H) * W + Math.floor(u * W)
  }
  /** Present-day regions that lie mostly inside the remembered one */
  const find = (s: Samples): { regions: number[]; main: number } | string => {
    const hits = new Map<number, number>()
    let seen = 0
    for (const p of s.pts) {
      const i = pixel(p)
      if (i < 0) continue
      seen++
      hits.set(map[i], (hits.get(map[i]) ?? 0) + 1)
    }
    if (seen < s.pts.length * 0.3) return 'This part of the image is no longer in the picture.'
    const cell = (s.cell * W * H) / (view.crop.w * view.crop.h)
    const regions: number[] = []
    let used = 0, main = -1, top = 0
    for (const [r, n] of hits) {
      if (n > top) { top = n; main = r }
      const covered = (n * cell) / area[r]
      if (covered >= 0.5 || (covered >= 0.3 && n >= seen * 0.6)) { regions.push(r); used += n }
    }
    if (used < seen * 0.4) return 'The region is now part of something much larger.'
    return { regions, main }
  }

  for (const e of edits) {
    if (e.kind === 'palette') {
      const from = hexToLab(e.from), k = closest(from)
      if (k < 0 || deltaE(pal[k].lab, from) > SAME_SLOT) { issues.push({ id: e.id, message: 'The original colour is no longer in the palette.' }); continue }
      const lab = hexToLab(e.to)
      const j = pal.findIndex((p, q) => q !== k && !p.gone && deltaE(p.lab, lab) <= IDENTICAL)
      if (j >= 0) {
        // Same as an existing colour: the two become one, and touching regions join
        for (let r = 0; r < color.length; r++) if (color[r] === k) { color[r] = j; free[r] = true }
        pal[j].origin = 'edited'
        pal[j].editId = e.id
        pal[j].joined = true
        pal[k].gone = true
      } else pal[k] = { hex: e.to, lab, origin: 'edited', editId: e.id, gone: false }
    } else if (e.kind === 'remove') {
      const from = hexToLab(e.color), k = closest(from)
      if (k < 0 || deltaE(pal[k].lab, from) > SAME_SLOT) { issues.push({ id: e.id, message: 'This colour is no longer in the palette.' }); continue }
      if (pal.filter((p, q) => !p.gone && color.includes(q)).length < 2) { issues.push({ id: e.id, message: 'The last colour cannot be removed.' }); continue }
      pal[k].gone = true
      // Each region takes the remaining colour closest to what the image shows there
      const mean = new Float64Array(color.length * 4)
      for (let i = 0; i < N; i++) if (color[map[i]] === k) { const m = map[i] * 4; mean[m]++; for (let c = 0; c < 3; c++) mean[m + 1 + c] += lab[i * 3 + c] }
      for (let r = 0; r < color.length; r++) if (color[r] === k) {
        const n = mean[r * 4] || 1
        color[r] = closest([mean[r * 4 + 1] / n, mean[r * 4 + 2] / n, mean[r * 4 + 3] / n])
        free[r] = true
      }
    } else if (e.kind === 'region') {
      const f = find(e.at)
      if (typeof f === 'string') { issues.push({ id: e.id, message: f }); continue }
      const k = slot(e.color, e.snap ? SAME_SLOT : IDENTICAL, e.id)
      for (const r of f.regions) { color[r] = k; free[r] = true }
    } else if (e.kind === 'merge') {
      const a = find(e.into), b = find(e.from)
      if (typeof a === 'string' || typeof b === 'string') { issues.push({ id: e.id, message: typeof a === 'string' ? a : (b as string) }); continue }
      const from = b.regions.filter((r) => r !== a.main)
      if (!from.length) continue // already one region
      const ids = new Set(from)
      let touch = false
      for (let i = 0; i < N && !touch; i++) if (map[i] === a.main) {
        const x = i % W
        touch = (x > 0 && ids.has(map[i - 1])) || (x < W - 1 && ids.has(map[i + 1])) || (i >= W && ids.has(map[i - W])) || (i < N - W && ids.has(map[i + W]))
      }
      if (!touch) { issues.push({ id: e.id, message: 'The two regions do not touch.' }); continue }
      for (const r of from) { color[r] = color[a.main]; free[r] = true }
    } else {
      const line = e.line.map((p) => toArt(view, p)).map(([u, v]): Pt => [u * W, v * H])
      const cut = rasterLine(line, W, H)
      const votes = new Map<number, number>()
      for (const i of cut) votes.set(map[i], (votes.get(map[i]) ?? 0) + 1)
      const f = find(e.at)
      const inside = typeof f === 'string' ? [] : f.regions
      let r = -1, best = 0
      for (const [q, n] of votes) if (inside.includes(q) && n > best) { best = n; r = q }
      if (r < 0) { issues.push({ id: e.id, message: typeof f === 'string' ? f : 'The cut no longer crosses this region.' }); continue }
      const parts = splitRegion(map, W, H, r, cut)
      if (!parts) { issues.push({ id: e.id, message: 'The cut does not divide the region in two. Draw it from edge to edge.' }); continue }
      parts.forEach((px, k) => {
        if (!k) return
        const id = color.length
        color.push(color[r]); gid.push(nextGroup--); free.push(false); area.push(px.length); drawnBase.push(drawnBase[r])
        area[r] -= px.length
        for (const i of px) map[i] = id
      })
    }
  }

  // Join touching regions that now share a colour, unless a drawn outline or a cut keeps them apart
  const parent = Int32Array.from({ length: color.length }, (_, i) => i)
  const root = (i: number) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
  const join = (p: number, q: number) => {
    if (p === q || color[p] !== color[q]) return
    if (gid[p] === gid[q] || free[p] || free[q]) parent[root(p)] = root(q)
  }
  for (let i = 0; i < N; i++) {
    if (i % W < W - 1) join(map[i], map[i + 1])
    if (i < N - W) join(map[i], map[i + W])
  }
  resolve(parent)
  const id = new Int32Array(parent.length).fill(-1), from: number[] = []
  const drawn: number[] = []
  for (let i = 0; i < N; i++) {
    const r = parent[map[i]]
    if (id[r] < 0) { id[r] = from.length; from.push(r); drawn.push(0) }
    if (drawnBase[map[i]]) drawn[id[r]] = 1
    map[i] = id[r]
  }
  // Drop unused colours so the numbers run 1..n without gaps
  const usedBy = new Set(from.map((r) => color[r]))
  const index = new Map<number, number>()
  const outPal: EditedState['palette'] = []
  pal.forEach(({ lab: _, gone: __, ...p }, k) => { if (usedBy.has(k)) { index.set(k, outPal.length); outPal.push(p) } })
  return {
    map, count: from.length, color: Int32Array.from(from, (r) => index.get(color[r])!),
    drawn: Uint8Array.from(drawn), palette: outPal, issues,
  }
}

/** Pixels under a stroke, extended a little at both ends so a cut that stops just short still works. */
function rasterLine(pts: Pt[], W: number, H: number): Set<number> {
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
function splitRegion(map: Int32Array, W: number, H: number, r: number, cut: Set<number>): number[][] | null {
  const N = W * H, part = new Map<number, number>(), parts: number[][] = []
  const around = (i: number) => [i % W ? i - 1 : -1, i % W < W - 1 ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < N && map[j] === r)
  for (let s = 0; s < N; s++) {
    if (map[s] !== r || cut.has(s) || part.has(s)) continue
    const px = [s]
    part.set(s, parts.length)
    for (let h = 0; h < px.length; h++) for (const j of around(px[h])) if (!cut.has(j) && !part.has(j)) { part.set(j, parts.length); px.push(j) }
    parts.push(px)
  }
  const good = parts.map((p, k) => ({ p, k })).filter((q) => q.p.length >= 16).sort((a, b) => b.p.length - a.p.length)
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
