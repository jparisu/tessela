<script lang="ts">
  import { picture } from './details'
  import SettingLink from './SettingLink.svelte'
</script>

{#snippet shot(name: string, alt: string)}{#if picture(name)}<figure><img src={picture(name)} {alt} loading="lazy" /></figure>{/if}{/snippet}

<h2>First the regions, then the colours</h2>
<p class="lead">In <strong>Create</strong>, regions and colours are found together, and a change to one can move the other. <strong>Step by step</strong> separates them: once the regions are right, nothing you do to the colours moves a border.</p>
<p>Use it when the shapes matter to you, or when parts of the picture need different treatment: a calm sky, a detailed figure. For a quick page, Create is simpler.</p>
<p>The two tabs are independent. Each has its own picture, settings and changes. To continue in Step by step with the picture open in Create, press <strong>Use “its name” from Create</strong> on the start screen of this tab. It takes a copy, and the original stays as it is.</p>
<p><a href="#steps">Open Step by step</a></p>

<h3>1. Image</h3>
<p>Get the photo ready. <strong>Crop and size</strong> frames it: crop, <SettingLink to="angle" />, turn, flip, <SettingLink to="resize" />. <strong>Light and colour</strong> changes how it looks, and so what the app sees. Start with <SettingLink to="autoLevels" />, then lift the <SettingLink to="shadows" /> if dark parts run together.</p>

<h3>2. Regions</h3>
<p>Every region is shown in its average colour from the photo. There are no pencils or numbers yet, so look only at the shapes.</p>
<ul>
  <li><SettingLink to="level" /> sets the detail of the whole picture.</li>
  <li>For a part, mark an area on the original and choose <strong>Own detail</strong>, or paint with the detail brush. <strong>One region</strong> makes the area a single region.</li>
  <li><SettingLink to="alike" /> decides whether a soft sky is one region or several bands.</li>
  <li><strong>Merge</strong> and <strong>Cut</strong>, above the result, fix single borders by hand.</li>
</ul>
{@render shot('steps-1', 'The regions step: every region in its average colour, with an area of higher detail')}

<h3>3. Colours</h3>
<p>Now choose the pencils: <SettingLink to="maxColors" />, how different they must be, or your own box. Try anything. The regions stay.</p>
<ul>
  <li>Click a colour to change it everywhere, or a region to change only that one.</li>
  <li>To give a part its own palette, mark it and choose <strong>Own colours</strong>. The sky can have three and the figure ten. Where two parts need nearly the same colour, they share one pencil.</li>
  <li>Neighbours with the same colour keep the border between them. <SettingLink to="joinSame" /> removes those borders, except where you made a cut.</li>
</ul>
{@render shot('steps-2', 'The colours step: the same regions, now with pencils and numbers')}

<h3>4. Page</h3>
<p>Paper, legend, numbers and lines work as in Create. Then press <strong>Download</strong>.</p>

<h3>Freeze what you like</h3>
<p>Regions and colours can be frozen separately or together. What is frozen stays the same through every later change, and is hatched on the original.</p>
<div class="wide"><table>
  <thead><tr><th>To keep</th><th>Do this</th></tr></thead>
  <tbody>
    <tr><td>All regions</td><td>In the Regions step, tick <strong>Freeze all regions</strong></td></tr>
    <tr><td>All colours</td><td>In the Colours step, tick <strong>Freeze all colours</strong></td></tr>
    <tr><td>One region</td><td>Click it in the result, then <strong>Freeze border</strong>, <strong>Freeze colour</strong> or both</td></tr>
    <tr><td>One pencil</td><td>Click it below the result, then <strong>Freeze colour</strong>. Every region that has it now keeps it</td></tr>
    <tr><td>Part of the picture</td><td>Mark it on the original, then <strong>Freeze regions</strong>, <strong>Freeze colours</strong> or both</td></tr>
  </tbody>
</table></div>
<p>Press the same button again to let go. That also works for one region of a larger frozen part: the others stay frozen. Everything frozen is listed under <strong>Changes</strong>.</p>
<p>If you freeze colours but not regions, and the regions then change, each place keeps the colour it had.</p>
{@render shot('steps-3', 'A part of the picture with its regions and colours frozen')}

<style>
  .wide { overflow-x: auto; margin: 0 0 14px }
  table { border-collapse: collapse; font-size: 15px }
  th, td { text-align: left; vertical-align: top; padding: 8px 18px 8px 0; border-bottom: 1px solid var(--line) }
  th { color: var(--soft); font-weight: 600 }
  td:first-child { white-space: nowrap }
</style>
