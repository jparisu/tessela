import { describe, expect, it } from 'vitest'
import { adjuster } from '../src/engine/adjust'
import { artPixels, boundsOf, contains, cropOf, toOriginal } from '../src/engine/geometry'
import { prepare } from '../src/engine/prepare'
import type { Params } from '../src/engine/types'
import { image, noisy, params } from './helpers'

const flat = image(20, 20, (x) => [60 + x * 5, 80 + x * 5, 70 + x * 5])
const pixel = (p: Partial<Params>, c: [number, number, number], src = flat) => { const v = [...c]; adjuster(params(p), src)(v); return v.map((x) => Math.min(255, Math.max(0, x))) }
const LIGHT: Partial<Params>[] = [{ shadows: 100 }, { shadows: -100 }, { highlights: 100 }, { highlights: -100 }, { midtones: 100 }, { midtones: -100 }, { shadows: 100, highlights: -100 }, { shadows: -100, highlights: 100 }]

describe('light and colour', () => {
  it('leaves the image alone when nothing is set', () => expect(pixel({}, [12, 130, 250])).toEqual([12, 130, 250]))
  it.each(LIGHT)('keeps darker darker than lighter with %o, and black and white in place', (p) => {
    let last = -1
    for (let v = 0; v <= 255; v++) { const [r] = pixel(p, [v, v, v]); expect(r).toBeGreaterThanOrEqual(last - 1e-6); last = r }
    expect(pixel(p, [0, 0, 0])[0]).toBeCloseTo(0, 3); expect(pixel(p, [255, 255, 255])[0]).toBeCloseTo(255, 3)
  })
  it('shadows change dark parts and highlights light ones', () => {
    const by = (p: Partial<Params>, v: number) => Math.abs(pixel(p, [v, v, v])[0] - v)
    expect(by({ shadows: 60 }, 60)).toBeGreaterThan(3 * by({ shadows: 60 }, 200))
    expect(by({ highlights: 60 }, 200)).toBeGreaterThan(3 * by({ highlights: 60 }, 60))
  })
  it('automatic levels use the whole range', () => {
    expect(pixel({ autoLevels: true }, [73, 73, 73])[1]).toBeLessThan(10)
    expect(pixel({ autoLevels: true }, [167, 167, 167])[1]).toBeGreaterThan(245)
  })
  it('hue, vibrance and saturation keep greys grey', () => {
    for (const p of [{ hue: 120 }, { vibrance: 100 }, { saturation: 80 }]) { const [r, g, b] = pixel(p, [120, 120, 120]); expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(2); expect(r).toBeCloseTo(120, -1) }
  })
  it('vibrance favours dull colours', () => {
    const spread = (c: number[]) => Math.max(...c) - Math.min(...c), gain = (c: [number, number, number]) => spread(pixel({ vibrance: 60 }, c)) / spread(c)
    expect(gain([130, 120, 110])).toBeGreaterThan(gain([200, 80, 40]) + 0.1)
  })
  it('warmth, effects and negative do what they say', () => {
    const [r, , b] = pixel({ warmth: 50 }, [100, 100, 100]); expect(r).toBeGreaterThan(100); expect(b).toBeLessThan(100)
    expect(new Set(pixel({ effect: 'grey' }, [200, 50, 90])).size).toBe(1)
    expect(pixel({ effect: 'invert' }, [255, 0, 100])).toEqual([0, 255, 155])
  })
  it('softening smooths, sharpening does the opposite, and a plain image stays as it is', () => {
    const rough = (sharpness: number) => { const { data, width: w } = prepare(noisy(), params({ sharpness })); let s = 0; for (let i = 0; i < data.length - 4; i += 4) if ((i / 4) % w < w - 1) s += Math.abs(data[i] - data[i + 4]); return s }
    expect(rough(-60)).toBeLessThan(0.6 * rough(0)); expect(rough(60)).toBeGreaterThan(1.2 * rough(0))
    const plain = image(60, 60, () => [90, 140, 200])
    for (const sharpness of [100, -100]) expect(prepare(plain, params({ sharpness })).data).toEqual(prepare(plain, params()).data)
  })
})

describe('straighten and resize', () => {
  it('never shows anything beyond the image', () => {
    for (const angle of [-45, -10, 0.5, 30, 45]) for (const aspect of [0.4, 1, 2.2]) for (const crop of [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.6, y: 0, w: 0.4, h: 0.5 }, { x: 0.3, y: 0.3, w: 0.3, h: 0.3 }]) for (const rotate of [0, 90] as const) {
      const p = params({ angle, aspect, crop, rotate })
      for (const corner of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) for (const v of toOriginal(p, [...corner])) { expect(v).toBeGreaterThan(-1e-9); expect(v).toBeLessThan(1 + 1e-9) }
      const c = cropOf(p)
      expect((c.w / c.h) / (crop.w / crop.h)).toBeCloseTo(1, 6)
      expect(contains({ x: 0, y: 0, w: 1, h: 1 }, boundsOf(p))).toBe(true)
    }
  })
  it('a small turn of a small crop costs nothing', () => expect(cropOf(params({ angle: 5, aspect: 1.5, crop: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } }))).toEqual({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }))
  it('gives the pixels asked for', () => {
    expect(artPixels(params(), 1600, 900)).toEqual({ w: 1600, h: 900 })
    expect(artPixels(params({ resize: 50 }), 1600, 900)).toEqual({ w: 800, h: 450 })
    expect(artPixels(params({ stretch: 150 }), 1000, 800)).toEqual({ w: 1500, h: 800 })
    expect(artPixels(params({ rotate: 90, stretch: 200 }), 1000, 800)).toEqual({ w: 1600, h: 1000 })
  })
})
