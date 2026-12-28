import { basisView, toOriginal } from './geometry'
import type { Params, Result, Samples } from './types'

/** Remember a region by points spread over it, in original-image coordinates. Counts its cropped-away part too. */
export function sampleRegion(r: Result, region: number, p: Pick<Params, 'basis'>): Samples {
  const { width: W, height: H, map: m } = r.full, id = r.regions[region].id, view = basisView(p)
  let area = 0
  for (let i = 0; i < m.length; i++) if (m[i] === id) area++
  const every = Math.max(1, area / 240), pts: Samples['pts'] = []
  let n = 0, next = every / 2
  for (let i = 0; i < m.length; i++) {
    if (m[i] !== id) continue
    if (++n >= next) {
      const [x, y] = toOriginal(view, [((i % W) + 0.5) / W, (Math.floor(i / W) + 0.5) / H])
      pts.push([+x.toFixed(5), +y.toFixed(5)])
      next += every
    }
  }
  return { pts, cell: ((area / pts.length) * view.crop.w * view.crop.h) / (W * H) }
}
