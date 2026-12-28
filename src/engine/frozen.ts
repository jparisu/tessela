import { basisView } from './geometry'
import { components } from './regions'
import type { Frozen, Params, PaletteEntry } from './types'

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
 * follows the selection instead of the picture. Of the others, the part inside is kept.
 */
export function takeFrozen(r: Finished, W: number, H: number, p: Params, inside: (i: number) => boolean, id: string, done: string[]): Frozen | null {
  const area = new Float64Array(r.count), within = new Float64Array(r.count), number = new Int32Array(r.count).fill(-1)
  for (let i = 0; i < r.map.length; i++) { area[r.map[i]]++; if (inside(i)) within[r.map[i]]++ }
  const colors: Frozen['colors'] = [], v = new Int32Array(W * H)
  for (let i = 0; i < v.length; i++) {
    const q = r.map[i]
    if (within[q] < 0.5 * area[q] && !inside(i)) { v[i] = -1; continue }
    if (number[q] < 0) { number[q] = colors.length; const c = r.palette[r.color[q]]; colors.push({ hex: c.hex, origin: c.origin }) }
    v[i] = number[q]
  }
  return colors.length ? { id, w: W, h: H, crop: { ...basisView(p).crop }, runs: packRuns(v), colors, done } : null
}

/** All frozen parts together, at the size of the current conversion. */
export interface Ice {
  /** Index into `regions`, or -1 where nothing is frozen */
  at: Int32Array
  regions: { hex: string; origin: PaletteEntry['origin']; from: Frozen }[]
}
const unpacked = new Map<string, Int32Array>()
export function layIce(all: Frozen[], p: Params, W: number, H: number): Ice | null {
  for (const id of unpacked.keys()) if (!all.some((f) => f.id === id)) unpacked.delete(id)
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
