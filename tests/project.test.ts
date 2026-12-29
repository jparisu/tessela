import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Pipeline } from '../src/engine/pipeline'
import { readParams, readProject, VERSION, versionOf, type SavedProject } from '../src/engine/project'
import { DEFAULTS } from '../src/engine/schema'
import { sampleRegion } from '../src/engine/samples'
import { fromZip, toZip } from '../src/export/writers'
import { isProject, packProject, unpackProject } from '../src/ui/projects'
import { area, box, noisy, paint, project, regionAt } from './helpers'

const pl = new Pipeline()
pl.setImage(noisy())

/** A project that uses everything */
function full(): SavedProject {
  const crop = { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }
  const p = project({ detail: 60, crop, rotate: 90, flipH: true, lockedColors: ['#aa3311'] })
  const r = pl.run(p), at = sampleRegion(r, regionAt(r, 0.8, 0.8), p.params), other = sampleRegion(r, regionAt(r, 0.2, 0.8), p.params)
  const a = area(box(0.2, 0.2, 0.5, 0.5), 'none')
  p.areas = [{ ...a, frozen: pl.freeze({ ...p, areas: [a] }, { area: 'a' }, 'ice')! }, area([], 'detail', { id: 'rest', covers: 'rest', level: 30 }), area(box(0.6, 0.1, 0.9, 0.4), 'detail', { id: 'b', level: 80, outline: true })]
  p.strokes = [{ points: [[0.5, 0.5], [0.6, 0.6]], radius: 0.05, level: 90 }, { points: [[0.6, 0.6]], radius: 0.02, level: null }]
  p.edits = [{ id: 'r', kind: 'region', at, color: '#123456', snap: false }, { id: 'm', kind: 'merge', into: at, from: other }, { id: 's', kind: 'split', at: other, line: [[0, 0.5], [1, 0.5]] }, { id: 'p', kind: 'palette', from: r.palette[0].hex, to: '#ffeedd' }, { id: 'd', kind: 'remove', color: r.palette[1].hex }]
  return { app: 'tessela', version: VERSION, saved: '2026-12-28T00:00:00.000Z', image: { name: 'Café "1"', file: 'image.png', type: 'image/png', width: 240, height: 160 }, project: p, result: pl.freeze(p, 'all', 'saved')! }
}
const saved = full(), copy = (): any => structuredClone(saved)

describe('project files', () => {
  it('come back exactly as they were, with the image untouched', async () => {
    const bytes = new Uint8Array(5000).map((_, i) => i * 7), file = await packProject(saved, new Blob([bytes]))
    const back = await unpackProject(file)
    expect(back.saved).toEqual(saved)
    expect(new Uint8Array(await back.image.arrayBuffer())).toEqual(bytes)
    expect(back.image.type).toBe('image/png')
  })
  it('keep what belongs to the step-by-step way', () => {
    const p = { ...project(), flow: 'steps' as const }, whole = { ...area([], 'none', { id: 'w' }), covers: 'all' as const, frozen: pl.freeze(p, 'all', 'iw', 'regions')! }
    p.areas = [whole, area(box(0.1, 0.1, 0.5, 0.5), 'none', { id: 'c', colors: 4 })]
    const again = readProject(JSON.parse(JSON.stringify({ ...saved, version: 2, project: p }))).project
    expect(again).toEqual(p)
    expect(paint(pl.run(again))).toEqual(paint(pl.run(p)))
    expect([versionOf(p), versionOf(project())]).toEqual([2, 1])
    for (const broken of [{ ...whole, frozen: { ...whole.frozen, keeps: 'x' } }, { ...whole, covers: 'x' }, { ...whole, colors: 'x' }]) expect(() => readProject({ ...saved, project: { ...p, areas: [broken] } })).toThrow('damaged')
  })
  it('give the same picture in another session', () => {
    const fresh = new Pipeline(); fresh.setImage(noisy())
    const again = readProject(JSON.parse(JSON.stringify(saved))).project
    const a = pl.run(saved.project), b = fresh.run(again)
    expect(b.regionMap).toEqual(a.regionMap)
    expect(b.palette).toEqual(a.palette)
    expect(paint(b)).toEqual(paint(a))
    const now = fresh.freeze(again, 'all', 'x')!
    expect([now.runs, now.colors]).toEqual([saved.result!.runs, saved.result!.colors])
  })
  it('can be kept as they were when the app has changed since', () => {
    // As if a later version converted differently: other settings, with the saved result on top
    const before = pl.run(saved.project), p = { ...saved.project, params: { ...saved.project.params, detail: 20 } }
    const after = pl.run({ ...p, areas: [area([], 'none', { covers: 'rest', frozen: saved.result! })] })
    expect(paint(after)).toEqual(paint(before))
    expect(after.issues).toEqual([])
  })
  it('are recognised by name or content', async () => {
    const file = await packProject(saved, new Blob([new Uint8Array(9)]))
    expect(await isProject(new File([file], 'renamed.zip'))).toBe(true)
    expect(await isProject(new File(['x'], 'a.TESSELA'))).toBe(true)
    expect(await isProject(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png'))).toBe(false)
  })
  it('also open after being packed again by another program', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tessela-'))
    writeFileSync(join(dir, 'in.zip'), new Uint8Array(await (await packProject(saved, new Blob([new Uint8Array(4000)]))).arrayBuffer()))
    execFileSync('python3', ['-I', '-c', 'import sys,zipfile\na=zipfile.ZipFile(sys.argv[1]);b=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\nfor n in a.namelist(): b.writestr(n,a.read(n))\nb.close()', join(dir, 'in.zip'), join(dir, 'out.zip')])
    expect((await unpackProject(new Blob([readFileSync(join(dir, 'out.zip'))]))).saved).toEqual(saved)
  })
  it('say so when they are damaged', async () => {
    const zip = new Uint8Array(await (await packProject(saved, new Blob([new Uint8Array(900)]))).arrayBuffer())
    await expect(fromZip(zip.slice(0, zip.length - 100))).rejects.toThrow('damaged')
    await expect(fromZip(new Uint8Array(3))).rejects.toThrow('damaged')
    const flipped = zip.slice(); flipped[200] ^= 255
    await expect(fromZip(flipped)).rejects.toThrow('damaged')
    await expect(unpackProject(new Blob([toZip([{ name: 'a.txt', data: new Uint8Array(3) }])]))).rejects.toThrow('not a Tessela project')
    await expect(unpackProject(new Blob([toZip([{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(saved)) }])]))).rejects.toThrow('picture is missing')
  })
})

describe('reading a project', () => {
  it('refuses another app, and a newer version', () => {
    expect(() => readProject({ app: 'other' })).toThrow('not a Tessela project')
    expect(() => readProject({ ...copy(), version: VERSION + 1 })).toThrow('newer version')
  })
  const bad: [string, (s: any) => void][] = [
    ['a colour that is code', (s) => { s.project.edits[0].color = '"/><script>' }],
    ['a frozen colour that is code', (s) => { s.project.areas[0].frozen.colors[0].hex = 'red" onload="x' }],
    ['a region without a colour', (s) => { s.project.areas[0].frozen.colors = s.project.areas[0].frozen.colors.slice(0, 1) }],
    ['a map of the wrong size', (s) => { s.project.areas[0].frozen.w += 1 }],
    ['an enormous map', (s) => { s.result.w = 1e6 }],
    ['a point that is not a number', (s) => { s.project.strokes[0].points[0][0] = null }],
    ['an unknown kind of change', (s) => { s.project.edits[0].kind = 'other' }],
    ['a crop outside the image', (s) => { s.project.params.crop.x = 0.5 }],
    ['an unknown paper', (s) => { s.project.params.basis.paper = 'constructor' }],
    ['no areas', (s) => { delete s.project.areas }],
    ['an odd image type', (s) => { s.image.type = 'text/html' }],
  ]
  it.each(bad)('refuses %s', (_, harm) => { const s = copy(); harm(s); expect(() => readProject(s)).toThrow('damaged') })
  it('replaces settings it does not understand by their defaults, and drops unknown ones', () => {
    const p = readParams({ ...DEFAULTS, detail: 1e9, smoothing: 'much', paper: 'papyrus', background: 'url(x)', extra: 1, style: 'other' }) as any
    expect(p.detail).toBe(100)
    expect([p.smoothing, p.paper, p.style]).toEqual([DEFAULTS.smoothing, DEFAULTS.paper, DEFAULTS.style])
    expect(p.extra).toBeUndefined()
    expect(readParams(JSON.parse(JSON.stringify(DEFAULTS)))).toEqual(DEFAULTS)
  })
})
