/** A point in *original image* space, normalised to 0..1. User input is stored this way so it survives crop, flip and rotate. */
export type Pt = [number, number]

export type Method = 'edges' | 'smooth-kmeans' | 'meanshift' | 'kmeans'

export interface Rect { x: number; y: number; w: number; h: number }
/** The part of the image that is converted, and the page on which "3 mm" is measured */
export interface Basis { crop: Rect; paper: string; paperW: number; paperH: number; margin: number }

export type Style = 'kids' | 'standard' | 'detailed'

export interface Params {
  /** Starting point for the other settings; the engine itself does not read these two */
  style: Style
  /** Master detail level, 0..100. Moving it sets every region setting in {@link LEVEL_KEYS} */
  level: number
  // Source image
  rotate: 0 | 90 | 180 | 270
  flipH: boolean
  flipV: boolean
  /** The part on show. Like the rotation and flips it frames a finished conversion, and never changes it */
  crop: Rect
  /** What the conversion was made for. Follows the crop and the page only when asked to */
  basis: Basis
  /** Degrees the picture is turned clockwise to level it, on top of the quarter turns. Frames only, like the crop */
  angle: number
  /** Width of the original divided by its height: what an angle is measured on */
  aspect: number
  /** Size of the finished picture against the original, in percent. Frames only */
  resize: number
  /** Width against height, in percent. Frames only */
  stretch: number
  // Light and colour of the source image
  autoLevels: boolean
  brightness: number
  contrast: number
  shadows: number
  highlights: number
  midtones: number
  saturation: number
  vibrance: number
  warmth: number
  greenMagenta: number
  hue: number
  effect: 'none' | 'grey' | 'sepia' | 'invert'
  sharpness: number
  resolution: number
  // Regions
  method: Method
  detail: number
  smoothing: number
  edgeScale: number
  smallShapes: number
  minArea: number
  minWidth: number
  trimThin: number
  /** Step by step only: touching regions that differ less than this in colour become one */
  alike: number
  // Colours
  maxColors: number
  minColorDistance: number
  distinctive: number
  colorMode: 'auto' | 'mixed' | 'only'
  lockedColors: string[]
  /** Step by step only: touching regions that got the same colour become one */
  joinSame: boolean
  // Lines
  lines: boolean
  lineColor: string
  lineWidth: number
  lineStyle: 'solid' | 'dashed' | 'dotted'
  outlineSmooth: number
  frame: boolean
  // Numbers
  numbers: boolean
  numberColor: string
  numberSize: number
  numberMin: number
  numberBold: boolean
  numberRepeat: number
  numberBridge: number
  tinyRegions: 'leader' | 'shrink' | 'hide'
  // Page
  fill: 'none' | 'tint' | 'full'
  tint: number
  paper: string
  paperW: number
  paperH: number
  orientation: 'auto' | 'portrait' | 'landscape'
  margin: number
  legend: 'bottom' | 'page' | 'none'
  dpi: number
  /** PNG pixels per source pixel, when the page is the same size as the image */
  pngScale: number
}

/** A part of the image the user marked, and what it is for. */
export interface Area {
  id: string
  /** The outline drawn; empty for the rest of the picture and for a region frozen from the result */
  points: Pt[]
  /** Which side of the outline is meant. 'rest' is everything no outline goes around, 'all' the whole picture */
  covers: 'inside' | 'outside' | 'rest' | 'all'
  /** 'none' only marks the place; 'single' makes it one region; 'detail' gives it its own detail level */
  use: 'none' | 'single' | 'detail'
  /** Detail level inside, on the scale of the main one. null = the same as the rest */
  level: number | null
  /** With 'detail': no region may cross the outline */
  outline: boolean
  /** Step by step only: the most colours to use here, chosen for this part alone. Absent = coloured with the rest */
  colors?: number
  /** Regions and colours that no setting or tool may change */
  frozen?: Frozen
}

/** What a freeze protects: the borders of the regions, their colours, or both */
export type Keeps = 'regions' | 'colours' | 'both'

/** The regions of a part of the picture, exactly as they were. */
export interface Frozen {
  id: string
  /** Absent = both. With 'colours', new regions take the colour that was at their place */
  keeps?: Keeps
  /** Size of the conversion it was taken from, and the part of the image that covered */
  w: number
  h: number
  crop: Rect
  /** Region at each pixel: see engine/frozen.ts */
  runs: string
  /** Colour of each region, and whether the user chose it by hand */
  colors: { hex: string; origin: PaletteEntry['origin'] }[]
  /** Changes that were already made when it was taken, and so are part of it */
  done: string[]
}

/** A detail-brush stroke. Radius is a fraction of the original image's longer side. */
export interface Stroke {
  points: Pt[]
  radius: number
  /** Detail level it paints; null erases earlier strokes */
  level: number | null
}

/** Sample points spread over a region: enough to find the same place again after the regions change. */
export interface Samples {
  pts: Pt[]
  /** Area each point stands for, as a fraction of the original image */
  cell: number
}

export type Edit =
  | { id: string; kind: 'palette'; from: string; to: string }
  | { id: string; kind: 'remove'; color: string }
  | { id: string; kind: 'region'; at: Samples; color: string; snap: boolean }
  | { id: string; kind: 'merge'; into: Samples; from: Samples }
  | { id: string; kind: 'split'; at: Samples; line: Pt[] }

/**
 * How a picture is made. 'auto': regions and colours together, each influencing the other. 'steps': first the regions,
 * then the colours, which never move a border.
 */
export type Flow = 'auto' | 'steps'

export interface Project {
  /** Absent = auto */
  flow?: Flow
  params: Params
  areas: Area[]
  strokes: Stroke[]
  edits: Edit[]
}

export interface RegionInfo {
  color: number
  area: number
  /** Arc indexes; bitwise-NOT when the arc is walked backwards. One array per closed ring. */
  rings: number[][]
  /** Belongs to an area with a drawn outline */
  drawn: boolean
  /** How much of its colour is frozen, and of its shape. Only step by step can the two differ */
  frozen: 'no' | 'part' | 'all'
  shape: 'no' | 'part' | 'all'
  /** Ids of the frozen parts it belongs to */
  frozenBy: string[]
  /** Its number in {@link Result.full} */
  id: number
}

export interface Arc {
  /** x0,y0,x1,y1… in working pixels */
  pts: Float32Array
  /** region on each side, -1 = outside the picture */
  l: number
  r: number
}

export interface Label {
  region: number
  x: number
  y: number
  /** digit height in working pixels */
  h: number
  /** Where the leader line points, when the number does not fit inside its region */
  to?: [number, number]
}

export interface PaletteEntry {
  hex: string
  regions: number
  area: number
  /** 'auto' was chosen by the app, 'locked' comes from the parameters, 'edited' from a manual change */
  origin: 'auto' | 'locked' | 'edited'
  editId?: string
  /** Another colour was changed into this one */
  joined?: boolean
}

export interface Issue {
  id: string
  message: string
  /** Applied where possible, or waiting for something: worth telling, not a problem */
  soft?: boolean
}

export interface Result {
  width: number
  height: number
  regionMap: Int32Array
  /** The conversion before it was cropped and turned; the same object as regionMap when it was not */
  full: { width: number; height: number; map: Int32Array }
  /** Where the picture is frozen: 1 = its regions, or step by step also 2 = its colours, 3 = both */
  frozen: Uint8Array | null
  regions: RegionInfo[]
  palette: PaletteEntry[]
  arcs: Arc[]
  labels: Label[]
  /** Changes that could not be re-applied, or only in part */
  issues: Issue[]
  /** Regions with no number because nothing legible fits */
  unlabelled: number
  timings: Record<string, number>
}
