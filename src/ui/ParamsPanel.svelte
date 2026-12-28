<script lang="ts">
  import { normaliseHex } from '../engine/color'
  import { FIELDS, GROUPS, PRESETS } from '../engine/schema'
  import type { Edit } from '../engine/types'
  import Field from './Field.svelte'
  import Icon from './Icon.svelte'
  import { app } from './state.svelte'

  let advanced = $state(false)
  let newColour = $state('#d8412f')
  let paste = $state('')
  const p = $derived(app.project.params)
  const shown = (simple: boolean) => FIELDS.filter((f) => !!f.simple === simple && (!f.when || f.when(p)))

  // Everyday pencil sets. Real brands differ slightly; exact values can be pasted instead.
  const BOXES: Record<string, string[]> = {
    '12 pencils': ['#ffffff', '#1c1c1c', '#fbe04b', '#f39330', '#d8302f', '#f0a3b5', '#7d3f98', '#1f4fa3', '#58b0e3', '#1e7d3f', '#8cc63f', '#7a4a28'],
    '24 pencils': ['#ffffff', '#1c1c1c', '#8b8f94', '#c9ccd0', '#fff29a', '#fbe04b', '#f7b733', '#f39330', '#e8562c', '#d8302f', '#9c1f2e', '#f0a3b5', '#e0559a', '#7d3f98', '#b497d6', '#26306e', '#1f4fa3', '#58b0e3', '#7fd0cf', '#1e7d3f', '#8cc63f', '#6b7a2e', '#f3cfa8', '#7a4a28'],
  }
  function add(list: string[]) {
    const next = [...new Set([...p.lockedColors, ...list])]
    app.patch({ lockedColors: next, colorMode: p.colorMode === 'auto' ? 'mixed' : p.colorMode })
  }
  function addPasted() {
    const parts = paste.split(/[\s,;]+/).filter(Boolean), good = parts.map(normaliseHex).filter((c) => c !== null)
    if (good.length) { add(good); paste = '' }
    if (good.length < parts.length) app.fail(new Error('Some colours were not understood. Use codes such as #d8412f, separated by spaces.'))
  }
  const describe = (e: Edit) => e.kind === 'palette' ? 'Colour replaced' : e.kind === 'region' ? 'Region recoloured' : e.kind === 'merge' ? 'Regions merged' : 'Region split'
  const issue = (id: string) => app.result?.issues.find((i) => i.id === id)?.message
  const mine = $derived(app.project.edits.length + app.project.drawn.length + app.project.strokes.length)
</script>

{#snippet control(f: (typeof FIELDS)[number])}
  <Field field={f} value={p[f.key]} help={advanced || !!f.simple} onchange={(v, live) => app.set(f.key, v, live)} />
{/snippet}

<div class="scroll">
  <div class="presets" role="group" aria-label="Style">
    {#each PRESETS as s}<button aria-pressed={app.preset === s.id} title={s.hint} onclick={() => app.applyPreset(s.id)}>{s.name}</button>{/each}
  </div>
  <p class="note">{PRESETS.find((s) => s.id === app.preset)?.hint ?? 'Your own mix of settings'}</p>

  {#each shown(true) as f (f.key)}{@render control(f)}{/each}

  <section>
    <h3>Your colours</h3>
    <div class="modes" role="group" aria-label="How to use your colours">
      {#each [['auto', 'Automatic'], ['mixed', 'Include mine'], ['only', 'Only mine']] as [id, name]}
        <button aria-pressed={p.colorMode === id} onclick={() => app.set('colorMode', id as 'auto')}>{name}</button>
      {/each}
    </div>
    {#if p.colorMode !== 'auto'}
      <p class="note">{p.colorMode === 'mixed' ? 'These are always used; the app chooses the rest.' : `Only these are used, up to the maximum of ${p.maxColors}.`}</p>
      {#if p.lockedColors.length}
        <ul class="chips">
          {#each p.lockedColors as c, i (c)}
            <li><input type="color" value={c} aria-label={`Change ${c}`} onchange={(e) => app.patch({ lockedColors: [...new Set(p.lockedColors.map((x, k) => (k === i ? e.currentTarget.value : x)))] })} />
              <button class="icon" aria-label={`Remove ${c}`} title="Remove" onclick={() => app.patch({ lockedColors: p.lockedColors.filter((x) => x !== c) })}><Icon name="close" size={13} /></button></li>
          {/each}
        </ul>
      {:else}<p class="note">No colours yet, so the app still chooses them all.</p>{/if}
      <div class="add"><input type="color" bind:value={newColour} aria-label="New colour" /><button onclick={() => add([newColour])}>Add colour</button>
        {#if p.lockedColors.length}<button onclick={() => app.patch({ lockedColors: [] })}>Clear</button>{/if}</div>
      <div class="add">{#each Object.entries(BOXES) as [name, list]}<button onclick={() => app.patch({ lockedColors: list, colorMode: 'only' })}>{name}</button>{/each}</div>
      <form class="add" onsubmit={(e) => { e.preventDefault(); addPasted() }}><input type="text" bind:value={paste} placeholder="#d8412f #1f4fa3" aria-label="Paste colour codes" /><button disabled={!paste.trim()}>Add codes</button></form>
    {/if}
  </section>

  {#if mine}
    <section>
      <h3>Your changes</h3>
      <ul class="list">
        {#each app.project.drawn as d, i (d.id)}
          <li><span>Drawn region {i + 1}</span>
            <select aria-label={`Drawn region ${i + 1}`} value={d.mode} onchange={(e) => app.commit({ ...app.project, drawn: app.project.drawn.map((x) => (x === d ? { ...d, mode: e.currentTarget.value as 'single' } : x)) })}>
              <option value="single">One region</option><option value="border">Divide inside</option></select>
            <button class="icon" aria-label="Remove" title="Remove" onclick={() => app.commit({ ...app.project, drawn: app.project.drawn.filter((x) => x !== d) })}><Icon name="trash" size={15} /></button></li>
        {/each}
        {#if app.project.strokes.length}
          <li><span>Detail marks</span><button class="icon" aria-label="Remove detail marks" title="Remove" onclick={() => app.commit({ ...app.project, strokes: [] })}><Icon name="trash" size={15} /></button></li>
        {/if}
        {#each app.project.edits as e (e.id)}
          <li class={issue(e.id) ? 'bad' : ''}>
            <span>{describe(e)}
              {#if e.kind === 'palette'}<i style:background={e.from}></i> to <i style:background={e.to}></i>{:else if e.kind === 'region'} <i style:background={e.color}></i>{/if}
              {#if issue(e.id)}<small>Not applied: {issue(e.id)}</small>{/if}</span>
            <button class="icon" aria-label="Remove this change" title="Remove this change" onclick={() => app.removeEdit(e.id)}><Icon name="trash" size={15} /></button></li>
        {/each}
      </ul>
    </section>
  {/if}

  <section>
    <button class="wide" aria-expanded={advanced} onclick={() => (advanced = !advanced)}>{advanced ? 'Hide' : 'Show'} advanced settings</button>
    {#if advanced}
      {#each GROUPS as g}
        <details open={g === 'Regions'}><summary>{g}</summary>{#each shown(false).filter((f) => f.group === g) as f (f.key)}{@render control(f)}{/each}</details>
      {/each}
      <button class="wide" onclick={() => app.resetParams()}>Reset all settings</button>
    {/if}
  </section>
</div>

<style>
  .scroll { overflow-y: auto; padding: 12px 14px 24px; flex: 1; min-height: 0; scrollbar-gutter: stable }
  .presets, .modes { display: grid; grid-template-columns: repeat(3, 1fr) }
  .presets button, .modes button { border-radius: 0; margin-left: -1px; padding-inline: 4px }
  .presets button:first-child, .modes button:first-child { border-radius: 7px 0 0 7px; margin-left: 0 }
  .presets button:last-child, .modes button:last-child { border-radius: 0 7px 7px 0 }
  .note { color: var(--soft); font-size: 12.5px; margin: 5px 0 6px }
  section { border-top: 1px solid var(--line); margin-top: 10px; padding-top: 12px }
  h3 { font-size: 14px; margin-bottom: 8px }
  ul { list-style: none; margin: 0; padding: 0 }
  .chips { display: flex; flex-wrap: wrap; gap: 6px }
  .chips li { display: flex; align-items: center; border: 1px solid var(--line); border-radius: 7px }
  .chips input { border: 0; width: 34px }
  .chips button { width: 24px; min-height: 30px }
  .add { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; align-items: center }
  .add input[type='text'] { flex: 1 1 110px }
  .list li { display: flex; align-items: center; gap: 6px; padding: 3px 0 }
  .list span { flex: 1 }
  .list select { width: auto }
  .list i { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid var(--line); vertical-align: -2px }
  .list small { display: block; color: var(--warn) }
  .bad { border-left: 3px solid var(--warn); padding-left: 8px !important }
  .wide { width: 100% }
  details { border-bottom: 1px solid var(--line); padding: 8px 0 }
  summary { font-weight: 600; cursor: pointer; padding: 4px 0 }
  .wide + details { margin-top: 6px }
  details + .wide { margin-top: 12px }
</style>
