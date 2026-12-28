import { rgbToLab } from './color'
import { toOriginal, workingSize } from './geometry'
import type { Params } from './types'

export interface RGBA { width: number; height: number; data: Uint8ClampedArray }

/** Crop, flip, rotate, resize and adjust in one pass, averaging source pixels when shrinking. */
export function prepare(src: RGBA, p: Params): RGBA {
  const [W, H] = workingSize(p, src.width, src.height)
  const out = new Uint8ClampedArray(W * H * 4)
  const o = toOriginal(p, [0, 0]), ax = toOriginal(p, [1, 0]), ay = toOriginal(p, [0, 1])
  // Source-pixel steps for one working pixel along x and y
  const ux = ((ax[0] - o[0]) * src.width) / W, uy = ((ax[1] - o[1]) * src.height) / W
  const vx = ((ay[0] - o[0]) * src.width) / H, vy = ((ay[1] - o[1]) * src.height) / H
  const n = Math.min(4, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy)))))
  const enlarge = n === 1
  const b = p.brightness * 1.27
  const c = p.contrast >= 0 ? 1 + p.contrast / 50 : 1 + p.contrast / 125
  const s = p.saturation >= 0 ? 1 + p.saturation / 50 : 1 + p.saturation / 100
  const { data, width: sw, height: sh } = src
  const acc = [0, 0, 0]
  const add = (x: number, y: number, k: number) => {
    x = x < 0 ? 0 : x >= sw ? sw - 1 : x
    y = y < 0 ? 0 : y >= sh ? sh - 1 : y
    const i = (y * sw + x) * 4
    const a = data[i + 3] / 255
    // Transparent areas become white paper
    acc[0] += (data[i] * a + 255 * (1 - a)) * k
    acc[1] += (data[i + 1] * a + 255 * (1 - a)) * k
    acc[2] += (data[i + 2] * a + 255 * (1 - a)) * k
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      acc[0] = acc[1] = acc[2] = 0
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const fx = x + (i + 0.5) / n, fy = y + (j + 0.5) / n
        const sx = o[0] * sw + fx * ux + fy * vx
        const sy = o[1] * sh + fx * uy + fy * vy
        if (enlarge) {
          const px = sx - 0.5, py = sy - 0.5
          const x0 = Math.floor(px), y0 = Math.floor(py), tx = px - x0, ty = py - y0
          add(x0, y0, (1 - tx) * (1 - ty)); add(x0 + 1, y0, tx * (1 - ty))
          add(x0, y0 + 1, (1 - tx) * ty); add(x0 + 1, y0 + 1, tx * ty)
        } else add(Math.floor(sx), Math.floor(sy), 1 / (n * n))
      }
      const grey = 0.299 * acc[0] + 0.587 * acc[1] + 0.114 * acc[2]
      const i = (y * W + x) * 4
      for (let k = 0; k < 3; k++) out[i + k] = (grey + (acc[k] - grey) * s - 128) * c + 128 + b
      out[i + 3] = 255
    }
  }
  return { width: W, height: H, data: out }
}

/** Interleaved L,a,b per pixel */
export function toLabImage(img: RGBA): Float32Array {
  const n = img.width * img.height
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const l = rgbToLab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])
    out[i * 3] = l[0]; out[i * 3 + 1] = l[1]; out[i * 3 + 2] = l[2]
  }
  return out
}
