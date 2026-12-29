import type { Params, Pt, Rect } from './types'

/** Crop, flips and rotation */
export type View = Pick<Params, 'rotate' | 'flipH' | 'flipV' | 'crop' | 'angle' | 'aspect'>

/**
 * The crop as it is really shown. Levelling the picture turns the frame around its own centre, and shrinks it just
 * enough that no corner shows anything beyond the image.
 */
export function cropOf({ crop: c, angle, aspect }: Pick<View, 'crop' | 'angle' | 'aspect'>): Rect {
  if (!angle) return c
  const t = (Math.abs(angle) * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t)
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2, X = (c.w * aspect) / 2, Y = c.h / 2
  const s = Math.min(1, (Math.min(cx, 1 - cx) * aspect) / (X * cos + Y * sin), Math.min(cy, 1 - cy) / (X * sin + Y * cos))
  return { x: cx - (c.w * s) / 2, y: cy - (c.h * s) / 2, w: c.w * s, h: c.h * s }
}
/** Turn a point around the centre of the frame */
function turn(c: Rect, degrees: number, aspect: number, [x, y]: Pt): Pt {
  const t = (degrees * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t)
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2, dx = (x - cx) * aspect, dy = y - cy
  return [cx + (dx * cos - dy * sin) / aspect, cy + dx * sin + dy * cos]
}
/** The upright part of the original that holds everything on show */
export function boundsOf(v: Pick<View, 'crop' | 'angle' | 'aspect'>): Rect {
  const c = cropOf(v)
  if (!v.angle) return c
  const pts = [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]].map((q) => turn(c, -v.angle, v.aspect, q as Pt))
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), x = Math.max(0, Math.min(...xs)), y = Math.max(0, Math.min(...ys))
  return { x, y, w: Math.min(1, Math.max(...xs)) - x, h: Math.min(1, Math.max(...ys)) - y }
}

/** Original image (0..1) → visible artwork (0..1), after crop, flip and rotate. */
export function toArt(v: View, p: Pt): Pt {
  const c = cropOf(v), [x, y] = v.angle ? turn(c, v.angle, v.aspect, p) : p
  let u = (x - c.x) / c.w
  let w = (y - c.y) / c.h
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
  const c = cropOf(v), p: Pt = [c.x + u * c.w, c.y + w * c.h]
  return v.angle ? turn(c, -v.angle, v.aspect, p) : p
}

/** Width and height factors of a stretch. The area stays the same, so that regions keep their size in mm². */
export const stretchOf = ({ stretch }: Pick<Params, 'stretch'>): [number, number] => (stretch === 100 ? [1, 1] : [Math.sqrt(stretch / 100), Math.sqrt(100 / stretch)])

/** Pixel size of the finished artwork: the original's own pixels, unless it is resized. */
export function artPixels(v: View & Pick<Params, 'resize' | 'stretch'>, ow: number, oh: number): { w: number; h: number } {
  const c = cropOf(v), k = v.resize / 100, w = ow * c.w * k, h = oh * c.h * k
  // Here a stretch widens the picture and leaves its height, as in any image editor
  const [a, b] = v.rotate % 180 ? [h, w] : [w, h]
  return { w: Math.max(1, Math.round((a * v.stretch) / 100)), h: Math.max(1, Math.round(b)) }
}

/** The frame the conversion works in: upright, and usually the whole image. */
export const basisView = (p: Pick<Params, 'basis'>): View => ({ rotate: 0, flipH: false, flipV: false, crop: p.basis.crop, angle: 0, aspect: 1 })
export const contains = (a: Rect, b: Rect) => b.x >= a.x - 1e-6 && b.y >= a.y - 1e-6 && b.x + b.w <= a.x + a.w + 1e-6 && b.y + b.h <= a.y + a.h + 1e-6

/** Size of the working image for an original of ow × oh pixels. */
export function workingSize(p: View & Pick<Params, 'resolution' | 'stretch'>, ow: number, oh: number): [number, number] {
  const c = cropOf(p), [sx, sy] = stretchOf(p)
  let w = ow * c.w
  let h = oh * c.h
  if (p.rotate % 180) [w, h] = [h, w]
  w *= sx; h *= sy
  // Never enlarge beyond 2x: it adds time, not detail.
  const s = Math.min(p.resolution / Math.max(w, h), 2)
  return [Math.max(16, Math.round(w * s)), Math.max(16, Math.round(h * s))]
}
