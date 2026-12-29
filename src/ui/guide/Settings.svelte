<script lang="ts">
  import { FIELDS, SECTIONS, STEPS, STYLES, styleParams, type Field } from '../../engine/schema'
  import { DETAILS, picture, STEP_NAMES } from './details'

  const styles = STYLES.map((s) => ({ name: s.name, p: styleParams(s.id) }))
  const show = (f: Field, v: unknown) =>
    f.type === 'toggle' ? (v ? 'on' : 'off') : f.type === 'choice' ? f.options!.find((o) => o.value === v)!.label : `${v}${f.unit ? (f.unit === '%' ? '' : ' ') + f.unit : ''}`
  /** One value when the styles agree, otherwise one for each */
  function start(f: Field) {
    const v = styles.map((s) => show(f, s.p[f.key]))
    return v.every((x) => x === v[0]) ? v[0] : styles.map((s, i) => `${s.name} ${v[i]}`).join(', ')
  }
  const range = (f: Field) => (f.type === 'range' ? `${show(f, f.min)} to ${show(f, f.max)}` : '')
</script>

<h2>Every setting, and what it does</h2>
<p class="lead">Start with a style and the detail level. The rest is here for when you want something specific.</p>
<p>Settings are remembered in your browser and used for the next image, except those under "Crop and size". Create and Step by step each remember their own. A marked setting differs from the chosen style; click the arrow beside it to put it back. Sizes are in millimetres on paper, because what matters is whether a pencil fits.</p>

<h3>Style</h3>
<p>A starting point for the detail level, colours, lines and numbers. You can change anything afterwards.</p>
<ul>{#each STYLES as s}<li><strong>{s.name}</strong>: {s.hint.charAt(0).toLowerCase() + s.hint.slice(1)}.</li>{/each}</ul>

{#each SECTIONS as s (s.id)}
  <h3>{s.name}</h3>
  <p>{s.hint} <span class="where">In Create under {s.tab === 'picture' ? 'Picture' : 'Page'}, in Step by step under {STEPS.find((x) => x.id === s.step)!.name}.</span></p>
  {#each FIELDS.filter((f) => f.section === s.id) as f (f.key)}
    {@const d = DETAILS[f.key as keyof typeof DETAILS]}
    <article id={`guide-${f.key}`} tabindex="-1">
      <h4>{f.label}</h4>
      <p>{f.help} {d.more}</p>
      {#if d.pictures}<div class="compare">{#each d.pictures as x}<figure><img src={picture(x.src)} alt="" loading="lazy" /><figcaption>{x.name}</figcaption></figure>{/each}</div>{/if}
      <p class="facts">{#if f.flow === 'steps'}<strong>Only in Step by step</strong>{/if}{#if range(f)}<span>Range: {range(f)}</span>{/if}<span>Starts at: {start(f)}</span><span>Used in: <a href={`#guide/algorithms/${d.step}`}>{STEP_NAMES[d.step]}</a></span></p>
    </article>
  {/each}
  {#if s.id === 'colours'}
    <article id="guide-own" tabindex="-1">
      <h4>Your own colours</h4>
      <p>For when you already have the pencils. <strong>Automatic</strong> lets the app choose. <strong>Include</strong> always uses your colours and adds others up to the maximum. <strong>Only mine</strong> uses nothing else, and picks the most useful ones if you have more than the maximum. Add colours one by one, pick them from the image, load a box of 12 or 24, or paste codes such as #d8412f.</p>
      <p class="facts"><span>Starts at: Automatic</span><span>Used in: <a href="#guide/algorithms/palette">{STEP_NAMES.palette}</a></span></p>
    </article>
  {/if}
{/each}

<h3>Changes to one image</h3>
<p>Areas, detail marks, frozen parts, and changes to single colours or regions are not settings. They belong to the open image and are listed under "My changes" ("Changes" in Step by step), where each can be removed. See <a href="#guide/algorithms/edits">how they are kept</a> when a setting changes.</p>

<style>
  article { padding: 16px 0 4px; border-top: 1px solid var(--line) }
  article h4 { margin-bottom: 4px }
  .facts { display: flex; flex-wrap: wrap; gap: 2px 20px; font-size: 14px; color: var(--soft); margin-top: 10px; max-width: none }
  .where { color: var(--soft) }
</style>
