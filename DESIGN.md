# Design

The output is coloured in by hand, so a good result has regions large enough for a pencil, smooth outlines, few but
useful colours, and a readable number that clearly belongs to its region.

## Conversion steps

Each step caches its output (`engine/pipeline.ts`). A change only repeats the steps after it.

| Step | What it does |
| --- | --- |
| Prepare | Resize, adjust |
| Smooth | Removes texture but keeps edges (domain transform or mean shift) |
| Regions | Divides the image into many small pieces with the chosen method |
| Areas | Repeats the last step and the next with their own settings, where the user chose another detail level |
| Merge | Joins similar neighbours. The full merge order is stored, so the detail slider only picks where to stop |
| Palette | Chooses the colours from the regions that will survive |
| Clean up | Absorbs regions that are too small or narrow, and trims thin tails |
| Edits | Lays frozen parts over the result, then re-applies the user's own changes |
| Frame | Crops, straightens, rotates, flips and stretches the finished regions |
| Outlines, numbers | Traces shared borders once, smooths them, places the numbers |

### Two ways through the same steps

| | Create (`flow` absent) | Step by step (`flow: 'steps'`) |
| --- | --- | --- |
| Order | Palette, then clean up: neighbours of one colour become one region | Clean up, region edits, then palette: colours never move a border |
| Bands in soft gradients | Vanish, because they get the same colour | Joined by "Join similar neighbours" |
| Same colour, touching | One region, unless cut | Two regions, unless "Join same colours" is on |
| Areas | One region, own detail, frozen | The same, plus a number of colours of their own |
| Freezing | Regions and colours together | Regions, colours, or both |

Both run in one `Pipeline`. The automatic way must give exactly the same pixels whatever is added for the other.

### Methods

- **Follow edges** (default): watershed on the colour gradient. Region borders sit on real edges.
- **Smooth, then group colours**: edge-preserving smoothing, then colour clustering.
- **Mean shift**: good for soft photos and poster-like results.
- **Group colours only**: plain clustering. Suits flat drawings; ragged on photos.

All methods feed the same merge, palette and clean-up steps, so every parameter means the same thing for each.

### Palette rules

1. The maximum is a limit, not a target.
2. Automatic colours closer than the "avoid similar" distance (CIEDE2000) are merged. The free slot is offered to the
   colour the palette serves worst, if it is different enough.
3. Rare colours get extra weight, so a cat keeps its green eyes.
4. If two touching regions would get the same colour and hide a visible border, a less useful colour is traded for one
   that keeps it.
5. Forced colours are always used. One that nothing is close to takes over the nearest automatic colour.

### Numbers

A number goes at the roomiest point of its region. Parts joined by a thin bridge each get one, and large regions repeat
it where there is good room. If the smallest allowed number does not fit, it is placed beside the region with a line to it.

## Settings, and where things are kept

| Tab | What it holds | Kept |
| --- | --- | --- |
| Picture | How the image becomes regions and colours | In this browser, reused for the next image |
| Page | Size, legend, numbers, lines | In this browser, reused for the next image |
| Image, Regions, Colours | The Picture settings, by step, in Step by step | In this browser, apart from those of Create |
| My changes (Changes) | Areas, detail marks, frozen parts, colour and region edits | With the project |

A *style* (Kids, Standard, Detailed) is a starting point. The *detail level* moves all region settings together. A setting
counts as "changed" when it differs from what the style and level give it, and each one, each section and the whole panel
can be put back. "Reset" asks first, and offers the user's changes and the settings separately. Either way it is one undo step.

## Decisions

- **A chosen number colour is always used.** Where it would be hard to read on a coloured region it gets a thin edge.
- **Removing a colour** gives each of its regions the remaining colour closest to what the image shows there.
- **The result has the size of the image unless a paper is chosen.** PNG and SVG files get exactly its pixels, after crop and
  rotation. A legend below adds height and never changes the picture.
- **Region and number sizes are in millimetres on paper.** Pixels say nothing about whether a pencil fits. For "Same as the
  image" they are measured as if the picture filled an A4 page, so the pixel count does not change the regions.
- **The browser stores only the settings that differ from the defaults**, so improved defaults reach everyone else.
- **User input is stored in original-image coordinates.** It survives crop, flip, rotation and working-size changes.
- **Shapes that are one region, or keep their outline, are uncrossable, with two exceptions.** Pockets too small to colour, cut off between a shape and the edge or
  another shape, go to what surrounds them. A thin ring left between a shape and its object is shared by its neighbours.
- **Samples bring their own settings** (`src/samples/settings.ts`). They are on loan: the next image gets the person's own
  settings back, plus whatever they changed meanwhile. Page settings such as the paper are never touched.
- **Edits remember places, not region ids.** On each conversion they are matched to the regions now covering that place.
  If none fits, the edit is reported and skipped, never applied to the wrong region.
- **Colour changes come after the palette step**, so they never trigger a new choice of colours.
- **Three ways to download.** "As it is" follows the view on screen. "Advanced download" always gives the same four pages
  from one conversion: finished, lines, lines and numbers, and the colours with RGB values. "Own versions" are free.
- **Crop, straighten, rotation, flips, resize, stretch and page size only frame.** They belong to one image and are never remembered. The conversion runs on `params.basis`: the upright image and the page
  it was made for. It moves only when the user presses "Recalculate", or when a crop shows something not converted yet.
- **An area says where; its purpose says what.** Drawing a shape changes nothing until a purpose is chosen: one region, own
  detail, or frozen. Shapes, their outside, and "the rest" all work the same way. Inverted areas lie beneath shapes, and
  brush marks lie on top.
- **Local detail uses the same scale as the picture's.** An area at the picture's own level gives the same result as no area.
  Merging stops at a price taken from the picture without areas, so detail in one place does not cost detail in another.
- **Each tab is a whole app of its own** (`apps` in `ui/state.svelte.ts`): picture, settings, undo and worker. Only a person's click
  copies a picture from Create to Step by step. A project file opens in the tab it was made in.
- **Straightening turns the frame, not the image.** The frame shrinks until it fits, so no empty corners appear.
- **Light and colour change the source, before everything else** (`engine/adjust.ts`), so they do change regions and colours. The
  tone settings never swap the order of two greys.
- **Freezing stores the finished regions, not the settings.** It is the only way to promise that nothing inside changes. Freezing
  by itself never changes the picture. Edits already contained in the copy are listed in it, so they are not reported.
- **Frozen beats everything.** An edit on something frozen is refused with a message, not queued.
- **Same colour, touching: one region, unless a person cut it.** Cuts that do not divide a region yet wait for a second one.
- **A project file is a ZIP** (`.tessela`): the original image untouched, and `project.json` with settings, changes and a copy of
  the final regions. If a later version converts differently, that copy can be kept as a frozen part. The file is checked
  field by field on opening (`engine/project.ts`), since it may come from anyone. Raise `VERSION` only when an older app
  could no longer read it. Step-by-step projects are version 2; the others are still written as 1.
- **The browser also keeps every changed project** (IndexedDB), shown on the start screen. Nothing is deleted automatically.
- **A download version is "current settings plus overrides".** Any setting can differ. A version on other paper keeps the
  same regions, scaled.
- **Screen, PDF, SVG and PNG share one page description** (`export/scene.ts`), so they always match.
- **No multithreaded WebAssembly.** It needs response headers that GitHub Pages does not let a site set. A single worker
  is fast enough: while a slider moves, a smaller copy is converted.

- **The guide is part of the app** (`src/ui/guide`). Names, ranges and defaults come from the settings themselves, and a
  setting without an explanation does not compile, so it cannot fall behind.

## Not done yet

- Finding faces and protecting them automatically
