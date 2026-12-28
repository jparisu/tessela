import type { RGBA } from '../src/engine/prepare'
import { Pipeline } from '../src/engine/pipeline'
import { DEFAULTS } from '../src/engine/schema'
import type { Area, Params, Project, Pt, Result } from '../src/engine/types'

export function image(w: number, h: number, at: (x: number, y: number) => [number, number, number]): RGBA {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...at(x, y), 255], (y * w + x) * 4)
  return { width: w, height: h, data }
}
/** Four quadrants: red, green, blue, yellow; with a small white square in the red one */
export const quadrants = () => image(200, 200, (x, y) =>
  x > 40 && x < 60 && y > 40 && y < 60 ? [255, 255, 255] : y < 100 ? (x < 100 ? [220, 40, 40] : [40, 180, 60]) : x < 100 ? [40, 60, 220] : [240, 210, 40])
/** Deterministic noise over a gradient, to stress every step */
export const noisy = () => {
  let s = 7
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5) * 60
  return image(240, 160, (x, y) => [x + rnd(), y * 1.5 + rnd(), 128 + 90 * Math.sin(x / 25) * Math.cos(y / 18) + rnd()])
}
export const params = (p: Partial<Params> = {}): Params => ({ ...DEFAULTS, resolution: 400, ...p })
export const project = (p: Partial<Params> = {}, rest: Partial<Project> = {}): Project => ({ params: params(p), areas: [], strokes: [], edits: [], ...rest })
export function run(img: RGBA, p: Project): Result {
  const pl = new Pipeline()
  pl.setImage(img)
  return pl.run(p)
}
/** Region under a point given in 0..1 artwork coordinates */
export const regionAt = (r: Result, u: number, v: number) => r.regionMap[Math.floor(v * r.height) * r.width + Math.floor(u * r.width)]
export const hexAt = (r: Result, u: number, v: number) => r.palette[r.regions[regionAt(r, u, v)].color].hex

export const area = (points: Pt[], use: Area['use'], more: Partial<Area> = {}): Area => ({ id: 'a', points, covers: 'inside', use, level: null, outline: false, ...more })
export const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
/** Colour at every pixel */
export const paint = (r: Result) => Array.from(r.regionMap, (q) => r.palette[r.regions[q].color].hex)
