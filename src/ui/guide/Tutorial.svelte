<script lang="ts">
  import { picture } from './details'
  import SettingLink from './SettingLink.svelte'
  let { sample }: { sample: () => void } = $props()
</script>

{#snippet shot(name: string, alt: string)}{#if picture(name)}<figure><img src={picture(name)} {alt} loading="lazy" /></figure>{/if}{/snippet}

<h2>From a photo to a page you can colour</h2>
<p class="lead">Nine steps, about ten minutes. Only opening and downloading are needed; the rest make the page better.</p>
<p>This is about <strong>Create</strong>, the quick way. <a href="#guide/steps">Step by step</a> has its own chapter: there you settle the regions first and the colours afterwards.</p>
<p>Follow along with your own picture or with a sample. You can come back to this guide at any time: your work stays as you left it.</p>
<p><button class="primary" onclick={sample}>Open the Colosseum sample</button></p>

<h3>1. Open an image</h3>
<p>Drop a picture on the page, paste one, or press <strong>Choose a file</strong>. JPG, PNG and WebP all work. The picture never leaves your device.</p>
<p>The best pictures have clear shapes and good light: a face close up, an animal, a building, a drawing. Crowds, and photos full of tiny leaves, give many small regions.</p>
{@render shot('tutorial-1', 'The start screen, with a button to choose an image and three samples')}

<h3>2. Choose a style and a detail level</h3>
<p>Your image is on the left, the result on the right, and the settings beside them. Everything updates while you change it.</p>
<ul>
  <li><strong>Style</strong>: Kids for big shapes, Standard for most pages, Detailed if you have patience.</li>
  <li><SettingLink to="level" />: move it until the page looks right. Left for fewer regions, right for more.</li>
  <li><SettingLink to="maxColors" />: set it to the number of pencils you want to use.</li>
</ul>
<p>Is the photo dark, pale or tinted? Open <strong>Light and colour</strong>. The original on the left shows every change at once. <SettingLink to="autoLevels" /> is a good first try, then <SettingLink to="shadows" />, <SettingLink to="vibrance" /> and <SettingLink to="warmth" />.</p>
<p>Lost? Press <strong>Reset</strong> at the top of the settings. It asks what to reset: your changes to the image, all settings, or both.</p>
{@render shot('tutorial-2', 'The editor: settings, the original image and the result side by side')}

<h3>3. Look at the result in different ways</h3>
<p>The buttons above the result change only what you see:</p>
<ul>
  <li><strong>Page</strong> is what you will print.</li>
  <li><strong>Coloured</strong> fills every region and keeps the numbers.</li>
  <li><strong>Finished</strong> shows how it will look once coloured.</li>
  <li><strong>Over photo</strong> lays the page on your image, to check that lines follow the shapes.</li>
</ul>
<p>Scroll to zoom and drag to move. Both pictures move together.</p>
{@render shot('tutorial-3', 'The finished view of the Colosseum sample')}

<h3>4. Adjust the colours</h3>
<p>Click a colour in the row below the result. All its regions light up, and you can change it, join it with another colour, or remove it. To change one region only, click the region itself; the others of its colour are marked softly.</p>
{@render shot('tutorial-4', 'A selected region with the choices for its colour')}

<h3>5. Improve the parts that matter</h3>
<p>The app does not know that a face matters more than a wall. Mark an area with the tools above the original: freehand, point by point, or as a rectangle or ellipse. Then choose what it is for:</p>
<ul>
  <li><strong>One region</strong>: all of it becomes a single region.</li>
  <li><strong>Own detail</strong>: a detail level of its own, on the same scale as the picture. Higher keeps small things, such as eyes. Lower calms a busy background.</li>
  <li><strong>Freeze</strong>: its regions and colours stay exactly as they are now.</li>
</ul>
<p><strong>Invert</strong> uses everything outside the shape instead. The button <strong>The rest</strong>, beside the drawing tools, selects whatever none of your areas covers. So you can give a face 90, the clothes 60 and the rest 20.</p>
<p>The <strong>detail brush</strong> does the same by painting: choose its detail level, then paint. An area can be moved and resized with its handles, and with the arrow keys. Hold <kbd>Shift</kbd> while drawing for a perfect circle or square.</p>
{@render shot('tutorial-5', 'An area with its own detail level, and the card to change it')}
<p>Some things are easier on the result:</p>
<ul>
  <li><strong>Merge</strong> two neighbours: click one, then the other.</li>
  <li><strong>Cut</strong> a region in two with a short line. This also works across a thin bridge that joins two parts. They stay apart, even with the same colour, until you merge them.</li>
</ul>
<p>Every change is listed under <strong>My changes</strong>. <kbd>Ctrl</kbd> + <kbd>Z</kbd> undoes the last one, and <strong>Remove all my changes</strong> clears the list after asking you.</p>

<h3>6. Freeze what is finished</h3>
<p>Happy with one part, but not with the rest? Freeze that part: mark it as an area and press <strong>Freeze</strong>, or click a single region in the result and press <strong>Freeze</strong> there. Then change any setting. The frozen part, hatched on the original, does not change.</p>
<p>If you try to recolour, merge or cut something frozen, the app tells you and leaves it alone. <strong>Unfreeze</strong> lifts the protection.</p>
{@render shot('tutorial-6', 'A frozen area, hatched on the original')}

<h3>7. Set up the page</h3>
<p><strong>Crop, turn and flip</strong> are above the original, and with more choices in the section <strong>Crop and size</strong>: <SettingLink to="angle" /> levels a tilted horizon, and you can type the exact width and height in pixels. They only frame the page: your regions and colours stay as they are. After a crop you can press <strong>Recalculate for this crop</strong> to use all detail and all colours for the part that is left.</p>
<p>Open the <strong>Page</strong> tab.</p>
<ul>
  <li><SettingLink to="paper" />: the size of your image, or a paper such as A4, A3 or a photo format. The regions stay the same when you change it. Press <strong>Recalculate</strong> to make them anew for that size.</li>
  <li><SettingLink to="legend" />: the list of numbers and colours, below the picture or on its own page.</li>
  <li><SettingLink to="numberSize" /> and <SettingLink to="lineWidth" />: larger for children, smaller for fine work.</li>
</ul>

<h3>8. Save your project</h3>
<p>Press <strong>Save project</strong> (<kbd>Ctrl</kbd> + <kbd>S</kbd>) to get one file with your image, all settings and all your changes. Use <strong>Open</strong> to continue later, also on another computer.</p>
<p>Besides, this browser keeps every picture you have changed. You find them on the start screen, which opens when you click the Tessela logo. They are lost if you clear the browser's data, so save a file of anything you care about.</p>

<h3>9. Download and print</h3>
<p>Press <strong>Download</strong> and choose what you want:</p>
<ul>
  <li><strong>As it is</strong>: one file with the result as you see it. PDF is best for printing.</li>
  <li><strong>Advanced download</strong>: four pages at once. The finished picture, the lines, the lines with numbers, and the colours with their RGB values. As four images or as one PDF.</li>
  <li><strong>Own versions</strong>: any mix of sizes and settings in one go, for example an A3 for you and an A5 for a child.</li>
</ul>
{@render shot('tutorial-7', 'The advanced download, showing its four pages')}
<p>In the print window choose "Actual size" or 100%, so that sizes stay as you set them. Then match each number with a pencil, start with the large light areas, and finish with the dark ones.</p>

<h3>If something looks wrong</h3>
<ul>
  <li><strong>Too many tiny regions.</strong> Raise <SettingLink to="minArea" /> or <SettingLink to="minWidth" />, or choose a larger paper.</li>
  <li><strong>Something important vanished.</strong> Paint over it with the detail brush at a high level, or draw an area around it and choose "One region".</li>
  <li><strong>Two things run together.</strong> Raise <SettingLink to="maxColors" /> or lower <SettingLink to="minColorDistance" />. If they are dark, raise <SettingLink to="shadows" />.</li>
  <li><strong>Changing one part spoils another.</strong> Freeze the part that is finished.</li>
  <li><strong>The regions are right, but every colour change moves them.</strong> Use <a href="#guide/steps">Step by step</a>.</li>
  <li><strong>Two pencils look the same.</strong> Raise <SettingLink to="minColorDistance" />, or join the two colours.</li>
  <li><strong>Lines look wobbly or stepped.</strong> Raise <SettingLink to="outlineSmooth" />.</li>
</ul>

<style>button { font-size: 15px; padding: 9px 18px }</style>
