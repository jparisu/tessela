import { PAPERS } from './paper'
import type { Params } from './types'

export const DEFAULTS: Params = {
  rotate: 0, flipH: false, flipV: false, crop: { x: 0, y: 0, w: 1, h: 1 }, brightness: 0, contrast: 0, saturation: 0, resolution: 1000,
  method: 'edges', detail: 55, smoothing: 35, edgeScale: 1, smallShapes: 60, minArea: 16, minWidth: 2.5, trimThin: 45,
  maxColors: 14, minColorDistance: 8, distinctive: 60, colorMode: 'auto', lockedColors: [],
  lineColor: '#4a4a4a', lineWidth: 0.25, lineStyle: 'solid', outlineSmooth: 45, frame: true,
  numbers: true, numberColor: '#5c5c5c', numberSize: 2.8, numberMin: 1.4, numberBold: false, numberRepeat: 55, numberBridge: 2.5, tinyRegions: 'leader',
  fill: 'none', tint: 25, paper: 'a4', paperW: 210, paperH: 297, orientation: 'auto', margin: 10, legend: 'bottom', dpi: 300,
}

export const PRESETS: { id: string; name: string; hint: string; params: Partial<Params> }[] = [
  { id: 'kids', name: 'Kids', hint: 'Big shapes, few colours, thick lines', params: { detail: 28, smoothing: 55, maxColors: 8, minColorDistance: 10, minArea: 110, minWidth: 7, trimThin: 55, outlineSmooth: 75, lineWidth: 0.6, numberSize: 5, numberMin: 2.8, numberRepeat: 80, numberBridge: 5, smallShapes: 50 } },
  { id: 'standard', name: 'Standard', hint: 'Balanced, comfortable with pencils', params: {} },
  { id: 'detailed', name: 'Detailed', hint: 'Many small regions, for patient adults', params: { detail: 78, smoothing: 20, maxColors: 28, minColorDistance: 5, minArea: 6, minWidth: 1.7, trimThin: 35, outlineSmooth: 35, lineWidth: 0.18, numberSize: 2, numberMin: 1.1, numberRepeat: 45, numberBridge: 1.8, smallShapes: 75 } },
]
/** The settings a preset controls; choosing one leaves everything else alone. */
export const PRESET_KEYS = Object.keys(PRESETS[0].params) as (keyof Params)[]
export const presetParams = (id: string): Partial<Params> => ({
  ...Object.fromEntries(PRESET_KEYS.map((k) => [k, DEFAULTS[k]])),
  ...PRESETS.find((p) => p.id === id)!.params,
})

export type Key = Exclude<keyof Params, 'crop' | 'lockedColors'>
export interface Field {
  key: Key
  label: string
  help: string
  group: string
  type: 'range' | 'toggle' | 'choice' | 'color'
  simple?: boolean
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: { value: string | number; label: string; group?: string }[]
  /** Hide the control when it has no effect */
  when?: (p: Params) => boolean
}

export const GROUPS = ['Image', 'Regions', 'Colours', 'Lines', 'Numbers', 'Page']

export const FIELDS: Field[] = [
  { key: 'brightness', label: 'Brightness', group: 'Image', type: 'range', min: -100, max: 100, step: 1, help: 'Lighten or darken the photo before converting it.' },
  { key: 'contrast', label: 'Contrast', group: 'Image', type: 'range', min: -100, max: 100, step: 1, help: 'More contrast separates shapes more clearly.' },
  { key: 'saturation', label: 'Saturation', group: 'Image', type: 'range', min: -100, max: 100, step: 1, help: 'Stronger or weaker colours. −100 is black and white.' },
  { key: 'resolution', label: 'Working size', group: 'Image', type: 'range', min: 400, max: 1800, step: 100, unit: 'px', help: 'Longer side of the image used for the conversion. Higher follows edges better but takes longer. Print sharpness does not depend on it.' },

  { key: 'detail', label: 'Level of detail', group: 'Regions', type: 'range', simple: true, min: 0, max: 100, step: 1, help: 'Low gives a few big regions, high gives many small ones.' },
  { key: 'minArea', label: 'Smallest region', group: 'Regions', type: 'range', simple: true, min: 1, max: 300, step: 1, unit: 'mm²', help: 'Regions smaller than this on paper are joined to a neighbour. 25 mm² is a 5 × 5 mm square.' },
  { key: 'method', label: 'Method', group: 'Regions', type: 'choice', options: [{ value: 'edges', label: 'Follow edges (best)' }, { value: 'smooth-kmeans', label: 'Smooth, then group colours' }, { value: 'meanshift', label: 'Mean shift' }, { value: 'kmeans', label: 'Group colours only' }], help: 'How the image is first divided. "Follow edges" gives the cleanest shapes; the others can suit posters, soft photos or flat drawings.' },
  { key: 'smoothing', label: 'Smoothing', group: 'Regions', type: 'range', min: 0, max: 100, step: 1, when: (p) => p.method !== 'kmeans', help: 'Removes texture such as fur or grain while keeping edges.' },
  { key: 'edgeScale', label: 'Edge softness', group: 'Regions', type: 'range', min: 0.3, max: 4, step: 0.1, help: 'Raise it for blurry or noisy photos, lower it for crisp drawings.' },
  { key: 'smallShapes', label: 'Keep small shapes', group: 'Regions', type: 'range', min: 0, max: 100, step: 1, help: 'Protects small areas that stand out, such as eyes and buttons, while similar areas are merged.' },
  { key: 'minWidth', label: 'Narrowest region', group: 'Regions', type: 'range', min: 0, max: 15, step: 0.1, unit: 'mm', help: 'Regions that never get wider than this are joined to a neighbour.' },
  { key: 'trimThin', label: 'Trim thin tails', group: 'Regions', type: 'range', min: 0, max: 100, step: 1, unit: '%', help: 'Cuts thin tails and necks off regions, as a share of the narrowest width. 0 keeps them all.' },

  { key: 'maxColors', label: 'Maximum colours', group: 'Colours', type: 'range', simple: true, min: 2, max: 60, step: 1, help: 'An upper limit. Fewer are used when more would look alike.' },
  { key: 'minColorDistance', label: 'Avoid similar colours', group: 'Colours', type: 'range', simple: true, min: 0, max: 40, step: 0.5, help: 'Colours closer than this are merged, and the free slot goes to a colour that is really different. 0 allows any; above 15 only clearly distinct colours remain.' },
  { key: 'distinctive', label: 'Keep rare colours', group: 'Colours', type: 'range', min: 0, max: 100, step: 1, help: 'Gives small areas with a colour of their own a better chance of keeping it.' },

  { key: 'lineWidth', label: 'Line width', group: 'Lines', type: 'range', simple: true, min: 0.05, max: 2, step: 0.05, unit: 'mm', help: 'Thickness of the outlines on paper.' },
  { key: 'lineColor', label: 'Line colour', group: 'Lines', type: 'color', simple: true, help: 'Light grey lines disappear under the colouring.' },
  { key: 'outlineSmooth', label: 'Outline smoothness', group: 'Lines', type: 'range', min: 0, max: 100, step: 1, help: 'Rounds the outlines. 0 follows the pixels exactly.' },
  { key: 'lineStyle', label: 'Line style', group: 'Lines', type: 'choice', options: [{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }], help: 'Pattern of the outlines.' },
  { key: 'frame', label: 'Frame around the picture', group: 'Lines', type: 'toggle', help: 'Draws the outer border.' },

  { key: 'numbers', label: 'Show numbers', group: 'Numbers', type: 'toggle', simple: true, help: 'Print the colour number inside each region.' },
  { key: 'numberSize', label: 'Number size', group: 'Numbers', type: 'range', simple: true, min: 1, max: 12, step: 0.1, unit: 'mm', when: (p) => p.numbers, help: 'Digit height where there is room. Small regions use a smaller number.' },
  { key: 'numberColor', label: 'Number colour', group: 'Numbers', type: 'color', when: (p) => p.numbers, help: 'On coloured regions, black or white is used if this would be hard to read.' },
  { key: 'numberMin', label: 'Smallest number', group: 'Numbers', type: 'range', min: 0.6, max: 6, step: 0.1, unit: 'mm', when: (p) => p.numbers, help: 'Numbers are never printed smaller than this.' },
  { key: 'numberBold', label: 'Bold numbers', group: 'Numbers', type: 'toggle', when: (p) => p.numbers, help: 'Heavier digits.' },
  { key: 'numberRepeat', label: 'Repeat in big regions', group: 'Numbers', type: 'range', min: 0, max: 200, step: 5, unit: 'mm', when: (p) => p.numbers, help: 'Large regions repeat their number about this far apart. 0 turns this off.' },
  { key: 'numberBridge', label: 'Thin bridge width', group: 'Numbers', type: 'range', min: 0, max: 15, step: 0.5, unit: 'mm', when: (p) => p.numbers, help: 'When two parts of a region are joined by a neck narrower than this, each part gets a number.' },
  { key: 'tinyRegions', label: 'When a number does not fit', group: 'Numbers', type: 'choice', when: (p) => p.numbers, options: [{ value: 'leader', label: 'Put it beside, with a line' }, { value: 'shrink', label: 'Shrink it to fit' }, { value: 'hide', label: 'Leave it out' }], help: 'What to do with regions too small for the smallest number.' },

  { key: 'paper', label: 'Paper', group: 'Page', type: 'choice', simple: true, options: Object.entries(PAPERS).map(([value, p]) => ({ value, label: p.name, group: p.group })), help: 'Region and number sizes are measured on this paper.' },
  { key: 'paperW', label: 'Custom width', group: 'Page', type: 'range', simple: true, min: 50, max: 900, step: 1, unit: 'mm', when: (p) => p.paper === 'custom', help: 'Width of the page.' },
  { key: 'paperH', label: 'Custom height', group: 'Page', type: 'range', simple: true, min: 50, max: 1200, step: 1, unit: 'mm', when: (p) => p.paper === 'custom', help: 'Height of the page.' },
  { key: 'orientation', label: 'Orientation', group: 'Page', type: 'choice', options: [{ value: 'auto', label: 'Match the image' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], help: 'Which way round the page goes.' },
  { key: 'margin', label: 'Margin', group: 'Page', type: 'range', min: 0, max: 50, step: 1, unit: 'mm', help: 'Most home printers need at least 5 mm.' },
  { key: 'legend', label: 'Colour legend', group: 'Page', type: 'choice', simple: true, options: [{ value: 'bottom', label: 'Below the picture' }, { value: 'page', label: 'On its own page' }, { value: 'none', label: 'None' }], help: 'The list of numbers and their colours.' },
  { key: 'fill', label: 'Regions are', group: 'Page', type: 'choice', options: [{ value: 'none', label: 'White, ready to colour' }, { value: 'tint', label: 'Lightly tinted' }, { value: 'full', label: 'Fully coloured' }], help: 'Tinted regions act as a guide while colouring.' },
  { key: 'tint', label: 'Tint strength', group: 'Page', type: 'range', min: 5, max: 60, step: 1, unit: '%', when: (p) => p.fill === 'tint', help: 'How strong the light tint is.' },
  { key: 'dpi', label: 'PNG resolution', group: 'Page', type: 'range', min: 100, max: 600, step: 50, unit: 'dpi', help: 'Only for PNG downloads. PDF and SVG are sharp at any size.' },
]
