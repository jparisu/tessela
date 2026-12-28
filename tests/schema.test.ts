import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { baseline, DEFAULTS, FIELDS, isChanged, levelParams, SECTIONS, STYLES, styleParams } from '../src/engine/schema'
import { SETTINGS } from '../src/samples/settings'

describe('settings', () => {
  it('Standard is exactly the defaults', () => expect(styleParams('standard')).toEqual(DEFAULTS))
  it('a fresh style counts as unchanged, at any detail level', () => {
    for (const s of STYLES) for (const level of [0, 37, 50, 100]) {
      const p = { ...styleParams(s.id), level, ...levelParams(level) }
      expect(FIELDS.filter((f) => f.key !== 'level' && isChanged(p, f.key))).toEqual([])
    }
  })
  it('a changed setting is noticed, and its baseline follows the level', () => {
    const p = { ...DEFAULTS, minArea: 99 }
    expect(isChanged(p, 'minArea')).toBe(true)
    expect(baseline(p).minArea).toBe(16)
  })
  it('more detail always means smaller limits and more regions, inside every slider range', () => {
    for (let l = 1; l <= 100; l++) {
      const a = levelParams(l - 1), b = levelParams(l)
      expect(b.detail).toBeGreaterThanOrEqual(a.detail)
      expect(b.minArea).toBeLessThanOrEqual(a.minArea)
      for (const f of FIELDS) if (f.key in b) { const v = b[f.key as 'detail']; expect(v).toBeGreaterThanOrEqual(f.min!); expect(v).toBeLessThanOrEqual(f.max!) }
    }
  })
  it('every sample has settings that exist and are within range', () => {
    const files = readdirSync('src/samples').map((f) => f.replace(/\.\w+$/, ''))
    for (const [name, s] of Object.entries(SETTINGS)) {
      expect(files).toContain(name)
      for (const [k, v] of Object.entries(s)) { const f = FIELDS.find((x) => x.key === k)!; expect(v).toBeGreaterThanOrEqual(f.min!); expect(v).toBeLessThanOrEqual(f.max!) }
    }
  })
  it('every setting has help and a section', () => {
    for (const f of FIELDS) { expect(f.help).toBeTruthy(); expect(SECTIONS.some((s) => s.id === f.section)).toBe(true) }
  })
})
