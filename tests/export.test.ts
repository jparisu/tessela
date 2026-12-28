import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { layout } from '../src/engine/paper'
import { placeLabels } from '../src/engine/labels'
import { edgeDistance } from '../src/engine/regions'
import { Pipeline } from '../src/engine/pipeline'
import { buildPages } from '../src/export/scene'
import { toPdf, toSvg, toZip } from '../src/export/writers'
import { noisy, params, project, quadrants, run } from './helpers'

const r = run(quadrants(), project())
const text = (p = params()) => buildPages(r, p).pages[0].items.filter((i) => i.t === 'text')

describe('pages', () => {
  it('keeps artwork and legend inside the margins on every paper', () => {
    for (const paper of ['a2', 'a3', 'a4', 'a6', 'p10', 'letter', 'p20s']) for (const n of [5, 60]) {
      const p = params({ paper }), L = layout(p, 300, 200, n)
      expect(L.x).toBeGreaterThanOrEqual(p.margin - 1e-6)
      expect(L.y).toBeGreaterThanOrEqual(p.margin - 1e-6)
      expect(L.legend.y).toBeLessThanOrEqual(L.pageH - p.margin)
    }
  })
  it('hides numbers when asked, but keeps the legend', () => {
    expect(text().length).toBeGreaterThan(r.palette.length)
    expect(text(params({ numbers: false })).length).toBe(r.palette.length)
    expect(text(params({ numbers: false, legend: 'none' })).length).toBe(0)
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
