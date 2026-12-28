import { components } from './regions'
import type { Label } from './types'

export interface LabelOptions {
  /** All sizes in working pixels; heights are digit heights */
  size: number
  min: number
  /** Repeat the number in large regions about this often (0 = never) */
  repeat: number
  /** Parts joined by a neck narrower than this each get their own number */
  bridge: number
  tiny: 'leader' | 'shrink' | 'hide'
}

/** Radius of the circle that encloses `digits` digits of height 1 (Helvetica proportions), with some air. */
export const labelRadius = (digits: number) => 0.5 * Math.hypot(0.775 * digits, 1) * 1.12

/**
 * Place numbers where they are easy to read and clearly belong to one region:
 * at the roomiest point, once per lobe when a region narrows to a thin bridge, and repeated across large areas.
 */
export function placeLabels(map: Int32Array, dist: Float32Array, W: number, H: number, color: ArrayLike<number>, count: number, o: LabelOptions): { labels: Label[]; unlabelled: number } {
  const N = W * H
  const grouped = (of: Int32Array, n: number) => {
    const start = new Int32Array(n + 1), order = new Int32Array(N)
    for (let i = 0; i < N; i++) start[of[i] + 1]++
    for (let r = 0; r < n; r++) start[r + 1] += start[r]
    const pos = start.slice()
    for (let i = 0; i < N; i++) order[pos[of[i]]++] = i
    return { start, order }
  }
  const { start, order } = grouped(map, count)
  // Lobes: what is left of each region once necks narrower than `bridge` are cut
  const cut = o.bridge / 2, wide = new Int32Array(N)
  for (let i = 0; i < N; i++) wide[i] = dist[i] > cut ? map[i] : -1
  const lobe = components(wide, W, H), lobePx = grouped(lobe.map, lobe.count)
  const lobesOf: number[][] = Array.from({ length: count }, () => [])
  for (let l = 0; l < lobe.count; l++) { const r = wide[lobePx.order[lobePx.start[l]]]; if (r >= 0) lobesOf[r].push(l) }

  const labels: Label[] = [], homeless: { r: number; i: number; rad: number }[] = []

  /** Roomiest point, preferring central ones once there is enough room */
  const pick = (px: Int32Array, a: number, b: number, enough: number, near: Label[], gap: number): number => {
    // A stride that shares no factor with the row length still visits every part of a large region
    const step = b - a > 9000 ? Math.floor((b - a) / 6000) | 1 : 1
    let cx = 0, cy = 0, n = 0
    for (let k = a; k < b; k += step, n++) { cx += px[k] % W; cy += (px[k] / W) | 0 }
    cx /= n; cy /= n
    let bi = -1, bs = -Infinity
    for (let k = a; k < b; k += step) {
      const i = px[k], x = i % W, y = (i / W) | 0
      if (near.some((l) => Math.hypot(l.x - x, l.y - y) < gap)) continue
      const s = Math.min(dist[i], enough) - 0.012 * Math.hypot(x - cx, y - cy)
      if (s > bs) { bs = s; bi = i }
    }
    return bi
  }

  for (let r = 0; r < count; r++) {
    const a = start[r], b = start[r + 1], unit = labelRadius(String(color[r] + 1).length)
    const full = o.size * unit, least = o.min * unit
    let peak = 0
    for (let k = a; k < b; k++) peak = Math.max(peak, dist[order[k]])
    if (peak < least) {
      homeless.push({ r, i: pick(order, a, b, peak, [], 0), rad: peak })
      continue
    }
    const mine: Label[] = []
    const put = (i: number) => {
      const l = { region: r, x: (i % W) + 0.5, y: ((i / W) | 0) + 0.5, h: Math.min(o.size, dist[i] / unit) }
      mine.push(l); labels.push(l)
    }
    const parts = lobesOf[r].sort((p, q) => lobePx.start[q + 1] - lobePx.start[q] - lobePx.start[p + 1] + lobePx.start[p])
    for (const l of parts) {
      const px = lobePx.order, s = lobePx.start[l], e = lobePx.start[l + 1]
      let top = 0
      for (let k = s; k < e; k++) top = Math.max(top, dist[px[k]])
      // A small bulge is not worth its own number; it must hold a readable one
      if (mine.length && (top < Math.max(least, cut * 1.35) || e - s < 4 * least * least)) continue
      const i = pick(px, s, e, full * 1.4, mine, o.size * 3)
      if (i < 0 || dist[i] < least) continue
      put(i)
      // Repeats help in open areas; squeezed into a narrow part they would only look like stray numbers
      const roomy = Math.max(least, Math.min(0.9 * full, 0.8 * dist[i]))
      if (o.repeat > 0) for (let n = 0; n < 40; n++) {
        const j = pick(px, s, e, full * 1.4, mine, o.repeat)
        if (j < 0 || dist[j] < roomy) break
        put(j)
      }
    }
    if (!mine.length) put(pick(order, a, b, full * 1.4, [], 0))
  }

  // Regions too small for a readable number
  let unlabelled = 0
  const clear = (x: number, y: number, h: number, digits: number) => labels.every((l) =>
    Math.hypot(l.x - x, l.y - y) > h * labelRadius(digits) + l.h * labelRadius(String(color[l.region] + 1).length))
  for (const { r, i, rad } of homeless) {
    const x = (i % W) + 0.5, y = ((i / W) | 0) + 0.5, digits = String(color[r] + 1).length
    if (o.tiny === 'shrink') { labels.push({ region: r, x, y, h: rad / labelRadius(digits) }); continue }
    if (o.tiny === 'hide') { unlabelled++; continue }
    const need = o.min * labelRadius(digits)
    let done = false
    for (let d = need + rad; d < need * 9 && !done; d += need / 3) for (let k = 0; k < 24 && !done; k++) {
      const lx = x + d * Math.cos((k * Math.PI) / 12), ly = y + d * Math.sin((k * Math.PI) / 12)
      if (lx < 0 || ly < 0 || lx >= W || ly >= H) continue
      if (dist[(ly | 0) * W + (lx | 0)] < need || !clear(lx, ly, o.min, digits)) continue
      labels.push({ region: r, x: lx, y: ly, h: o.min, to: [x, y] })
      done = true
    }
    if (!done) unlabelled++
  }
  return { labels, unlabelled }
}
