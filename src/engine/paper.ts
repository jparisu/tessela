import type { Basis, Params } from './types'

/** Portrait width × height in millimetres */
export const PAPERS: Record<string, { name: string; w: number; h: number; group: string }> = {
  image: { name: 'Same as the image', w: 210, h: 297, group: 'Image' },
  a2: { name: 'A2', w: 420, h: 594, group: 'Large' },
  a3: { name: 'A3', w: 297, h: 420, group: 'Large' },
  tabloid: { name: 'Tabloid 11 × 17 in', w: 279.4, h: 431.8, group: 'Large' },
  a4: { name: 'A4', w: 210, h: 297, group: 'Standard' },
  letter: { name: 'Letter 8.5 × 11 in', w: 215.9, h: 279.4, group: 'Standard' },
  legal: { name: 'Legal 8.5 × 14 in', w: 215.9, h: 355.6, group: 'Standard' },
  a5: { name: 'A5', w: 148, h: 210, group: 'Small' },
  a6: { name: 'A6 postcard', w: 105, h: 148, group: 'Small' },
  p10: { name: 'Photo 10 × 15 cm', w: 100, h: 150, group: 'Photo' },
  p13: { name: 'Photo 13 × 18 cm', w: 130, h: 180, group: 'Photo' },
  p15: { name: 'Photo 15 × 20 cm', w: 150, h: 200, group: 'Photo' },
  p20: { name: 'Photo 20 × 25 cm', w: 200, h: 250, group: 'Photo' },
  p20s: { name: 'Square 20 × 20 cm', w: 200, h: 200, group: 'Photo' },
  p30: { name: 'Photo 30 × 40 cm', w: 300, h: 400, group: 'Photo' },
  custom: { name: 'Custom size', w: 210, h: 297, group: 'Custom' },
}

export interface Layout {
  pageW: number
  pageH: number
  /** Artwork position on the page, mm */
  x: number
  y: number
  w: number
  h: number
  /** mm per working pixel */
  scale: number
  margin: number
  legend: { x: number; y: number; w: number; cell: number; row: number; cols: number }
}

const legendCell = (pageW: number) => Math.max(9, Math.min(17, pageW / 12))

export function layout(p: Params, W: number, H: number, colors: number, legend = p.legend): Layout {
  if (p.paper === 'image') {
    // The page is the picture itself. In millimetres it is as large as fits on A4, which is what sizes are measured on.
    // A legend makes the page taller and never touches the picture.
    const scale = Math.min(210 / Math.min(W, H), 297 / Math.max(W, H)), w = W * scale, h = H * scale
    const cell = Math.min(w, legendCell(w)), row = cell * 0.56, cols = Math.max(1, Math.floor((w - 4) / cell))
    const strip = legend === 'bottom' ? Math.ceil(colors / cols) * row + 6 : 0
    return { pageW: w, pageH: h + strip, x: 0, y: 0, w, h, scale, margin: 0, legend: { x: (w - Math.min(cols, Math.max(colors, 1)) * cell) / 2 + (cell - row * 1.6) / 4, y: h + 3, w, cell, row, cols } }
  }
  const size = p.paper === 'custom' ? { w: p.paperW, h: p.paperH } : PAPERS[p.paper] ?? PAPERS.a4
  const landscape = p.orientation === 'auto' ? W > H : p.orientation === 'landscape'
  const short = Math.min(size.w, size.h), long = Math.max(size.w, size.h)
  const [pageW, pageH] = landscape ? [long, short] : [short, long]
  const margin = Math.min(p.margin, short * 0.3)
  const aw = pageW - 2 * margin, ah = pageH - 2 * margin
  const cell = legendCell(pageW), row = cell * 0.56, cols = Math.max(1, Math.floor(aw / cell))
  const strip = legend === 'bottom' ? Math.min(ah * 0.4, Math.ceil(colors / cols) * row + 3) : 0
  const scale = Math.min(aw / W, (ah - strip) / H)
  const w = W * scale, h = H * scale
  const x = (pageW - w) / 2, y = margin + (ah - strip - h) / 2
  return { pageW, pageH, x, y, w, h, scale, margin, legend: { x: (pageW - Math.min(cols, Math.max(colors, 1)) * cell) / 2 + (cell - row * 1.6) / 4, y: y + h + 3, w: aw, cell, row, cols } }
}

/**
 * The scale used to turn "3 mm" into pixels during conversion. It uses the page the conversion was made for, always
 * the right way round and with a legend, so none of those choices changes the regions.
 */
export const conversionScale = (p: Params, W: number, H: number) => layout({ ...p, ...paperOf(p.basis), orientation: 'auto' }, W, H, Math.max(p.maxColors, p.lockedColors.length), 'bottom').scale
export const paperOf = ({ paper, paperW, paperH, margin }: Omit<Basis, 'crop'>) => ({ paper, paperW, paperH, margin })
