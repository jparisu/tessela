import type { Key } from '../../engine/schema'

/** The steps of the conversion, in the order they run */
export type Step = 'prepare' | 'smooth' | 'divide' | 'merge' | 'palette' | 'clean' | 'edits' | 'outlines' | 'numbers' | 'page'
export const STEP_NAMES: Record<Step, string> = {
  prepare: 'Prepare', smooth: 'Smooth', divide: 'Divide', merge: 'Merge', palette: 'Choose colours', clean: 'Clean up',
  edits: 'Your changes', outlines: 'Draw outlines', numbers: 'Place numbers', page: 'Page and files',
}

/** Pictures by file name without extension */
const files = import.meta.glob<string>('./img/*.webp', { eager: true, query: '?url', import: 'default' })
export const picture = (name: string) => files[`./img/${name}.webp`]

/**
 * How each setting behaves, beyond the one-line help shown in the panel, and the step that uses it.
 * A new setting without an entry here does not compile.
 */
export const DETAILS: Record<Exclude<Key, 'rotate' | 'flipH' | 'flipV' | 'colorMode'>, { step: Step; more: string; pictures?: { src: string; name: string }[] }> = {
  level: { step: 'merge', more: 'Moves the region settings together: number of regions, smoothing, small shapes, smallest region, narrowest region, trim and outline smoothness, and step by step also how alike neighbours must be to join. Moving it again overwrites changes you made to those.',
    pictures: [{ src: 'level-20', name: '20' }, { src: 'level-50', name: '50' }, { src: 'level-80', name: '80' }] },
  maxColors: { step: 'palette', more: 'Fewer colours mean fewer pencils and bigger regions, because neighbours that end up with the same colour become one. The count can stay below the limit when "Avoid similar colours" finds nothing different enough to add.',
    pictures: [{ src: 'colors-6', name: '6' }, { src: 'colors-14', name: '14' }, { src: 'colors-28', name: '28' }] },

  detail: { step: 'merge', more: 'Sets the number of areas aimed at before the clean-up: about 30 at 0, 300 at 50 and 3000 at 100. The final count is much lower, since the clean-up then joins everything too small to colour. If raising it changes nothing, lower "Smallest region" and "Narrowest region".' },
  minArea: { step: 'clean', more: 'The strongest control over how hard a page is to colour. Measured on paper: a picture made for A3 gets more regions than one made for A5.',
    pictures: [{ src: 'area-16', name: '16 mm²' }, { src: 'area-60', name: '60 mm²' }, { src: 'area-200', name: '200 mm²' }] },
  method: { step: 'divide', more: '"Follow edges" puts borders on real edges and is the only one that looks at shape first. "Smooth, then group colours" gives flatter, poster-like areas. "Mean shift" is softer and slower. "Group colours only" skips smoothing: good for flat drawings, ragged on photos. All other settings mean the same with every method.',
    pictures: [{ src: 'method-edges', name: 'Follow edges' }, { src: 'method-smooth-kmeans', name: 'Smooth, then group' }, { src: 'method-meanshift', name: 'Mean shift' }, { src: 'method-kmeans', name: 'Group colours only' }] },
  smoothing: { step: 'smooth', more: 'Raise it for fur, grass, grain or JPEG noise. Too much blends soft edges, such as a cheek against a neck. Its effect is gentle with "Follow edges" and stronger with the other methods.' },
  edgeScale: { step: 'divide', more: 'The size of the blur, in pixels, applied before looking for edges. Small values react to every line. Large values only see broad changes, so borders become simpler and slightly less exact.' },
  smallShapes: { step: 'merge', more: 'Decides how much size counts when choosing what to merge. At 0, small areas go first. At 100, contrast decides almost alone, so a dark eye outlives a pale patch of wall. The clean-up can still remove it: lower "Smallest region" too, or paint over it with "More detail".' },
  minWidth: { step: 'clean', more: 'Looks at the widest point of a region, so a long thin strip goes even when its area is large. About 2 mm suits sharp pencils, 5 mm or more suits crayons and felt pens.' },
  trimThin: { step: 'clean', more: 'Unlike "Narrowest region" it does not remove whole regions, only their thin ends. High values give compact, rounded shapes; low values keep twigs and whiskers attached.' },
  outlineSmooth: { step: 'outlines', more: 'Above 0, stray pixels along borders are also cleaned before the outline is drawn. High values look hand-drawn but round off corners, so keep it low for buildings and lettering.',
    pictures: [{ src: 'outline-0', name: '0' }, { src: 'outline-45', name: '45' }, { src: 'outline-100', name: '100' }] },

  minColorDistance: { step: 'palette', more: 'Measured in CIEDE2000, a scale of how different two colours look: about 1 is barely visible, 10 is clear at a glance. Raise it when two pencils in the legend are hard to tell apart. Lower it for portraits and sunsets, which live from close shades.',
    pictures: [{ src: 'similar-0', name: '0' }, { src: 'similar-10', name: '10' }, { src: 'similar-25', name: '25' }] },
  distinctive: { step: 'palette', more: 'At 0, a colour counts by the area it covers. Higher values narrow the gap between large and small areas, so purple flowers in a green field get their own pencil. The price is fewer shades for the large areas.' },

  angle: { step: 'page', more: 'Like the crop, it frames the finished conversion, so your regions and colours stay the same. The corners decide how much is cropped: the more it turns, the smaller the part that is left. You can also set it while cropping.' },
  resize: { step: 'page', more: 'For exact pixels, type the width or height below. It changes only the files you download: regions are still measured in millimetres on the page, and lines and numbers grow and shrink with the picture.' },
  stretch: { step: 'page', more: 'The regions keep their size on paper and are only pulled in one direction.' },
  autoLevels: { step: 'prepare', more: 'Half a percent of the darkest and lightest pixels is ignored, so that a few specks do not decide for the whole photo.' },
  shadows: { step: 'prepare', more: 'Black itself stays black.' },
  highlights: { step: 'prepare', more: 'White itself stays white.' },
  midtones: { step: 'prepare', more: 'Gentler than brightness, which moves black and white too and can lose detail at both ends.' },
  vibrance: { step: 'prepare', more: 'A good first choice for portraits, because skin changes little.' },
  warmth: { step: 'prepare', more: 'It moves red and blue in opposite directions before anything else changes.' },
  greenMagenta: { step: 'prepare', more: 'Together with Warmth it can balance almost any light.' },
  hue: { step: 'prepare', more: 'Brightness stays the same, and greys stay grey.' },
  effect: { step: 'prepare', more: 'With black and white or sepia the regions follow light and dark only, and fewer colours are needed.' },
  sharpness: { step: 'prepare', more: 'Sharpening also brings out noise, so raise Smoothing if the regions become ragged.' },
  alike: { step: 'merge', more: 'When a picture is made automatically, touching regions join because they get the same colour. Step by step there are no colours yet, so this does it instead. The number is the difference a person sees: 2 is just noticeable, 10 is clearly another colour.' },
  joinSame: { step: 'palette', more: 'When a picture is made automatically this always happens. Step by step you decide, because your regions come first.' },
  brightness: { step: 'prepare', more: 'Helps when dark areas run together: lifting the shadows gives the conversion more to work with. Very bright or dark parts lose detail at the ends of the scale. It also changes the colours of the page.' },
  contrast: { step: 'prepare', more: 'Positive values spread the tones and give clearer regions. Negative values pull them together, which brings back detail in deep shadows and bright skies.' },
  saturation: { step: 'prepare', more: 'A little more, 10 to 20, usually makes a page more pleasant to colour and separates hues better. At −100 only the greys remain, for a page in shades of one pencil.' },
  resolution: { step: 'prepare', more: '1000 is right for most pages. 1300 or more follows small arches, leaves and hair more closely. While you drag a slider a smaller copy is used, and the full size follows when you let go.' },

  lines: { step: 'page', more: 'Turns off the outlines and the frame. It has no effect on the regions.' },
  lineWidth: { step: 'page', more: '0.2 to 0.3 mm suits detailed pages, 0.6 mm or more suits children. Thick lines cover part of small regions.' },
  lineColor: { step: 'page', more: 'Mid grey is easy to see and still blends into the colouring. Black gives a comic look.' },
  lineStyle: { step: 'page', more: 'The gaps grow with the line width.' },
  frame: { step: 'page', more: 'Uses the same colour and width as the lines, and is always solid.' },

  numbers: { step: 'numbers', more: 'With numbers off, the page can be coloured freely. The legend, if you have one, stays.' },
  numberSize: { step: 'numbers', more: 'The largest size used. A number shrinks to fit its region, down to "Smallest number".' },
  numberMin: { step: 'numbers', more: 'Below about 1.2 mm, numbers become hard to read in print. A larger minimum means more regions where the number does not fit.' },
  numberColor: { step: 'page', more: 'Grey is easy to cover with pencil. Pick a strong colour if the numbers should stay visible.' },
  numberBold: { step: 'page', more: 'Easier to see at small sizes, harder to cover.' },
  numberRepeat: { step: 'numbers', more: 'Useful for skies and backgrounds that surround other shapes. Extra numbers only go where there is good room, never into narrow corners.' },
  numberBridge: { step: 'numbers', more: 'Imagine two rooms joined by a corridor: with a value wider than the corridor, both rooms get a number, so nobody has to follow the shape to find out its colour. 0 turns this off.' },
  tinyRegions: { step: 'numbers', more: '"Beside, with a line" puts the number next to the region with a thin line to it. "Shrink" keeps it inside, however small. "Leave it out" gives the cleanest page, but you then have to guess those colours.' },

  paper: { step: 'page', more: 'Changing it keeps the regions you have. After "Recalculate", a larger paper gives more regions, because each one has more millimetres. For "Same as the image", sizes are measured as if the picture filled an A4 page.' },
  paperW: { step: 'page', more: 'The orientation setting decides which side ends up horizontal.' },
  paperH: { step: 'page', more: 'The orientation setting decides which side ends up horizontal.' },
  orientation: { step: 'page', more: '"Match the image" uses landscape for wide pictures and portrait for tall ones.' },
  margin: { step: 'page', more: 'A larger margin makes the picture on the page smaller. The regions stay the same.' },
  legend: { step: 'page', more: 'Showing or hiding it never changes the regions. "Advanced download" always adds a legend page, whatever you choose here.' },
  fill: { step: 'page', more: 'Tinted pages are friendly for small children, who then hardly need the numbers. To only look at the colours, use the views above the result instead.' },
  tint: { step: 'page', more: 'How much of the real colour is mixed into white. Above 40 the pencil no longer stands out.' },
  dpi: { step: 'page', more: '300 is the usual print quality. Doubling it makes a file with four times as many pixels.' },
  pngScale: { step: 'page', more: 'At 2, the PNG has twice the width and height of your image. Choose more when the download window warns that numbers will be hard to read.' },
}
