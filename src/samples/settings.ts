import type { Params } from '../engine/types'

/** Settings that suit each sample, by file name without its extension. Anything left out follows the Standard style. */
export const SETTINGS: Record<string, Partial<Params>> = {
  // Many close browns: allow similar colours, and lift the shadows so that jacket, backpack and hair stay apart
  '01-colosseum': {
    brightness: 8, contrast: -8, saturation: 20, resolution: 1300, detail: 74, smoothing: 40, minWidth: 2.4,
    maxColors: 24, minColorDistance: 4, distinctive: 50,
  },
  // Small bright things matter here: snow, clouds and flowers
  '02-mountain-lake': {
    brightness: 10, contrast: 10, saturation: 20, resolution: 1300, detail: 74, minWidth: 2.3,
    maxColors: 24, minColorDistance: 5, distinctive: 80,
  },
}
