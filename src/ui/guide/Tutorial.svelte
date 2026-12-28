<script lang="ts">
  import { picture } from './details'
  import SettingLink from './SettingLink.svelte'
  let { sample }: { sample: () => void } = $props()
</script>

{#snippet shot(name: string, alt: string)}{#if picture(name)}<figure><img src={picture(name)} {alt} loading="lazy" /></figure>{/if}{/snippet}

<h2>From a photo to a page you can colour</h2>
<p class="lead">Seven steps, about five minutes. Only the first and the last are needed; the rest make the page better.</p>
<p>Follow along with your own picture or with a sample. You can come back to this guide at any time: your work stays as you left it.</p>
<p><button class="primary" onclick={sample}>Open the Colosseum sample</button></p>

<h3>1. Open an image</h3>
<p>Drop a picture on the page, paste one, or press <strong>Choose an image</strong>. JPG, PNG and WebP all work. The picture never leaves your device.</p>
<p>The best pictures have clear shapes and good light: a face close up, an animal, a building, a drawing. Crowds, and photos full of tiny leaves, give many small regions.</p>
{@render shot('tutorial-1', 'The start screen, with a button to choose an image and three samples')}

<h3>2. Choose a style and a detail level</h3>
<p>Your image is on the left, the result on the right, and the settings beside them. Everything updates while you change it.</p>
<ul>
  <li><strong>Style</strong>: Kids for big shapes, Standard for most pages, Detailed if you have patience.</li>
  <li><SettingLink to="level" />: move it until the page looks right. Left for fewer regions, right for more.</li>
  <li><SettingLink to="maxColors" />: set it to the number of pencils you want to use.</li>
</ul>
<p>Lost? <strong>Reset to defaults</strong> puts all settings back and keeps your changes to the image.</p>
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
<p>The app does not know that a face matters more than a wall. You can tell it, with the tools above the original:</p>
<ul>
  <li><strong>Draw a region</strong> around something, freehand or as a polygon, rectangle or ellipse. It becomes exactly one region. Afterwards, drag it to move it and drag its handles to resize it. Hold <kbd>Shift</kbd> while drawing for a perfect circle or square, and use the arrow keys to move it by a pixel.</li>
  <li><strong>More detail</strong> and <strong>less detail</strong> are brushes. Paint over eyes to keep them, or over a busy background to calm it.</li>
  <li><strong>Crop, rotate and flip</strong> frame the picture.</li>
</ul>
<p>On the result, you can <strong>merge</strong> two neighbours or <strong>split</strong> a region with a line. Every change is listed under <strong>My changes</strong>. <kbd>Ctrl</kbd> + <kbd>Z</kbd> undoes the last one.</p>
{@render shot('tutorial-5', 'An ellipse drawn on the original, with handles to resize it')}

<h3>6. Set up the page</h3>
<p>Open the <strong>Page</strong> tab.</p>
<ul>
  <li><SettingLink to="paper" />: the size of your image, or a paper such as A4, A3 or a photo format. Choose it early, since region sizes are measured on it.</li>
  <li><SettingLink to="legend" />: the list of numbers and colours, below the picture or on its own page.</li>
  <li><SettingLink to="numberSize" /> and <SettingLink to="lineWidth" />: larger for children, smaller for fine work.</li>
</ul>

<h3>7. Download and print</h3>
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
  <li><strong>Something important vanished.</strong> Paint over it with "More detail", or draw a region around it.</li>
  <li><strong>Two things run together.</strong> Raise <SettingLink to="maxColors" /> or lower <SettingLink to="minColorDistance" />. If they are dark, raise <SettingLink to="brightness" />.</li>
  <li><strong>Two pencils look the same.</strong> Raise <SettingLink to="minColorDistance" />, or join the two colours.</li>
  <li><strong>Lines look wobbly or stepped.</strong> Raise <SettingLink to="outlineSmooth" />.</li>
</ul>

<style>button { font-size: 15px; padding: 9px 18px }</style>
