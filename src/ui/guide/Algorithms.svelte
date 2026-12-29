<script lang="ts">
  import { DETAILS, picture, type Step } from './details'
  import SettingLink from './SettingLink.svelte'
  const uses = (s: Step) => (Object.keys(DETAILS) as (keyof typeof DETAILS)[]).filter((k) => DETAILS[k].step === s)
</script>

{#snippet head(step: Step, title: string)}<h3 id={`guide-${step}`} tabindex="-1">{title}</h3>{/snippet}
{#snippet pic(name: string, caption: string)}<figure><img src={picture(name)} alt="" loading="lazy" /><figcaption>{caption}</figcaption></figure>{/snippet}
{#snippet settings(step: Step)}<p class="uses">Settings: {#each uses(step) as k, i}{i ? ', ' : ''}<SettingLink to={k} />{/each}</p>{/snippet}

<h2>How a photo becomes numbered regions</h2>
<p class="lead">The image goes through a chain of steps in your browser. Each step hands its result to the next, and remembers it, so a change only repeats what comes after it.</p>
<p>The pictures show the Colosseum sample on its way through the chain. All colour comparisons use CIELAB, a way of writing colours in which distances match what the eye sees much better than with RGB.</p>
<nav aria-label="Steps"><a href="#guide/algorithms/prepare">Prepare</a><a href="#guide/algorithms/smooth">Smooth</a><a href="#guide/algorithms/divide">Divide</a><a href="#guide/algorithms/merge">Merge</a><a href="#guide/algorithms/palette">Choose colours</a><a href="#guide/algorithms/clean">Clean up</a><a href="#guide/algorithms/edits">Your changes</a><a href="#guide/algorithms/outlines">Outlines</a><a href="#guide/algorithms/numbers">Numbers</a><a href="#guide/algorithms/page">Files</a></nav>

{@render head('prepare', '1. Prepare the image')}
<p>The image is brought to working size and its light and colour are changed in a single pass, followed by sharpening or softening if you asked for it. When the image shrinks, several source pixels are averaged for each new one, which keeps thin lines and removes noise. Transparent areas become white paper. The result is then converted to CIELAB.</p>
{@render pic('step-1-prepared', 'The image at working size, slightly brighter and more saturated')}
{@render settings('prepare')}

{@render head('smooth', '2. Smooth the texture, keep the edges')}
<p>An ordinary blur would smear the edges we need. The <strong>domain transform</strong> avoids that: along every row and column, a strong colour change counts as a long distance, so averaging stops there. Three passes across and down remove stone, fur and grain while outlines stay sharp. Its cost does not depend on how strong the smoothing is, so the slider stays quick.</p>
<p>The method "Mean shift" uses <strong>mean shift filtering</strong> instead. Every pixel moves towards the average of nearby pixels of similar colour, a few times over, until areas settle on one colour. It runs at half size and is then fitted back to the sharp edges.</p>
{@render pic('step-2-smooth', 'Texture on the stone and in the leaves is gone, the edges remain')}
{@render settings('smooth')}

{@render head('divide', '3. Divide into small pieces')}
<p>With "Follow edges", the app first measures how fast the colour changes at every pixel. Think of the result as a landscape: edges are ridges, even areas are valleys.</p>
{@render pic('step-3-edges', 'The strength of the edges. Dark means a strong change of colour')}
<p>The <strong>watershed</strong> then floods this landscape from every valley floor at once. Where two floods meet, a border is drawn. Borders therefore lie on real edges, and every pixel belongs to exactly one piece.</p>
{@render pic('step-4-pieces', 'About 7,000 pieces. Far too many, but their borders are in the right places')}
<p>The two "group colours" methods work the other way round. They cluster all colours with <strong>k-means</strong>, give each pixel its nearest cluster, and make each connected patch a piece. "Mean shift" takes areas of even colour as pieces.</p>
<p>A region you drew is a wall: pieces inside and outside are never neighbours, so nothing later can cross it.</p>
{@render settings('divide')}

{@render head('merge', '4. Merge what belongs together')}
<p>This is <strong>hierarchical region merging</strong>. Each pair of neighbours gets a price, and the cheapest pair is merged again and again. The price goes up with:</p>
<ul>
  <li>the difference between their average colours,</li>
  <li>the strength of the edge along their shared border,</li>
  <li>the size of the smaller one, as much as "Keep small shapes" allows.</li>
</ul>
<p>The app records the whole order of merging, down to the last region. The number of regions only decides where to stop in that list, so that slider answers at once.</p>
<p>Areas and brush marks with their own detail level are converted a second time, with the settings that belong to that level, and set into the picture. Where to stop merging is decided by the rest of the picture alone. So more detail in one place never costs detail in another.</p>
{@render pic('step-5-merged', 'About 900 areas left. The tiny ones go in the clean-up')}
{@render settings('merge')}

{@render head('palette', '5. Choose the colours')}
<p>The palette comes from the regions that will survive the clean-up, not from the raw pixels, so no pencil is wasted on noise.</p>
<ol>
  <li><strong>Pick</strong> starting colours: again and again, the one the palette serves worst so far, weighted by area. "Keep rare colours" reduces the advantage of large areas.</li>
  <li><strong>Refine</strong> them with weighted <strong>k-means</strong>: each colour moves to the average of the regions that use it.</li>
  <li><strong>Compare</strong> all pairs with <strong>CIEDE2000</strong>, the standard measure of visible colour difference. Pairs closer than "Avoid similar colours" are merged, and the free place goes back to step 1.</li>
  <li><strong>Protect borders</strong>: if two touching regions would get the same colour and a visible outline would vanish, a less useful colour is traded for one that keeps it.</li>
</ol>
<p>Every region then takes the closest colour. Colours are numbered by family: greys first, then around the colour wheel, light to dark. Your own colours take part as fixed points that never move. One that no region would use replaces the closest automatic colour.</p>
{@render pic('step-6-palette', 'The same areas, in 24 colours')}
{@render settings('palette')}

{@render head('clean', '6. Make every region big enough to colour')}
<ol>
  <li>Touching areas of the same colour become one region.</li>
  <li>A <strong>majority filter</strong> gives each pixel near a border the colour most common around it. This removes ragged edges.</li>
  <li>Regions that are too small or too narrow join a neighbour, smallest first. They choose the one with a long shared border and a similar colour. To find the width, an exact <strong>distance transform</strong> gives every pixel its distance to the nearest border; the largest value is the radius of the biggest circle that fits inside.</li>
  <li>Thin tails are cut. Only parts close to where a circle of the trim size fits are kept; the rest goes to the neighbours.</li>
</ol>
<p>If you marked areas that keep their outline, tiny pockets and thin rings beside them are also handed to what surrounds them.</p>
{@render pic('step-7-clean', 'About 200 regions, each one large enough for a pencil')}
{@render settings('clean')}

<h4>The order in Step by step</h4>
<p>The same parts run in another order. After merging, touching regions that look alike are joined, most similar pair first, until no pair is closer than "Join similar neighbours". The clean-up follows, with every region counted as its own colour, and then your merges and cuts. From here on the borders are fixed.</p>
<p>Only then are the colours chosen, from the average colour of each finished region. An area with its own number of colours gets its own palette. Colours from different palettes that look nearly equal become one pencil. Neighbours of the same colour stay apart unless you ask to join them.</p>

{@render head('edits', '7. Apply your changes')}
<p>Recoloured, merged and cut regions, and changed, joined or removed colours are applied last, on top of the automatic result. The app remembers the <em>place</em> you changed as points on the original image, not a region number. When a setting changes and the regions are new, each change is matched to the region that now covers that place. If none fits, the change is skipped and marked under "My changes".</p>
<p>Two touching regions of the same colour normally become one. Those you <strong>cut</strong> are remembered as separate and stay apart until you merge them.</p>
<p>A <strong>frozen</strong> part is a copy of the finished regions and colours, laid over every later conversion. Regions that lie mostly inside the area are kept whole; of the others, the part inside is kept. When a new automatic colour is almost the same as a frozen one, the frozen one is used, so you do not need two nearly equal pencils.</p>
<p>In Step by step a frozen part may hold only the regions or only the colours. Frozen regions are laid in before the colours are chosen. Frozen colours are put back at the end, each on the region that now covers most of its place.</p>
<p>Crop, straightening, rotation, flips, stretching and page size come after all this. They only frame the finished regions.</p>

{@render head('outlines', '8. Draw the outlines')}
<p>Each border between two regions is traced once and shared by both, so no line is drawn twice and no gap can open. The pixel steps are then smoothed with a method after <strong>Taubin</strong>: a smoothing pass followed by a partial push back, so shapes keep their size. Points where three regions meet stay fixed. Finally, <strong>Ramer–Douglas–Peucker</strong> removes points that lie almost on a straight line, which keeps files small.</p>
{@render settings('outlines')}

{@render head('numbers', '9. Place the numbers')}
<p>The distance transform from the clean-up shows where a region is roomiest, and that is where the number goes, with a small preference for the middle. A region that narrows to a thin bridge is treated as separate parts, and each good-sized part gets its number. Large regions repeat it. If even the smallest number does not fit, it is placed beside the region with a line, in the nearest free spot.</p>
{@render pic('step-8-page', 'The finished page')}
{@render settings('numbers')}

{@render head('page', '10. Make the page and the files')}
<p>The page is a list of shapes and texts in millimetres. The screen, PDF, SVG and PNG are all drawn from this one list, so what you see is what you get. PDF and SVG store true lines and stay sharp at any size.</p>
{@render settings('page')}

<h3>Further reading</h3>
<ul class="refs">
  <li>Gastal and Oliveira, <em>Domain Transform for Edge-Aware Image and Video Processing</em>, 2011</li>
  <li>Comaniciu and Meer, <em>Mean Shift: A Robust Approach Toward Feature Space Analysis</em>, 2002</li>
  <li>Vincent and Soille, <em>Watersheds in Digital Spaces</em>, 1991; Meyer, <em>Topographic Distance and Watershed Lines</em>, 1994</li>
  <li>Lloyd, <em>Least Squares Quantization in PCM</em>, 1982 (k-means)</li>
  <li>Sharma, Wu and Dalal, <em>The CIEDE2000 Color-Difference Formula</em>, 2005</li>
  <li>Felzenszwalb and Huttenlocher, <em>Distance Transforms of Sampled Functions</em>, 2012</li>
  <li>Taubin, <em>A Signal Processing Approach to Fair Surface Design</em>, 1995</li>
  <li>Douglas and Peucker, <em>Algorithms for the Reduction of the Number of Points Required to Represent a Digitized Line</em>, 1973</li>
</ul>

<style>
  nav { display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 12px 0; border-block: 1px solid var(--line); font-size: 15px }
  .uses { font-size: 14.5px; color: var(--soft) }
  .refs { font-size: 14.5px; color: var(--soft) }
</style>
