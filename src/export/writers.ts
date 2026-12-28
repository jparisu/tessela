import { parseHex } from '../engine/color'
import { CAP, FONT, HALO, type Item, type Page } from './scene'

const n = (v: number) => String(+v.toFixed(3))
/** Helvetica digit advance, as a fraction of the font size (identical for regular and bold) */
const ADVANCE = 0.556
const width = (i: Extract<Item, { t: 'text' }>) => (i.text.length * ADVANCE * i.h) / CAP

export function toSvg(page: Page): string {
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" ${page.px ? `width="${page.px.w}" height="${page.px.h}" preserveAspectRatio="none"` : `width="${n(page.w)}mm" height="${n(page.h)}mm"`} viewBox="0 0 ${n(page.w)} ${n(page.h)}">`]
  for (const i of page.items) {
    if (i.t === 'path') {
      const d = i.subs.map(({ p, closed }) => {
        let s = `M${n(p[0])} ${n(p[1])}L`
        for (let k = 2; k < p.length; k += 2) s += `${k > 2 ? ' ' : ''}${n(p[k])} ${n(p[k + 1])}`
        return closed ? s + 'Z' : s
      }).join('')
      out.push(`<path d="${d}" fill="${i.fill ?? 'none'}"${i.fill ? ' fill-rule="evenodd"' : ''}${i.stroke ? ` stroke="${i.stroke}" stroke-width="${n(i.width!)}" stroke-linejoin="round" stroke-linecap="round"` : ''}${i.dash ? ` stroke-dasharray="${i.dash.map(n).join(' ')}"` : ''}/>`)
    } else {
      out.push(`<text x="${n(i.x)}" y="${n(i.y + i.h / 2)}" font-family='${FONT}' font-size="${n(i.h / CAP)}"${i.bold ? ' font-weight="700"' : ''}${i.halo ? ` stroke="${i.halo}" stroke-width="${n(i.h * HALO)}" stroke-linejoin="round" paint-order="stroke"` : ''} fill="${i.color}"${i.left ? '' : ' text-anchor="middle"'}>${i.text}</text>`)
    }
  }
  out.push('</svg>')
  return out.join('\n')
}

export function drawPage(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, page: Page) {
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const i of page.items) drawItem(ctx, i, toPath(i))
}
export function toPath(i: Item): Path2D | null {
  if (i.t !== 'path') return null
  const path = new Path2D()
  for (const { p, closed } of i.subs) {
    path.moveTo(p[0], p[1])
    for (let k = 2; k < p.length; k += 2) path.lineTo(p[k], p[k + 1])
    if (closed) path.closePath()
  }
  return path
}
export function drawItem(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, i: Item, path: Path2D | null) {
  if (i.t === 'path') {
    if (i.fill) { ctx.fillStyle = i.fill; ctx.fill(path!, 'evenodd') }
    if (i.stroke) { ctx.strokeStyle = i.stroke; ctx.lineWidth = i.width!; ctx.setLineDash(i.dash ?? []); ctx.stroke(path!) }
  } else {
    // Draw text at a large nominal size and scale down: browsers clamp very small font sizes
    const k = i.h / CAP / 100
    ctx.save()
    ctx.translate(i.x, i.y + i.h / 2)
    ctx.scale(k, k)
    ctx.font = `${i.bold ? '700' : '400'} 100px ${FONT}`
    ctx.textAlign = i.left ? 'left' : 'center'
    if (i.halo) { ctx.strokeStyle = i.halo; ctx.lineWidth = HALO * CAP * 100; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.strokeText(i.text, 0, 0) }
    ctx.fillStyle = i.color
    ctx.fillText(i.text, 0, 0)
    ctx.restore()
  }
}

/** Pixel size of a page as PNG: tied to the source image when the page is, else set by the resolution. */
export function pngSize(page: Pick<Page, 'w' | 'h' | 'px'>, { dpi, pngScale }: { dpi: number; pngScale: number }) {
  const { w, h } = page.px ?? { w: (page.w * dpi) / 25.4, h: (page.h * dpi) / 25.4 }, k = page.px ? pngScale : 1
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}
/** Browsers may put off `canvas.toBlob` for several seconds when the page is busy, so the file is made at once. */
export function pngNow(c: HTMLCanvasElement): Blob {
  const bytes = atob(c.toDataURL('image/png').split(',')[1])
  return new Blob([Uint8Array.from(bytes, (b) => b.charCodeAt(0))], { type: 'image/png' })
}
export async function toPng(page: Page, options: { dpi: number; pngScale: number }): Promise<Blob> {
  const size = pngSize(page, options), c = document.createElement('canvas')
  c.width = size.w; c.height = size.h
  const ctx = c.getContext('2d')
  const fail = () => new Error(`This browser cannot make a PNG of ${size.w} × ${size.h} pixels. Choose a smaller PNG under Page, Size and legend, or use PDF.`)
  if (!ctx) throw fail()
  ctx.scale(size.w / page.w, size.h / page.h)
  drawPage(ctx, page)
  const blob = size.w * size.h < 12e6 ? pngNow(c) : await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'))
  c.width = c.height = 0
  if (!blob) throw fail()
  return blob
}

/** A small vector PDF writer: paths and numbers only, using the built-in Helvetica font. */
export function toPdf(pages: Page[]): Uint8Array<ArrayBuffer> {
  const PT = 72 / 25.4
  const chunks: string[] = [], offsets: number[] = []
  let size = 0
  const put = (s: string) => { chunks.push(s); size += s.length }
  const obj = (id: number, body: string) => { offsets[id] = size; put(`${id} 0 obj\n${body}\nendobj\n`) }
  put('%PDF-1.4\n')
  const kids = pages.map((_, i) => 5 + i * 2)
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
  const rgb = (h: string) => parseHex(h).map((c) => n(c / 255)).join(' ')
  pages.forEach((pg, i) => {
    // Millimetres with y pointing down, like the rest of the app
    const s: string[] = [`${n(PT)} 0 0 ${n(-PT)} 0 ${n(pg.h * PT)} cm 1 j 1 J`]
    for (const it of pg.items) {
      if (it.t === 'path') {
        if (it.fill) s.push(`${rgb(it.fill)} rg`)
        if (it.stroke) s.push(`${rgb(it.stroke)} RG ${n(it.width!)} w [${(it.dash ?? []).map(n).join(' ')}] 0 d`)
        for (const { p, closed } of it.subs) {
          let d = `${n(p[0])} ${n(p[1])} m`
          for (let k = 2; k < p.length; k += 2) d += ` ${n(p[k])} ${n(p[k + 1])} l`
          s.push(closed ? d + ' h' : d)
        }
        s.push(it.fill && it.stroke ? 'B*' : it.fill ? 'f*' : 'S')
      } else {
        const f = it.h / CAP
        const show = `/${it.bold ? 'F2' : 'F1'} ${n(f)} Tf 1 0 0 -1 ${n(it.left ? it.x : it.x - width(it) / 2)} ${n(it.y + it.h / 2)} Tm (${it.text}) Tj ET`
        if (it.halo) s.push(`${rgb(it.halo)} RG ${n(it.h * HALO)} w [] 0 d BT 1 Tr ${show}`)
        s.push(`BT 0 Tr ${rgb(it.color)} rg ${show}`)
      }
    }
    const body = s.join('\n')
    obj(kids[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(pg.w * PT)} ${n(pg.h * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${kids[i] + 1} 0 R >>`)
    obj(kids[i] + 1, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`)
  })
  const xref = size, total = offsets.length
  put(`xref\n0 ${total}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new TextEncoder().encode(chunks.join(''))
}

let table: Uint32Array | null = null
function crc32(d: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
  let c = ~0
  for (let i = 0; i < d.length; i++) c = table[(c ^ d[i]) & 255] ^ (c >>> 8)
  return ~c >>> 0
}

/** Several files in one uncompressed ZIP. */
export function toZip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = []
  let at = 0
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data)
    const head = (sig: number, extra: number) => {
      const b = new DataView(new ArrayBuffer(extra)), o = sig === 0x04034b50 ? 4 : 6
      b.setUint32(0, sig, true)
      if (o === 6) b.setUint16(4, 20, true)
      b.setUint16(o, 20, true); b.setUint16(o + 2, 0x0800, true) // UTF-8 names
      b.setUint16(o + 8, 0x21, true) // 1980-01-01
      b.setUint32(o + 10, crc, true); b.setUint32(o + 14, f.data.length, true); b.setUint32(o + 18, f.data.length, true); b.setUint16(o + 22, name.length, true)
      return b
    }
    const local = head(0x04034b50, 30), dir = head(0x02014b50, 46)
    dir.setUint32(42, at, true)
    parts.push(new Uint8Array(local.buffer), name, f.data)
    central.push(new Uint8Array(dir.buffer), name)
    at += 30 + name.length + f.data.length
  }
  const dirSize = central.reduce((s, c) => s + c.length, 0), end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, dirSize, true); end.setUint32(16, at, true)
  const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(at + dirSize + 22)
  let o = 0
  for (const p of all) { out.set(p, o); o += p.length }
  return out
}

/** Read a ZIP, also one that was unpacked and packed again with another program. */
export async function fromZip(zip: Uint8Array): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength), bad = () => new Error('This project file is incomplete or damaged.')
  let end = zip.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw bad()
  const out = new Map<string, Uint8Array<ArrayBuffer>>()
  try {
    let at = v.getUint32(end + 16, true)
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw bad()
      const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), size = v.getUint32(at + 20, true), names = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true)
      const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + names)), from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
      if (from + size > zip.length) throw bad()
      let data = zip.slice(from, from + size)
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
      else if (method) throw bad()
      if (crc32(data) !== crc) throw bad()
      out.set(name, data)
      at += 46 + names + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    }
  } catch { throw bad() }
  return out
}
