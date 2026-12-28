import { ringPoints } from '../engine/contours'
import { contrast, tintHex } from '../engine/color'
import { layout, type Layout } from '../engine/paper'
import { artPixels } from '../engine/geometry'
import type { Params, Result } from '../engine/types'

/** Everything on a page, in millimetres. The screen, PDF, SVG and PNG are all drawn from this, so they always match. */
export type Item =
  | { t: 'path'; subs: { p: ArrayLike<number>; closed: boolean }[]; fill?: string; stroke?: string; width?: number; dash?: number[] }
  /** x,y is the centre of the text; h is the digit height */
  | { t: 'text'; x: number; y: number; h: number; text: string; color: string; bold: boolean; left?: boolean; halo?: string; region?: number }
export interface Page {
  w: number
  h: number
  items: Item[]
  /** Exact size in pixels, when the page follows the source image instead of a paper size */
  px?: { w: number; h: number }
}

/** Digit height as a fraction of the font size in Helvetica/Arial */
export const CAP = 0.716
export const FONT = 'Helvetica, Arial, "Liberation Sans", sans-serif'

/** Edge colour that keeps a number readable on a background, or undefined when it already is. The number keeps its own colour. */
export const haloFor = (color: string, bg: string) =>
  contrast(color, bg) >= 3 ? undefined : contrast('#ffffff', color) >= 2.5 ? '#ffffff' : '#000000'
/** Halo width as a fraction of the digit height, both sides together */
export const HALO = 0.22

const rect = (x: number, y: number, w: number, h: number) => ({ p: [x, y, x + w, y, x + w, y + h, x, y + h], closed: true })

/** @param source size of the original image in pixels */
export function buildPages(r: Result, p: Params, source?: { width: number; height: number }): { pages: Page[]; layout: Layout } {
  const L = layout(p, r.width, r.height, r.palette.length)
  const art = p.paper === 'image' && source ? artPixels(p, source.width, source.height) : null
  const px = art ? { w: art.w, h: Math.round((art.h * L.pageH) / L.h) } : undefined
  // Whole pixels for the page, without stretching the picture by the rounding
  if (px) L.pageH = (px.h * L.h) / art!.h
  const place = (pts: ArrayLike<number>) => {
    const out = new Float32Array(pts.length)
    for (let i = 0; i < pts.length; i += 2) { out[i] = L.x + pts[i] * L.scale; out[i + 1] = L.y + pts[i + 1] * L.scale }
    return out
  }
  const items: Item[] = [{ t: 'path', subs: [rect(0, 0, L.pageW, L.pageH)], fill: '#ffffff' }]
  const shade = (hex: string) => (p.fill === 'full' ? hex : p.fill === 'tint' ? tintHex(hex, p.tint / 100) : '#ffffff')

  if (p.fill !== 'none') {
    const subs = r.palette.map(() => [] as { p: ArrayLike<number>; closed: boolean }[])
    for (const reg of r.regions) for (const ring of reg.rings) subs[reg.color].push({ p: place(ringPoints(r.arcs, ring)), closed: true })
    // A hairline in the same colour hides the seams that anti-aliasing leaves between neighbours
    subs.forEach((s, c) => s.length && items.push({ t: 'path', subs: s, fill: shade(r.palette[c].hex), stroke: shade(r.palette[c].hex), width: 0.08 }))
  }
  const w = p.lineWidth
  const dash = p.lineStyle === 'dashed' ? [Math.max(1.2, w * 4), Math.max(0.8, w * 2.5)] : p.lineStyle === 'dotted' ? [0, Math.max(0.6, w * 2.2)] : undefined
  const inner = r.arcs.filter((a) => a.l >= 0 && a.r >= 0)
  if (inner.length) items.push({ t: 'path', subs: inner.map((a) => {
    const n = a.pts.length, closed = n > 4 && a.pts[0] === a.pts[n - 2] && a.pts[1] === a.pts[n - 1]
    const q = place(a.pts)
    return { p: closed ? q.subarray(0, n - 2) : q, closed }
  }), stroke: p.lineColor, width: w, dash })
  // Without a margin, half of the frame would fall outside the page
  const f = Math.max(0, w / 2 - Math.min(L.x, L.y))
  if (p.frame) items.push({ t: 'path', subs: [rect(L.x + f, L.y + f, L.w - 2 * f, L.h - 2 * f)], stroke: p.lineColor, width: w })

  if (p.numbers) {
    const lead: { p: ArrayLike<number>; closed: boolean }[] = [], dots: { p: ArrayLike<number>; closed: boolean }[] = []
    for (const l of r.labels) {
      const color = r.regions[l.region].color, h = l.h * L.scale, x = L.x + l.x * L.scale, y = L.y + l.y * L.scale
      const under = l.to ? r.regions[r.regionMap[Math.floor(l.y) * r.width + Math.floor(l.x)]].color : color
      items.push({ t: 'text', x, y, h, text: String(color + 1), color: p.numberColor, bold: p.numberBold, halo: p.fill === 'none' ? undefined : haloFor(p.numberColor, shade(r.palette[under].hex)), region: l.region })
      if (l.to) {
        const tx = L.x + l.to[0] * L.scale, ty = L.y + l.to[1] * L.scale, d = Math.hypot(tx - x, ty - y) || 1
        const gap = h * 0.5 * Math.hypot(0.775 * String(color + 1).length, 1)
        lead.push({ p: [x + ((tx - x) / d) * gap, y + ((ty - y) / d) * gap, tx, ty], closed: false })
        const q = 0.28
        dots.push({ p: Array.from({ length: 16 }, (_, i) => (i % 2 ? ty + q * Math.sin(((i - 1) / 16) * 2 * Math.PI) : tx + q * Math.cos((i / 16) * 2 * Math.PI))), closed: true })
      }
    }
    if (lead.length) items.push({ t: 'path', subs: lead, stroke: p.numberColor, width: 0.12 }, { t: 'path', subs: dots, fill: p.numberColor })
  }

  const pages: Page[] = [{ w: L.pageW, h: L.pageH, items, px }]
  if (p.legend === 'bottom') {
    const avail = L.pageH - L.margin - L.legend.y, rows = Math.ceil(r.palette.length / L.legend.cols)
    drawLegend(items, r, L.legend.x, L.legend.y, L.legend.cell, Math.min(L.legend.row, avail / rows), L.legend.cols)
  } else if (p.legend === 'page') {
    const m = Math.max(L.margin, 8), cols = Math.max(1, Math.floor((L.pageW - 2 * m) / 32)), extra: Item[] = [{ t: 'path', subs: [rect(0, 0, L.pageW, L.pageH)], fill: '#ffffff' }]
    const rows = Math.ceil(r.palette.length / cols)
    drawLegend(extra, r, m, m, 32, Math.min(14, (L.pageH - 2 * m) / rows), cols)
    pages.push({ w: L.pageW, h: L.pageH, items: extra, px })
  }
  return { pages, layout: L }
}

function drawLegend(items: Item[], r: Result, x: number, y: number, cell: number, row: number, cols: number) {
  r.palette.forEach((c, i) => {
    const cx = x + (i % cols) * cell, cy = y + Math.floor(i / cols) * row, s = row * 0.72
    items.push({ t: 'path', subs: [rect(cx, cy, s, s)], fill: c.hex, stroke: '#8a8a8a', width: 0.12 })
    items.push({ t: 'text', x: cx + s + row * 0.18, y: cy + s / 2, h: row * 0.42, text: String(i + 1), color: '#222222', bold: false, left: true })
  })
}
