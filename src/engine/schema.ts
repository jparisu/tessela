import { PAPERS } from './paper'
import type { Flow, Params, Style } from './types'

export const DEFAULTS: Params = {
  style: 'standard', level: 50,
  rotate: 0, flipH: false, flipV: false, crop: { x: 0, y: 0, w: 1, h: 1 },
  basis: { crop: { x: 0, y: 0, w: 1, h: 1 }, paper: 'image', paperW: 210, paperH: 297, margin: 10 }, angle: 0, aspect: 1, resize: 100, stretch: 100,
  autoLevels: false, brightness: 0, contrast: 0, shadows: 0, highlights: 0, midtones: 0, saturation: 0, vibrance: 0, warmth: 0, greenMagenta: 0, hue: 0, effect: 'none', sharpness: 0, resolution: 1000,
  method: 'edges', detail: 55, smoothing: 35, edgeScale: 1, smallShapes: 60, minArea: 16, minWidth: 2.5, trimThin: 45, alike: 5,
  maxColors: 14, minColorDistance: 8, distinctive: 60, colorMode: 'auto', lockedColors: [], joinSame: false,
  lines: true, lineColor: '#4a4a4a', lineWidth: 0.25, lineStyle: 'solid', outlineSmooth: 45, frame: true,
  numbers: true, numberColor: '#5c5c5c', numberSize: 2.8, numberMin: 1.4, numberBold: false, numberRepeat: 55, numberBridge: 2.5, tinyRegions: 'leader',
  fill: 'none', tint: 25, paper: 'image', paperW: 210, paperH: 297, orientation: 'auto', margin: 10, legend: 'none', dpi: 300, pngScale: 1,
}

/** Region settings at three points of the master detail level; anything between or beyond is interpolated. */
const LEVELS = [
  { at: 20, detail: 28, smoothing: 55, smallShapes: 50, minArea: 110, minWidth: 7, trimThin: 55, outlineSmooth: 75, alike: 7 },
  { at: 50, detail: 55, smoothing: 35, smallShapes: 60, minArea: 16, minWidth: 2.5, trimThin: 45, outlineSmooth: 45, alike: 5 },
  { at: 80, detail: 78, smoothing: 20, smallShapes: 75, minArea: 6, minWidth: 1.7, trimThin: 35, outlineSmooth: 35, alike: 3.5 },
]
export const LEVEL_KEYS = ['detail', 'smoothing', 'smallShapes', 'minArea', 'minWidth', 'trimThin', 'outlineSmooth', 'alike'] as const

export function levelParams(level: number): Pick<Params, (typeof LEVEL_KEYS)[number]> {
  const [a, b] = level < 50 ? [LEVELS[0], LEVELS[1]] : [LEVELS[1], LEVELS[2]], t = (level - a.at) / (b.at - a.at)
  return Object.fromEntries(LEVEL_KEYS.map((k) => {
    // Sizes grow by ratio, everything else in equal steps
    const v = k === 'minArea' || k === 'minWidth' ? a[k] * (b[k] / a[k]) ** t : a[k] + (b[k] - a[k]) * t
    const f = FIELDS.find((x) => x.key === k)!, n = Math.round(1 / f.step!)
    return [k, Math.min(f.max!, Math.max(f.min!, Math.round(v * n) / n))]
  })) as ReturnType<typeof levelParams>
}

/**
 * The settings a part of the picture has at its own detail level. Fine-tuning done on top of the main level counts
 * here too, so an area at the main level looks exactly like the rest.
 */
export function localParams(p: Params, level: number): Pick<Params, 'detail' | 'smoothing' | 'minArea' | 'minWidth' | 'alike'> {
  const a = levelParams(p.level), b = levelParams(level), within = (v: number) => Math.min(100, Math.max(0, v))
  return { detail: within(p.detail + b.detail - a.detail), smoothing: within(p.smoothing + b.smoothing - a.smoothing), minArea: (p.minArea * b.minArea) / a.minArea, minWidth: (p.minWidth * b.minWidth) / a.minWidth, alike: Math.max(0, p.alike + b.alike - a.alike) }
}

export const STYLES: { id: Style; name: string; hint: string; params: Partial<Params> }[] = [
  { id: 'kids', name: 'Kids', hint: 'Big shapes, few colours, thick lines, large numbers', params: { level: 20, maxColors: 8, minColorDistance: 10, lineWidth: 0.6, numberSize: 5, numberMin: 2.8, numberRepeat: 80, numberBridge: 5 } },
  { id: 'standard', name: 'Standard', hint: 'Balanced, comfortable with pencils', params: { level: 50 } },
  { id: 'detailed', name: 'Detailed', hint: 'Many small regions, for patient adults', params: { level: 80, maxColors: 28, minColorDistance: 5, lineWidth: 0.18, numberSize: 2, numberMin: 1.1, numberRepeat: 45, numberBridge: 1.8 } },
]
/** Settings that belong to one image rather than to the person's preferences */
export const IMAGE_KEYS = ['crop', 'rotate', 'flipH', 'flipV', 'angle', 'aspect', 'resize', 'stretch', 'basis'] as const
/** Those that only frame a finished conversion. Together they decide which part is shown, and how */
export const FRAME_KEYS = ['crop', 'rotate', 'flipH', 'flipV', 'angle', 'aspect', 'stretch'] as const

/** Every setting as the style defines it, before the person changed anything. */
export function styleParams(style: Style): Params {
  const own = STYLES.find((s) => s.id === style)!.params
  return { ...DEFAULTS, ...own, ...levelParams(own.level!), style }
}
/** What a single setting goes back to: region settings follow the current detail level, the rest follow the style. */
export const baseline = (p: Params): Params => ({ ...styleParams(p.style), ...levelParams(p.level) })
export const isChanged = (p: Params, k: keyof Params) => JSON.stringify(p[k]) !== JSON.stringify(baseline(p)[k])

export type Key = Exclude<keyof Params, 'crop' | 'basis' | 'aspect' | 'lockedColors' | 'style'>
export type Section = 'main' | 'regions' | 'colours' | 'image' | 'frame' | 'lines' | 'numbers' | 'paper'
/** The steps of the step-by-step way, in order */
export const STEPS = [{ id: 'image', name: 'Image' }, { id: 'regions', name: 'Regions' }, { id: 'colours', name: 'Colours' }, { id: 'page', name: 'Page' }] as const
export type Step = (typeof STEPS)[number]['id']
/** `tab` is where a section is found when a picture is made automatically, `step` where when made step by step */
export const SECTIONS: { id: Section; tab: 'picture' | 'page'; step: Step; name: string; hint: string }[] = [
  { id: 'main', tab: 'picture', step: 'regions', name: 'Style and detail', hint: 'The settings that matter most. The sections below are only for fine-tuning.' },
  { id: 'regions', tab: 'picture', step: 'regions', name: 'Regions', hint: 'How the image is divided. The detail level sets most of these for you.' },
  { id: 'colours', tab: 'picture', step: 'colours', name: 'Colours', hint: 'How colours are chosen, and which ones you insist on.' },
  { id: 'frame', tab: 'picture', step: 'image', name: 'Crop and size', hint: 'Which part of the image is used, the way round it is, and its size. None of this changes your regions or colours, and it belongs to this image only.' },
  { id: 'image', tab: 'picture', step: 'image', name: 'Light and colour', hint: 'Changes to the photo before it is converted. The original file is never touched.' },
  { id: 'paper', tab: 'page', step: 'page', name: 'Size and legend', hint: 'Size of the result, colour legend and fill.' },
  { id: 'numbers', tab: 'page', step: 'page', name: 'Numbers', hint: 'The numbers printed inside the regions.' },
  { id: 'lines', tab: 'page', step: 'page', name: 'Lines', hint: 'The outlines around the regions.' },
]

export interface Field {
  key: Key
  label: string
  help: string
  section: Section
  type: 'range' | 'toggle' | 'choice' | 'color'
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: { value: string | number; label: string; group?: string }[]
  /** Hide the control when it has no effect */
  when?: (p: Params) => boolean
  /** Has a meaning only in this way of working */
  flow?: Flow
}

/** Sections of a tab. Step by step, the number of colours is a matter for the step in which they are chosen. */
export const sectionOf = (f: Field, flow: Flow): Section => (flow === 'steps' && f.key === 'maxColors' ? 'colours' : f.section)
export const fieldsOf = (s: Section, flow: Flow) => FIELDS.filter((f) => sectionOf(f, flow) === s && (!f.flow || f.flow === flow))

export const FIELDS: Field[] = [
  { key: 'level', label: 'Detail level', section: 'main', type: 'range', min: 0, max: 100, step: 1, help: 'Left: a few big regions. Right: many small ones. It sets everything under Regions, so fine-tune there afterwards.' },
  { key: 'angle', label: 'Straighten', section: 'frame', type: 'range', min: -45, max: 45, step: 0.5, unit: '°', help: 'Turns the picture a little, for example to level a horizon. The edges are cropped just enough to leave no empty corners.' },
  { key: 'resize', label: 'Resize', section: 'frame', type: 'range', min: 10, max: 400, step: 1, unit: '%', when: (p) => p.paper === 'image', help: 'Size of the result compared with your image, for PNG and SVG files. 100% keeps the pixels of the original. Enlarge a small image to keep its numbers readable.' },
  { key: 'stretch', label: 'Stretch', section: 'frame', type: 'range', min: 50, max: 200, step: 1, unit: '%', help: 'Width compared with height. Below 100% makes the picture narrower, above 100% wider.' },

  { key: 'autoLevels', label: 'Automatic levels', section: 'image', type: 'toggle', help: 'Makes the darkest part black and the lightest part white. A quick cure for a flat, hazy or dark photo.' },
  { key: 'brightness', label: 'Brightness', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Lighten or darken the photo before converting it.' },
  { key: 'contrast', label: 'Contrast', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'More contrast separates shapes more clearly.' },
  { key: 'shadows', label: 'Shadows', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Lightens or darkens only the dark parts. Raise it to find shapes hidden in shade.' },
  { key: 'highlights', label: 'Highlights', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Lightens or darkens only the light parts. Lower it to bring back clouds and pale skin.' },
  { key: 'midtones', label: 'Midtones', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Lightens or darkens everything between black and white, which both stay as they are.' },
  { key: 'saturation', label: 'Saturation', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Stronger or weaker colours. −100 is black and white.' },
  { key: 'vibrance', label: 'Vibrance', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Like saturation, but mostly for dull colours, so that strong ones do not become garish.' },
  { key: 'warmth', label: 'Warmth', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Left is bluer, right is more orange. Corrects lamp light or gives a mood.' },
  { key: 'greenMagenta', label: 'Green to magenta', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Left is greener, right is pinker. Corrects the tint of neon light.' },
  { key: 'hue', label: 'Turn the hue', section: 'image', type: 'range', min: -180, max: 180, step: 1, unit: '°', help: 'Moves every colour around the colour wheel, for fantasy versions of a picture.' },
  { key: 'effect', label: 'Effect', section: 'image', type: 'choice', options: [{ value: 'none', label: 'None' }, { value: 'grey', label: 'Black and white' }, { value: 'sepia', label: 'Sepia' }, { value: 'invert', label: 'Negative' }], help: 'Applied last, over all other changes of light and colour.' },
  { key: 'sharpness', label: 'Sharpen or soften', section: 'image', type: 'range', min: -100, max: 100, step: 1, help: 'Right makes edges crisper, which helps with a blurry photo. Left softens, which removes fine texture.' },
  { key: 'resolution', label: 'Working size', section: 'image', type: 'range', min: 400, max: 1800, step: 100, unit: 'px', help: 'Longer side of the image used for the conversion. Higher follows edges better but takes longer. Print sharpness does not depend on it.' },

  { key: 'detail', label: 'Number of regions', section: 'regions', type: 'range', min: 0, max: 100, step: 1, help: 'How far similar areas are merged. Low leaves a few regions, high leaves many.' },
  { key: 'minArea', label: 'Smallest region', section: 'regions', type: 'range', min: 1, max: 300, step: 1, unit: 'mm²', help: 'Regions smaller than this on paper are joined to a neighbour. 25 mm² is a 5 × 5 mm square.' },
  { key: 'alike', label: 'Join similar neighbours', section: 'regions', type: 'range', min: 0, max: 30, step: 0.5, flow: 'steps', help: 'Touching regions whose average colours differ less than this become one. It keeps a clear sky or a plain wall from falling into bands. 0 turns it off.' },
  { key: 'method', label: 'Method', section: 'regions', type: 'choice', options: [{ value: 'edges', label: 'Follow edges (best)' }, { value: 'smooth-kmeans', label: 'Smooth, then group colours' }, { value: 'meanshift', label: 'Mean shift' }, { value: 'kmeans', label: 'Group colours only' }], help: 'How the image is first divided. "Follow edges" gives the cleanest shapes; the others can suit posters, soft photos or flat drawings.' },
  { key: 'smoothing', label: 'Smoothing', section: 'regions', type: 'range', min: 0, max: 100, step: 1, when: (p) => p.method !== 'kmeans', help: 'Removes texture such as fur or grain while keeping edges.' },
  { key: 'edgeScale', label: 'Edge softness', section: 'regions', type: 'range', min: 0.3, max: 4, step: 0.1, help: 'Raise it for blurry or noisy photos, lower it for crisp drawings.' },
  { key: 'smallShapes', label: 'Keep small shapes', section: 'regions', type: 'range', min: 0, max: 100, step: 1, help: 'Protects small areas that stand out, such as eyes and buttons, while similar areas are merged.' },
  { key: 'minWidth', label: 'Narrowest region', section: 'regions', type: 'range', min: 0, max: 15, step: 0.1, unit: 'mm', help: 'Regions that never get wider than this are joined to a neighbour.' },
  { key: 'trimThin', label: 'Trim thin tails', section: 'regions', type: 'range', min: 0, max: 100, step: 1, unit: '%', help: 'Cuts thin tails and necks off regions, as a share of the narrowest width. 0 keeps them all.' },

  { key: 'maxColors', label: 'Maximum colours', section: 'main', type: 'range', min: 2, max: 60, step: 1, help: 'An upper limit. Fewer are used when more would look alike.' },
  { key: 'minColorDistance', label: 'Avoid similar colours', section: 'colours', type: 'range', min: 0, max: 40, step: 0.5, help: 'Colours closer than this are merged, and the free slot goes to a colour that is really different. 0 allows any; above 15 only clearly distinct colours remain.' },
  { key: 'distinctive', label: 'Keep rare colours', section: 'colours', type: 'range', min: 0, max: 100, step: 1, help: 'Gives small areas with a colour of their own a better chance of keeping it.' },

  { key: 'joinSame', label: 'Join same colours', section: 'colours', type: 'toggle', flow: 'steps', help: 'Regions that touch and got the same colour become one. Turn it off and their borders are back. Frozen regions and those you cut apart stay separate.' },

  { key: 'lines', label: 'Show lines', section: 'lines', type: 'toggle', help: 'Draw the outlines. Without lines and numbers, a fully coloured page looks like a finished picture.' },
  { key: 'lineWidth', label: 'Line width', section: 'lines', when: (p) => p.lines, type: 'range', min: 0.05, max: 2, step: 0.05, unit: 'mm', help: 'Thickness of the outlines on paper.' },
  { key: 'lineColor', label: 'Line colour', section: 'lines', when: (p) => p.lines, type: 'color', help: 'Light grey lines disappear under the colouring.' },
  { key: 'outlineSmooth', label: 'Outline smoothness', section: 'regions', type: 'range', min: 0, max: 100, step: 1, help: 'Rounds the outlines. 0 follows the pixels exactly.' },
  { key: 'lineStyle', label: 'Line style', section: 'lines', when: (p) => p.lines, type: 'choice', options: [{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }], help: 'Pattern of the outlines.' },
  { key: 'frame', label: 'Frame around the picture', section: 'lines', when: (p) => p.lines, type: 'toggle', help: 'Draws the outer border.' },

  { key: 'numbers', label: 'Show numbers', section: 'numbers', type: 'toggle', help: 'Print the colour number inside each region.' },
  { key: 'numberSize', label: 'Number size', section: 'numbers', type: 'range', min: 1, max: 12, step: 0.1, unit: 'mm', when: (p) => p.numbers, help: 'Digit height where there is room. Small regions use a smaller number.' },
  { key: 'numberColor', label: 'Number colour', section: 'numbers', type: 'color', when: (p) => p.numbers, help: 'Always used as chosen. On coloured regions a thin light or dark edge is added when the number would be hard to read.' },
  { key: 'numberMin', label: 'Smallest number', section: 'numbers', type: 'range', min: 0.6, max: 6, step: 0.1, unit: 'mm', when: (p) => p.numbers, help: 'Numbers are never printed smaller than this.' },
  { key: 'numberBold', label: 'Bold numbers', section: 'numbers', type: 'toggle', when: (p) => p.numbers, help: 'Heavier digits.' },
  { key: 'numberRepeat', label: 'Repeat in big regions', section: 'numbers', type: 'range', min: 0, max: 200, step: 5, unit: 'mm', when: (p) => p.numbers, help: 'Large regions repeat their number about this far apart. 0 turns this off.' },
  { key: 'numberBridge', label: 'Thin bridge width', section: 'numbers', type: 'range', min: 0, max: 15, step: 0.5, unit: 'mm', when: (p) => p.numbers, help: 'When two parts of a region are joined by a neck narrower than this, each part gets a number.' },
  { key: 'tinyRegions', label: 'When a number does not fit', section: 'numbers', type: 'choice', when: (p) => p.numbers, options: [{ value: 'leader', label: 'Put it beside, with a line' }, { value: 'shrink', label: 'Shrink it to fit' }, { value: 'hide', label: 'Leave it out' }], help: 'What to do with regions too small for the smallest number.' },

  { key: 'paper', label: 'Size', section: 'paper', type: 'choice', options: Object.entries(PAPERS).map(([value, p]) => ({ value, label: p.name, group: p.group })), help: 'Same as the image: PNG and SVG files get exactly the pixels of your image, and a PDF is as large as fits on A4. The other sizes place the picture on that paper. Regions and numbers are measured in millimetres on this size.' },
  { key: 'paperW', label: 'Custom width', section: 'paper', type: 'range', min: 50, max: 900, step: 1, unit: 'mm', when: (p) => p.paper === 'custom', help: 'Width of the page.' },
  { key: 'paperH', label: 'Custom height', section: 'paper', type: 'range', min: 50, max: 1200, step: 1, unit: 'mm', when: (p) => p.paper === 'custom', help: 'Height of the page.' },
  { key: 'orientation', label: 'Orientation', section: 'paper', type: 'choice', when: (p) => p.paper !== 'image', options: [{ value: 'auto', label: 'Match the image' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], help: 'Which way round the page goes.' },
  { key: 'margin', label: 'Margin', section: 'paper', type: 'range', min: 0, max: 50, step: 1, unit: 'mm', when: (p) => p.paper !== 'image', help: 'Most home printers need at least 5 mm.' },
  { key: 'legend', label: 'Colour legend', section: 'paper', type: 'choice', options: [{ value: 'bottom', label: 'Below the picture' }, { value: 'page', label: 'On its own page' }, { value: 'none', label: 'None' }], help: 'The list of numbers and their colours. On its own page it also shows the RGB values. With the size "Same as the image", a legend below the picture makes the result taller than your image; the picture itself keeps its size.' },
  { key: 'fill', label: 'Regions are', section: 'paper', type: 'choice', options: [{ value: 'none', label: 'White, ready to colour' }, { value: 'tint', label: 'Lightly tinted' }, { value: 'full', label: 'Fully coloured' }], help: 'Tinted regions act as a guide while colouring.' },
  { key: 'tint', label: 'Tint strength', section: 'paper', type: 'range', min: 5, max: 60, step: 1, unit: '%', when: (p) => p.fill === 'tint', help: 'How strong the light tint is.' },
  { key: 'dpi', label: 'PNG resolution', section: 'paper', type: 'range', min: 100, max: 600, step: 50, unit: 'dpi', when: (p) => p.paper !== 'image', help: 'Only for PNG downloads. PDF and SVG are sharp at any size.' },
  { key: 'pngScale', label: 'PNG enlargement', section: 'paper', type: 'range', min: 0.5, max: 4, step: 0.5, unit: '×', when: (p) => p.paper === 'image', help: 'Only for PNG downloads. 1 gives exactly the pixels of your image. Enlarge a small image to keep its numbers readable.' },
]

/** Settings that change the pixels of the source image before it is converted */
export const ADJUST_KEYS = FIELDS.filter((f) => f.section === 'image').map((f) => f.key)
