import type { RGBA } from './prepare'
import type { Params } from './types'

const grey = (c: ArrayLike<number>) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

/** The darkest and lightest brightness that matter: half a percent at each end is taken as specks */
const ends = new WeakMap<RGBA, [number, number]>()
function range(src: RGBA): [number, number] {
  const known = ends.get(src)
  if (known) return known
  const h = new Float64Array(256), n = src.data.length / 4, every = Math.max(1, Math.floor(n / 200000))
  let all = 0
  for (let i = 0; i < n; i += every) { const a = src.data[i * 4 + 3] / 255; h[Math.round(grey(src.data.subarray(i * 4, i * 4 + 3)) * a + 255 * (1 - a))]++; all++ }
  let lo = 0, hi = 255
  for (let s = h[0]; s < all * 0.005 && lo < 255; s += h[++lo]);
  for (let s = h[255]; s < all * 0.005 && hi > 0; s += h[--hi]);
  const r: [number, number] = hi - lo < 24 ? [0, 255] : [lo, hi] // a flat picture would only gain noise
  ends.set(src, r)
  return r
}

/** Changes the light and colour of one pixel in place. Red, green and blue from 0 to 255; the caller clamps. */
export function adjuster(p: Params, src: RGBA): (c: number[]) => void {
  const b = p.brightness * 1.27
  const k = p.contrast >= 0 ? 1 + p.contrast / 50 : 1 + p.contrast / 125
  const s = p.saturation >= 0 ? 1 + p.saturation / 50 : 1 + p.saturation / 100
  const [lo, hi] = p.autoLevels ? range(src) : [0, 255], gain = 255 / (hi - lo)
  const gamma = 2 ** (-p.midtones / 100), warm = p.warmth * 0.3, magenta = p.greenMagenta * 0.25
  const more = p.autoLevels || p.shadows || p.highlights || p.midtones || p.vibrance || p.warmth || p.greenMagenta || p.hue
  // Turning the hue: around the grey axis, keeping the brightness (the classic luminance-preserving matrix)
  const t = (p.hue * Math.PI) / 180, C = Math.cos(t), S = Math.sin(t)
  const H = [
    0.299 + 0.701 * C + 0.168 * S, 0.587 - 0.587 * C + 0.33 * S, 0.114 - 0.114 * C - 0.497 * S,
    0.299 - 0.299 * C - 0.328 * S, 0.587 + 0.413 * C + 0.035 * S, 0.114 - 0.114 * C + 0.292 * S,
    0.299 - 0.3 * C + 1.25 * S, 0.587 - 0.588 * C - 1.05 * S, 0.114 + 0.886 * C - 0.203 * S,
  ]
  /** A bump a quarter of the way from one end, small enough that no brightness overtakes another */
  const bump = (v: number) => (50 * v * (1 - v) ** 3) / 0.1055
  const unit = (v: number) => (v < 0 ? 0 : v > 255 ? 1 : v / 255)
  return (c) => {
    if (more) {
      if (gain !== 1) for (let i = 0; i < 3; i++) c[i] = (c[i] - lo) * gain
      if (warm || magenta) { c[0] += warm + magenta / 2; c[1] -= magenta; c[2] += magenta / 2 - warm }
      if (gamma !== 1) for (let i = 0; i < 3; i++) c[i] = 255 * unit(c[i]) ** gamma
      if (p.shadows || p.highlights) {
        const l = unit(grey(c)), d = (p.shadows / 100) * bump(l) + (p.highlights / 100) * bump(1 - l)
        for (let i = 0; i < 3; i++) c[i] += d
      }
      if (p.hue) { const [r, g, b] = c; for (let i = 0; i < 3; i++) c[i] = H[i * 3] * r + H[i * 3 + 1] * g + H[i * 3 + 2] * b }
      if (p.vibrance) {
        // Dull colours gain most, so that strong ones and skin do not turn garish
        const g = grey(c), f = 1 + (p.vibrance / 100) * (1 - unit(Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])))
        for (let i = 0; i < 3; i++) c[i] = g + (c[i] - g) * f
      }
    }
    const g = grey(c)
    for (let i = 0; i < 3; i++) c[i] = (g + (c[i] - g) * s - 128) * k + 128 + b
    if (p.effect === 'grey') c[0] = c[1] = c[2] = grey(c)
    else if (p.effect === 'sepia') { const l = grey(c); c[0] = l * 1.08 + 14; c[1] = l * 0.95 + 4; c[2] = l * 0.75 - 6 }
    else if (p.effect === 'invert') for (let i = 0; i < 3; i++) c[i] = 255 - Math.min(255, Math.max(0, c[i]))
  }
}

/** Three running averages, which together are close to a Gaussian and take the same time at any width */
function blur(v: Float32Array, W: number, H: number, sigma: number) {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2)), n = 2 * r + 1, line = new Float32Array(Math.max(W, H))
  const pass = (start: number, step: number, count: number) => {
    const at = (i: number) => v[start + step * (i < 0 ? 0 : i >= count ? count - 1 : i)]
    let sum = 0
    for (let i = -r; i <= r; i++) sum += at(i)
    for (let i = 0; i < count; i++) { line[i] = sum / n; sum += at(i + r + 1) - at(i - r) }
    for (let i = 0; i < count; i++) v[start + step * i] = line[i]
  }
  for (let k = 0; k < 3; k++) { for (let y = 0; y < H; y++) pass(y * W, 1, W); for (let x = 0; x < W; x++) pass(x, W, H) }
}
/** Above 0 sharpens, below 0 softens. `side` is the longer side of the whole original in pixels of this image. */
export function sharpen(rgba: Uint8ClampedArray, W: number, H: number, amount: number, side: number) {
  const sigma = side * (amount > 0 ? 0.0022 : (0.006 * -amount) / 100), k = (amount / 100) * 1.6
  if (sigma < 0.3) return
  for (let c = 0; c < 3; c++) {
    const v = new Float32Array(W * H)
    for (let i = 0; i < v.length; i++) v[i] = rgba[i * 4 + c]
    blur(v, W, H, sigma)
    for (let i = 0; i < v.length; i++) rgba[i * 4 + c] = amount > 0 ? rgba[i * 4 + c] + (rgba[i * 4 + c] - v[i]) * k : v[i]
  }
}
