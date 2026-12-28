/** A point in *original image* space, normalised to 0..1. User input is stored this way so it survives crop, flip and rotate. */
export type Pt = [number, number]

export type Method = 'edges' | 'smooth-kmeans' | 'meanshift' | 'kmeans'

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
  crop: { x: number; y: number; w: number; h: number }
  brightness: number
  contrast: number
  saturation: number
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
  // Colours
  maxColors: number
  minColorDistance: number
  distinctive: number
  colorMode: 'auto' | 'mixed' | 'only'
  lockedColors: string[]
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

/** A region the user drew on the source image. */
export interface DrawnRegion {
  id: string
  points: Pt[]
  /** 'single' = exactly one region; 'border' = only the outline is fixed, the inside is divided as usual. */
  mode: 'single' | 'border'
}

/** A detail-brush stroke. Radius is a fraction of the original image's longer side. */
export interface Stroke {
  points: Pt[]
  radius: number
  kind: 'more' | 'less' | 'erase'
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

export interface Project {
  params: Params
  drawn: DrawnRegion[]
  strokes: Stroke[]
  edits: Edit[]
}

export interface RegionInfo {
  color: number
  area: number
  /** Arc indexes; bitwise-NOT when the arc is walked backwards. One array per closed ring. */
  rings: number[][]
  drawn: boolean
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

export interface Result {
  width: number
  height: number
  regionMap: Int32Array
  regions: RegionInfo[]
  palette: PaletteEntry[]
  arcs: Arc[]
  labels: Label[]
  /** Edits that could not be re-applied */
  issues: { id: string; message: string }[]
  /** Regions with no number because nothing legible fits */
  unlabelled: number
  timings: Record<string, number>
}
