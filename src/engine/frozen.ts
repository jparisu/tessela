import { basisView } from './geometry'
import { components } from './regions'
import type { Frozen, Keeps, Params, PaletteEntry, Pt } from './types'

/** Runs of equal values, each as value and length, seven bits per byte with the high bit meaning "more follows". */
export function packRuns(v: Int32Array): string {
  const bytes: number[] = []
  const put = (n: number) => { while (n > 127) { bytes.push((n & 127) | 128); n >>>= 7 } bytes.push(n) }
  for (let i = 0; i < v.length;) { let j = i + 1; while (j < v.length && v[j] === v[i]) j++; put(v[i] + 1); put(j - i); i = j }
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.slice(i, i + 8192))
  return btoa(s)
}
export function unpackRuns(s: string, length: number): Int32Array {
  const b = atob(s), out = new Int32Array(length).fill(-1)
  let k = 0, i = 0
  const get = () => { let n = 0, shift = 0, c = 128; while (c & 128) { if (k >= b.length || shift > 28) throw new Error('The frozen part of this project is damaged.'); c = b.charCodeAt(k++); n |= (c & 127) << shift; shift += 7 } return n }
  while (k < b.length) { const v = get() - 1, n = get(); out.fill(v, i, i + n); i += n }
  if (i !== length) throw new Error('The frozen part of this project is damaged.')
  return out
}

interface Finished { map: Int32Array; count: number; color: Int32Array; palette: { hex: string; origin: PaletteEntry['origin'] }[] }
/**
 * Keep part of a finished conversion. A region that lies mostly inside is kept whole, so no border is left that
 * follows the selection instead of the picture. Of the others, the part inside is kept, or nothing when only `whole`
 * regions are wanted.
 */
export function takeFrozen(r: Finished, W: number, H: number, p: Params, inside: (i: number) => boolean, id: string, done: string[], keeps: Keeps = 'both', whole = false): Frozen | null {
  const area = new Float64Array(r.count), within = new Float64Array(r.count), number = new Int32Array(r.count).fill(-1)
  for (let i = 0; i < r.map.length; i++) { area[r.map[i]]++; if (inside(i)) within[r.map[i]]++ }
  const colors: Frozen['colors'] = [], v = new Int32Array(W * H)
  for (let i = 0; i < v.length; i++) {
    const q = r.map[i]
    if (within[q] < 0.5 * area[q] && (whole || !inside(i))) { v[i] = -1; continue }
    if (number[q] < 0) { number[q] = colors.length; const c = r.palette[r.color[q]]; colors.push({ hex: c.hex, origin: c.origin }) }
    v[i] = number[q]
  }
  return colors.length ? { id, w: W, h: H, crop: { ...basisView(p).crop }, runs: packRuns(v), colors, done, ...(keeps !== 'both' && { keeps }) } : null
}

/** Some regions of a frozen part, as a part of their own. Null when none are left. */
function subset(f: Frozen, v: Int32Array, want: (q: number) => boolean, id: string, keeps: Keeps): Frozen | null {
  const number = new Map<number, number>()
  const out = v.map((q) => { if (q < 0 || !want(q)) return -1; let k = number.get(q); if (k === undefined) number.set(q, (k = number.size)); return k })
  const { keeps: _, ...rest } = f
  return number.size ? { ...rest, id, runs: packRuns(out), colors: [...number.keys()].map((q) => f.colors[q]), ...(keeps !== 'both' && { keeps }) } : null
}
/**
 * Lift the protection of `what` from the regions at some places, given in original-image coordinates, and leave the
 * rest of the frozen part as it is. Gives back what stays frozen.
 */
export function release(f: Frozen, at: Pt[], what: 'regions' | 'colours', newId: () => string): Frozen[] {
  const keeps = f.keeps ?? 'both'
  if (keeps !== 'both' && keeps !== what) return [f]
  const v = unpackRuns(f.runs, f.w * f.h), hit = new Set<number>()
  for (const [x, y] of at) {
    const u = Math.floor(((x - f.crop.x) / f.crop.w) * f.w), w = Math.floor(((y - f.crop.y) / f.crop.h) * f.h)
    if (u >= 0 && w >= 0 && u < f.w && w < f.h && v[w * f.w + u] >= 0) hit.add(v[w * f.w + u])
  }
  if (!hit.size) return [f]
  const rest = subset(f, v, (q) => !hit.has(q), newId(), keeps)
  const half = keeps === 'both' ? subset(f, v, (q) => hit.has(q), newId(), what === 'regions' ? 'colours' : 'regions') : null
  return [rest, half].filter((x) => x !== null)
}

/** All frozen parts together, at the size of the current conversion. */
export interface Ice {
  /** Index into `regions`, or -1 where nothing is frozen */
  at: Int32Array
  regions: { hex: string; origin: PaletteEntry['origin']; from: Frozen }[]
}
const unpacked = new Map<string, Int32Array>()
export function forgetOthers(all: Frozen[]) { for (const id of unpacked.keys()) if (!all.some((f) => f.id === id)) unpacked.delete(id) }
export function layIce(all: Frozen[], p: Params, W: number, H: number): Ice | null {
  if (!all.length) return null
  const at = new Int32Array(W * H).fill(-1), regions: Ice['regions'] = [], b = p.basis.crop
  for (const f of all) {
    let v = unpacked.get(f.id)
    if (!v) unpacked.set(f.id, (v = unpackRuns(f.runs, f.w * f.h)))
    const first = regions.length
    for (const c of f.colors) regions.push({ ...c, from: f })
    const col = Int32Array.from({ length: W }, (_, x) => Math.floor(((b.x + ((x + 0.5) / W) * b.w - f.crop.x) / f.crop.w) * f.w))
    for (let y = 0; y < H; y++) {
      const row = Math.floor(((b.y + ((y + 0.5) / H) * b.h - f.crop.y) / f.crop.h) * f.h)
      if (row < 0 || row >= f.h) continue
      for (let x = 0; x < W; x++) { const q = col[x] < 0 || col[x] >= f.w ? -1 : v[row * f.w + col[x]]; if (q >= 0) at[y * W + x] = first + q }
    }
  }
  return { at, regions }
}

/** Lay frozen parts over a conversion. What is left of the regions below may fall into several pieces. */
export function freezeOver(map: Int32Array, count: number, ice: Ice, W: number, H: number) {
  const label = Int32Array.from(map, (q, i) => (ice.at[i] >= 0 ? count + ice.at[i] : q))
  const cut = new Uint8Array(count)
  for (let i = 0; i < map.length; i++) if (ice.at[i] >= 0) cut[map[i]] = 1
  const c = components(label, W, H), of = new Int32Array(c.count), area = new Float64Array(c.count)
  for (let i = 0; i < map.length; i++) { of[c.map[i]] = label[i]; area[c.map[i]]++ }
  // Reduced to a smaller size, a frozen region can shed crumbs
  const top = new Map<number, number>()
  of.forEach((q, k) => top.set(q, Math.max(top.get(q) ?? 0, area[k])))
  return { map: c.map, count: c.count, of, left: Uint8Array.from(of, (q, k) => (q < count ? cut[q] : area[k] < 0.02 * top.get(q)! ? 1 : 0)) }
}

/**
 * Frozen colours for regions that may have changed since: each region takes the colour that covers most of it, if at
 * least half of it is frozen. The answer follows the borders of the regions exactly.
 */
export function colourIce(ice: Ice, map: Int32Array, count: number): Ice | null {
  const votes = Array.from({ length: count }, () => new Map<string, { n: number; q: number }>()), area = new Float64Array(count)
  for (let i = 0; i < map.length; i++) {
    const r = map[i], q = ice.at[i]
    area[r]++
    if (q < 0) continue
    const hex = ice.regions[q].hex, v = votes[r].get(hex)
    if (v) v.n++
    else votes[r].set(hex, { n: 1, q })
  }
  const regions: Ice['regions'] = [], of = votes.map((m, r) => {
    const all = [...m.values()]
    if (all.reduce((s, v) => s + v.n, 0) < 0.5 * area[r]) return -1
    return regions.push(ice.regions[all.reduce((a, b) => (b.n > a.n ? b : a)).q]) - 1
  })
  return regions.length ? { at: map.map((r) => of[r]), regions } : null
}
