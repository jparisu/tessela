import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { layout } from '../src/engine/paper'
import { placeLabels } from '../src/engine/labels'
import { edgeDistance } from '../src/engine/regions'
import { Pipeline } from '../src/engine/pipeline'
import { artPixels } from '../src/engine/geometry'
import { buildPack, buildPages, PACK } from '../src/export/scene'
import { pngSize, toPdf, toSvg, toZip } from '../src/export/writers'
import { noisy, params, project, quadrants, run } from './helpers'

const r = run(quadrants(), project())
const text = (p = params()) => buildPages(r, p).pages[0].items.filter((i) => i.t === 'text')

describe('pages', () => {
  it('keeps artwork and legend inside the margins on every paper', () => {
    for (const paper of ['a2', 'a3', 'a4', 'a6', 'p10', 'letter', 'p20s']) for (const n of [5, 60]) {
      const p = params({ paper, legend: 'bottom' }), L = layout(p, 300, 200, n)
      expect(L.x).toBeGreaterThanOrEqual(p.margin - 1e-6)
      expect(L.y).toBeGreaterThanOrEqual(p.margin - 1e-6)
      expect(L.legend.y).toBeLessThanOrEqual(L.pageH - p.margin)
    }
  })
  it('hides numbers when asked, but keeps the legend', () => {
    expect(text(params({ legend: 'bottom' })).length).toBeGreaterThan(r.palette.length)
    expect(text(params({ numbers: false, legend: 'bottom' })).length).toBe(r.palette.length)
    expect(text(params({ numbers: false, legend: 'none' })).length).toBe(0)
  })
  it('by default gives exactly the size of the source image, whatever its size, crop or rotation', () => {
    for (const [width, height] of [[1200, 900], [4032, 3024], [333, 1001], [5000, 701]]) for (const v of [{}, { rotate: 90 as const }, { crop: { x: 0.1, y: 0, w: 0.37, h: 0.9 } }]) {
      const p = params(v), a = artPixels(p, width, height), { pages, layout: L } = buildPages(r, p, { width, height })
      expect(pages.length).toBe(1)
      expect(pngSize(pages[0], p)).toEqual(a)
      expect(toSvg(pages[0])).toContain(`width="${a.w}" height="${a.h}"`)
      expect([L.x, L.y, L.w, L.h]).toEqual([0, 0, L.pageW, L.pageH])
      expect(pngSize(pages[0], { ...p, pngScale: 2 })).toEqual({ w: 2 * a.w, h: 2 * a.h })
    }
    expect(artPixels(params({ rotate: 90 }), 1200, 900)).toEqual({ w: 900, h: 1200 })
  })
  it('a legend below adds height and leaves the picture alone', () => {
    const src = { width: 1200, height: 1200 }, p = params({ legend: 'bottom' })
    const plain = buildPages(r, params(), src), a = buildPages(r, p, src), size = pngSize(a.pages[0], p)
    expect(size.w).toBe(1200)
    expect(size.h).toBeGreaterThan(1200)
    expect((a.layout.h * size.h) / a.pages[0].h).toBeCloseTo(1200, 6)
    expect([a.layout.x, a.layout.y, a.layout.w, a.layout.h]).toEqual([plain.layout.x, plain.layout.y, plain.layout.w, plain.layout.h])
    expect(run(quadrants(), project({ legend: 'bottom' })).regions.length).toBe(r.regions.length)
    for (const n of [1, 14, 60]) for (const [W, H] of [[300, 200], [60, 1000]]) {
      const L = layout(p, W, H, n)
      expect(L.legend.y + Math.ceil(n / L.legend.cols) * L.legend.row).toBeLessThanOrEqual(L.pageH)
    }
  })
  it('can put the legend on a page of its own', () => {
    for (const paper of ['image', 'a4']) {
      const { pages } = buildPages(r, params({ legend: 'page', paper }), { width: 1200, height: 1200 })
      expect(pages.length).toBe(2)
      expect(pages[1].items.filter((i) => i.t === 'path').length).toBe(r.palette.length + 1)
      expect([pages[1].w, pages[1].h]).toEqual([pages[0].w, pages[0].h])
    }
  })
  it('can leave out the lines and the frame', () => {
    const strokes = (p: ReturnType<typeof params>) => buildPages(r, p).pages[0].items.filter((i) => i.t === 'path' && i.stroke === p.lineColor).length
    expect(strokes(params())).toBe(2)
    expect(strokes(params({ lines: false }))).toBe(0)
  })
  it('uses the chosen line and number styles', () => {
    const svg = toSvg(buildPages(r, params({ lineColor: '#123456', lineWidth: 0.7, numberColor: '#654321', numberBold: true })).pages[0])
    expect(svg).toContain('stroke="#123456" stroke-width="0.7"')
    expect(svg).toMatch(/font-weight="700" fill="#654321"/)
  })
  it('keeps the chosen number colour on coloured regions, adding an edge only where needed', () => {
    const nums = buildPages(r, params({ fill: 'full', numberColor: '#ff0000' })).pages[0].items.filter((i) => i.t === 'text' && i.region !== undefined)
    expect(nums.every((i) => i.t === 'text' && i.color === '#ff0000')).toBe(true)
    expect(nums.some((i) => i.t === 'text' && i.halo)).toBe(true)
    expect(nums.some((i) => i.t === 'text' && !i.halo)).toBe(true)
  })
  it('a version on other paper keeps the same regions', () => {
    const pl = new Pipeline(), main = project({ minArea: 40 })
    pl.setImage(noisy())
    const a = pl.run(main), b = pl.run({ ...main, params: { ...main.params, paper: 'p10' } }, main.params)
    expect(b.regions.length).toBe(a.regions.length)
  })
})

describe('advanced download', () => {
  const src = { width: 1200, height: 1200 }
  // Whatever the page on screen looks like, the four pages are the same
  for (const over of [{}, { lines: false, numbers: false, fill: 'tint' as const, legend: 'bottom' as const }, { paper: 'a5', margin: 12 }]) it(`has the four pages with ${JSON.stringify(over)}`, () => {
    const p = params(over), pages = buildPack(r, p, src), texts = pages.map((g) => g.items.filter((i) => i.t === 'text'))
    const lines = pages.map((g) => g.items.some((i) => i.t === 'path' && i.stroke === p.lineColor)), filled = pages.map((g) => g.items.filter((i) => i.t === 'path' && i.fill && i.fill !== '#ffffff').length > 0)
    expect(pages.length).toBe(PACK.length)
    expect(lines).toEqual([false, true, true, false])
    expect(texts.map((t) => t.length > 0)).toEqual([false, false, true, true])
    expect(filled).toEqual([true, false, false, true])
    expect(new Set(pages.map((g) => `${g.w} ${g.h}`)).size).toBe(1)
  })
  it('lists every colour with its RGB values, inside the page, for any page and number of colours', () => {
    const shades = (n: number) => ({ ...r, palette: Array.from({ length: n }, (_, i) => ({ ...r.palette[0], hex: '#' + (i * 70001 + 255).toString(16).padStart(6, '0') })) })
    for (const n of [1, 14, 60]) for (const [width, height] of [[1200, 1200], [3000, 500], [90, 60]]) {
      const page = buildPack({ ...shades(n), regions: [], arcs: [], labels: [], width, height }, params(), { width, height })[3]
      const t = page.items.filter((i) => i.t === 'text').map((i) => ({ ...i, right: i.x + (i.text.length * 0.556 * i.h) / 0.716 }))
      expect(t.filter((i) => i.text.startsWith('RGB ')).length).toBe(n)
      expect(t.map((i) => i.text)).toContain('RGB 0, 0, 255')
      for (const i of t) { expect(i.right).toBeLessThanOrEqual(page.w); expect(i.y + i.h / 2).toBeLessThanOrEqual(page.h) }
      const size = pngSize(page, params())
      if (n < 60) expect((Math.min(...t.map((i) => i.h)) * size.w) / page.w).toBeGreaterThan(10)
    }
  })
})

describe('numbers', () => {
  it('puts one in each part of a region joined by a thin bridge', () => {
    // Two 40 px squares joined by a 4 px neck
    const W = 140, H = 60, map = Int32Array.from({ length: W * H }, (_, i) => {
      const x = i % W, y = Math.floor(i / W)
      return (y >= 10 && y < 50 && ((x >= 10 && x < 50) || (x >= 90 && x < 130))) || (y >= 28 && y < 32 && x >= 10 && x < 130) ? 1 : 0
    })
    const place = (bridge: number) => placeLabels(map, edgeDistance(map, W, H), W, H, [0, 1], 2, { size: 8, min: 4, repeat: 0, bridge, tiny: 'hide' }).labels.filter((l) => l.region === 1)
    expect(place(8).length).toBe(2)
    expect(place(0).length).toBe(1)
  })
})

describe('repeated numbers', () => {
  it('go into open areas, not into narrow parts', () => {
    // A big square with a long tail that is only just wide enough for the smallest number
    const W = 400, H = 120, map = Int32Array.from({ length: W * H }, (_, i) => { const x = i % W, y = Math.floor(i / W); return (x < 110 && y < 110) || (y >= 40 && y < 54 && x < 380) ? 1 : 0 })
    const at = (repeat: number) => placeLabels(map, edgeDistance(map, W, H), W, H, [0, 1], 2, { size: 20, min: 6, repeat, bridge: 0, tiny: 'hide' }).labels.filter((l) => l.region === 1)
    expect(at(60).length).toBeGreaterThan(1)
    expect(at(60).every((l) => l.x < 110)).toBe(true)
  })
})

describe('files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tessela-'))
  it('writes a PDF whose cross-reference table is correct', () => {
    const pdf = new TextDecoder().decode(toPdf(buildPages(r, params({ legend: 'page' })).pages))
    const start = +/startxref\n(\d+)/.exec(pdf)![1]
    expect(pdf.slice(start, start + 4)).toBe('xref')
    const offsets = [...pdf.slice(start).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1])
    offsets.forEach((o, i) => expect(pdf.slice(o, o + 8)).toContain(`${i + 1} 0 obj`))
    expect(pdf).toContain('/Count 2')
  })
  it('writes a ZIP that standard tools accept', () => {
    const f = join(dir, 'a.zip')
    writeFileSync(f, toZip([{ name: 'one.txt', data: new TextEncoder().encode('hello') }, { name: 'dós.txt', data: new Uint8Array([1, 2, 3]) }]))
    const out = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),z.namelist(),z.read("one.txt"))', f]).toString()
    expect(out.trim()).toBe("None ['one.txt', 'dós.txt'] b'hello'")
  })
})
