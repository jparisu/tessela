import { ringPoints } from '../engine/contours'
import { contrast, parseHex, tintHex } from '../engine/color'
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
  if (p.lines && inner.length) items.push({ t: 'path', subs: inner.map((a) => {
    const n = a.pts.length, closed = n > 4 && a.pts[0] === a.pts[n - 2] && a.pts[1] === a.pts[n - 1]
    const q = place(a.pts)
    return { p: closed ? q.subarray(0, n - 2) : q, closed }
  }), stroke: p.lineColor, width: w, dash })
  // Without a margin, half of the frame would fall outside the page
  const f = Math.max(0, w / 2 - Math.min(L.x, L.y))
  if (p.lines && p.frame) items.push({ t: 'path', subs: [rect(L.x + f, L.y + f, L.w - 2 * f, L.h - 2 * f)], stroke: p.lineColor, width: w })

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
    pages.push(legendPage(r, L.pageW, L.pageH, L.margin, px))
  }
  return { pages, layout: L }
}

/** The four pages of an advanced download, from one conversion made with numbers. */
export const PACK: { name: string; hint: string; changes?: Partial<Params> }[] = [
  { name: 'finished', hint: 'Final colours, no lines or numbers', changes: { fill: 'full', lines: false, numbers: false, legend: 'none' } },
  { name: 'lines', hint: 'Lines only', changes: { fill: 'none', lines: true, numbers: false, legend: 'none' } },
  { name: 'lines and numbers', hint: 'Lines and numbers', changes: { fill: 'none', lines: true, numbers: true, legend: 'none' } },
  { name: 'colours', hint: 'Colour legend with RGB values' },
]
export function buildPack(r: Result, p: Params, source?: { width: number; height: number }): Page[] {
  const pictures = PACK.filter((x) => x.changes).map((x) => buildPages(r, { ...p, ...x.changes }, source).pages[0])
  const { w, h, px } = pictures[0]
  return [...pictures, legendPage(r, w, h, p.paper === 'image' ? 0 : p.margin, px)]
}

/** Width of a legend entry, and height of its small text, for an entry one unit high */
const ENTRY = 4.5, SMALL = 0.2
/** Every colour with its number, RGB values and hex code, as large as the page allows. */
function legendPage(r: Result, w: number, h: number, margin: number, px?: Page['px']): Page {
  const n = r.palette.length, m = Math.min(Math.max(margin, 8), Math.min(w, h) * 0.1), iw = w - 2 * m, ih = h - 2 * m
  let row = 0, cols = 1
  for (let c = 1; c <= n; c++) { const s = Math.min(20, iw / c / ENTRY, ih / Math.ceil(n / c)); if (s > row + 1e-9) { row = s; cols = c } }
  const items: Item[] = [{ t: 'path', subs: [rect(0, 0, w, h)], fill: '#ffffff' }], rows = Math.ceil(n / cols), cell = Math.min(iw / cols, row * ENTRY * 1.25)
  r.palette.forEach((c, i) => {
    // Down each column first, the way a list is read
    const x = m + Math.floor(i / rows) * cell, y = m + (i % rows) * row, s = row * 0.8, mid = y + s / 2
    const text = (dx: number, y: number, size: number, text: string, bold = false) => items.push({ t: 'text', x: x + dx * row, y, h: size * row, text, color: '#222222', bold, left: true })
    items.push({ t: 'path', subs: [rect(x, y, s, s)], fill: c.hex, stroke: '#8a8a8a', width: 0.12 })
    text(0.98, mid, 0.4, String(i + 1), true)
    text(1.78, mid - row * 0.18, SMALL, 'RGB ' + parseHex(c.hex).join(', '))
    text(1.78, mid + row * 0.18, SMALL, c.hex.toUpperCase())
  })
  // A small source image would make the codes unreadable: this page may have more pixels than the picture
  const k = px ? Math.max(1, Math.min(11 / ((SMALL * row * px.w) / w), 8000 / Math.max(px.w, px.h))) : 1
  return { w, h, items, px: px && { w: Math.round(px.w * k), h: Math.round(px.h * k) } }
}

function drawLegend(items: Item[], r: Result, x: number, y: number, cell: number, row: number, cols: number) {
  r.palette.forEach((c, i) => {
    const cx = x + (i % cols) * cell, cy = y + Math.floor(i / cols) * row, s = row * 0.72
    items.push({ t: 'path', subs: [rect(cx, cy, s, s)], fill: c.hex, stroke: '#8a8a8a', width: 0.12 })
    items.push({ t: 'text', x: cx + s + row * 0.18, y: cy + s / 2, h: row * 0.42, text: String(i + 1), color: '#222222', bold: false, left: true })
  })
}
