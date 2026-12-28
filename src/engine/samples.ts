import { toOriginal } from './geometry'
import type { Params, Result, Samples } from './types'

/** Remember a region by points spread over it, in original-image coordinates. */
export function sampleRegion(r: Result, region: number, view: Params): Samples {
  const { width: W, height: H, regionMap: m } = r
  const area = r.regions[region].area, every = Math.max(1, area / 240)
  const pts: Samples['pts'] = []
  let n = 0, next = every / 2
  for (let i = 0; i < m.length; i++) {
    if (m[i] !== region) continue
    if (++n >= next) {
      const [x, y] = toOriginal(view, [((i % W) + 0.5) / W, (Math.floor(i / W) + 0.5) / H])
      pts.push([+x.toFixed(5), +y.toFixed(5)])
      next += every
    }
  }
  return { pts, cell: ((area / pts.length) * view.crop.w * view.crop.h) / (W * H) }
}
