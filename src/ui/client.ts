import type { Reply, Request } from '../engine/worker'
import type { RGBA } from '../engine/prepare'
import { SETTINGS } from '../samples/settings'

type Body = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never

/** Promise wrapper around the engine's worker. */
export class Engine {
  private worker = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' })
  private next = 1
  private waiting = new Map<number, { ok: (r: Extract<Reply, { ok: true }>) => void; fail: (e: Error) => void }>()

  constructor() {
    this.worker.onmessage = (e: MessageEvent<Reply>) => {
      const w = this.waiting.get(e.data.id)
      this.waiting.delete(e.data.id)
      if (e.data.ok) w?.ok(e.data)
      else w?.fail(new Error(e.data.error))
    }
    this.worker.onerror = (e) => {
      for (const w of this.waiting.values()) w.fail(new Error(e.message || 'The converter stopped unexpectedly. Reload the page.'))
      this.waiting.clear()
    }
  }
  send(body: Body): Promise<Extract<Reply, { ok: true }>> {
    const id = this.next++
    return new Promise((ok, fail) => {
      this.waiting.set(id, { ok, fail })
      this.worker.postMessage({ ...body, id })
    })
  }
}

/** Longest side kept from an upload. Enough for the largest working size, small enough for phones. */
const MAX_SOURCE = 2600

/** `original` is the size of the file itself, which the working copy may be smaller than. */
export async function readImage(file: Blob | HTMLImageElement | HTMLCanvasElement): Promise<{ rgba: RGBA; original: { width: number; height: number } }> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file) } catch { throw new Error('This file could not be opened as an image. Try a JPG, PNG or WebP.') }
  const original = { width: bmp.width, height: bmp.height }
  const k = Math.min(1, MAX_SOURCE / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const d = ctx.getImageData(0, 0, c.width, c.height)
  return { rgba: { width: d.width, height: d.height, data: d.data }, original }
}

export function toCanvas(img: RGBA): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  c.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0)
  return c
}

/** Everything in src/samples, titled by file name: "02-red-fox.jpg" is "Red fox". `settings` are those that suit it. */
export const SAMPLES = Object.entries(import.meta.glob<string>('../samples/*.{jpg,jpeg,png,webp}', { eager: true, query: '?url', import: 'default' }))
  .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
  .map(([path, url]) => { const file = path.replace(/^.*\/|\.\w+$/g, ''), t = file.replace(/^\d+[-_ ]*/, '').replace(/[-_]+/g, ' '); return { url, settings: SETTINGS[file] ?? {}, name: t.charAt(0).toUpperCase() + t.slice(1) } })
export async function loadSample(url: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = url
  try { await img.decode() } catch { throw new Error('This sample could not be loaded. Check your connection and try again.') }
  return img
}

/** A drawn scene, so the app can be tried without a photo at hand. */
export function drawnSample(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 1200; c.height = 900
  const x = c.getContext('2d')!
  const grad = (y0: number, y1: number, a: string, b: string) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g }
  const shape = (fill: string | CanvasGradient, draw: () => void) => { x.fillStyle = fill; x.beginPath(); draw(); x.fill() }
  shape(grad(0, 620, '#5aa9d6', '#fbe3b8'), () => x.rect(0, 0, 1200, 900))
  shape('#ffd35c', () => x.arc(930, 330, 78, 0, 7))
  const hill = (fill: string | CanvasGradient, y: number, a: number, b: number, p: number) => shape(fill, () => { x.moveTo(0, 900); for (let i = 0; i <= 1200; i += 8) x.lineTo(i, y + a * Math.sin(i / b + p) + (a / 3) * Math.sin(i / (b / 2.7) + p * 2)); x.lineTo(1200, 900) })
  hill('#8a9fc4', 520, 60, 150, 1); hill('#5f7fa8', 585, 45, 190, 3.2)
  hill('#7fb069', 670, 35, 230, 0.4); hill('#4c8c4a', 745, 30, 170, 2.2)
  shape('#3aa6b9', () => { x.moveTo(420, 900); x.bezierCurveTo(520, 820, 760, 830, 640, 770); x.bezierCurveTo(760, 800, 900, 830, 760, 900) })
  for (const [tx, ty, s] of [[110, 770, 1], [210, 800, 1.25], [1040, 780, 1.2], [1130, 760, 0.9], [330, 760, 0.7]]) {
    shape('#6b4428', () => x.rect(tx - 7 * s, ty, 14 * s, 60 * s))
    shape('#2f6b3c', () => { x.moveTo(tx, ty - 130 * s); x.lineTo(tx + 52 * s, ty + 12 * s); x.lineTo(tx - 52 * s, ty + 12 * s) })
  }
  shape('#c9573f', () => x.rect(850, 690, 110, 76)); shape('#7b2f2a', () => { x.moveTo(835, 692); x.lineTo(905, 640); x.lineTo(975, 692) })
  shape('#f7efd2', () => { x.rect(868, 710, 24, 24); x.rect(918, 710, 24, 24) })
  const bx = 470, by = 270, r = 170
  const gore = (w: number) => { x.moveTo(bx, by - r); x.bezierCurveTo(bx + w * 1.34, by - r, bx + w * 1.2, by + r * 0.55, bx + w * 0.25, by + r * 1.2); x.lineTo(bx - w * 0.25, by + r * 1.2); x.bezierCurveTo(bx - w * 1.2, by + r * 0.55, bx - w * 1.34, by - r, bx, by - r) }
  ;[['#d8412f', 170], ['#f6b73c', 122], ['#f4efe2', 72], ['#1f6f8b', 28]].forEach(([f, w]) => shape(f as string, () => gore(w as number)))
  x.strokeStyle = '#5b3a21'; x.lineWidth = 5
  for (const s of [-1, 1]) { x.beginPath(); x.moveTo(bx + s * 36, by + r * 1.2); x.lineTo(bx + s * 28, by + r * 1.55); x.stroke() }
  shape('#8b5a2b', () => x.roundRect(bx - 34, by + r * 1.55, 68, 52, 8))
  return c
}
