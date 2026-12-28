import type { Params, Pt } from './types'

type View = Pick<Params, 'rotate' | 'flipH' | 'flipV' | 'crop'>

/** Original image (0..1) → visible artwork (0..1), after crop, flip and rotate. */
export function toArt(v: View, [x, y]: Pt): Pt {
  let u = (x - v.crop.x) / v.crop.w
  let w = (y - v.crop.y) / v.crop.h
  if (v.flipH) u = 1 - u
  if (v.flipV) w = 1 - w
  if (v.rotate === 90) return [1 - w, u]
  if (v.rotate === 180) return [1 - u, 1 - w]
  if (v.rotate === 270) return [w, 1 - u]
  return [u, w]
}

/** Inverse of {@link toArt}. */
export function toOriginal(v: View, [a, b]: Pt): Pt {
  let u = a
  let w = b
  if (v.rotate === 90) [u, w] = [b, 1 - a]
  else if (v.rotate === 180) [u, w] = [1 - a, 1 - b]
  else if (v.rotate === 270) [u, w] = [1 - b, a]
  if (v.flipH) u = 1 - u
  if (v.flipV) w = 1 - w
  return [v.crop.x + u * v.crop.w, v.crop.y + w * v.crop.h]
}

/** Pixel size of the visible artwork at the original's own resolution. */
export function artPixels(v: View, ow: number, oh: number): { w: number; h: number } {
  const w = Math.max(1, Math.round(ow * v.crop.w)), h = Math.max(1, Math.round(oh * v.crop.h))
  return v.rotate % 180 ? { w: h, h: w } : { w, h }
}

/** Size of the working image for an original of ow × oh pixels. */
export function workingSize(p: Params, ow: number, oh: number): [number, number] {
  let w = ow * p.crop.w
  let h = oh * p.crop.h
  if (p.rotate % 180) [w, h] = [h, w]
  // Never enlarge beyond 2x: it adds time, not detail.
  const s = Math.min(p.resolution / Math.max(w, h), 2)
  return [Math.max(16, Math.round(w * s)), Math.max(16, Math.round(h * s))]
}
