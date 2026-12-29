<script lang="ts">
  import type { Area } from '../engine/types'
  import Icon from './Icon.svelte'
  import { aspects, useApp } from './state.svelte'

  const app = useApp(), steps = app.flow === 'steps'

  let { area }: { area: Area } = $props()
  const main = $derived(app.project.params.level)
  const held = $derived(aspects(area.frozen))
  const use = $derived(held.includes('regions') ? 'frozen' : area.use)
  const level = $derived(area.level ?? main)
  const text = $derived(steps && area.frozen ? `${held.length === 2 ? 'Regions and colours stay as they are' : held[0] === 'regions' ? 'The regions stay as they are, their colours may change' : 'New regions here take the colours of now'}.`
    : use === 'frozen' ? 'Regions and colours stay as they are here, whatever you change.'
    : use === 'single' ? 'All of it is one region.'
    : use === 'detail' ? '' : 'What is this area for?')

  function detail() {
    if (area.use === 'detail') return app.changeArea(area.id, { use: 'none' })
    // Start with a visible difference: more inside a shape, less around it
    app.changeArea(area.id, { use: 'detail', level: area.level ?? Math.min(100, Math.max(0, main + (area.covers === 'inside' ? 25 : -25))) })
  }
</script>

<div class="card" role="group" aria-label={app.nameOf(area)}>
  <div class="top"><strong>{app.nameOf(area)}</strong><span>{text}</span>
    <button class="icon" title="Delete this area" aria-label="Delete this area" onclick={() => app.removeArea(area.id)}><Icon name="trash" size={16} /></button>
    <button class="icon" title="Done" aria-label="Done" onclick={() => (app.areaId = null)}><Icon name="close" size={16} /></button></div>
  <div class="row">
    {#if steps}
      {#if use !== 'frozen'}<div class="uses" role="group" aria-label="What this area is for">
        <button aria-pressed={use === 'single'} title="Make everything in it a single region" onclick={() => app.changeArea(area.id, { use: use === 'single' ? 'none' : 'single' })}>One region</button>
        <button aria-pressed={use === 'detail'} title="Give it more or less detail than the rest" onclick={detail}>Own detail</button>
      </div>{/if}
      {#if !app.stop && !held.includes('colours')}<button aria-pressed={!!area.colors} title="Choose the colours of this part on their own, with their own maximum" onclick={() => app.changeArea(area.id, { colors: area.colors ? undefined : 6 })}>Own colours</button>{/if}
      <div class="uses" role="group" aria-label="Freeze">
        {#each app.stop ? ['regions'] as const : ['regions', 'colours'] as const as what}{@const on = held.includes(what)}<button aria-pressed={on} title={what === 'regions' ? 'Protect the borders here from every later change' : 'Protect the colours here from every later change'} onclick={() => app.holdArea(area.id, what, !on)}><Icon name={on ? 'lock' : 'unlock'} size={14} />{on ? 'Frozen' : 'Freeze'} {what}</button>{/each}
      </div>
      {#if area.points.length && !area.frozen}{@render invert()}{/if}
    {:else if use === 'frozen'}
      <button onclick={() => app.unfreezeArea(area.id)}><Icon name="unlock" size={15} />Unfreeze</button>
    {:else}
      <div class="uses" role="group" aria-label="What this area is for">
        <button aria-pressed={use === 'single'} title="Make everything in it a single region" onclick={() => app.changeArea(area.id, { use: use === 'single' ? 'none' : 'single' })}>One region</button>
        <button aria-pressed={use === 'detail'} title="Give it more or less detail than the rest" onclick={detail}>Own detail</button>
        <button title="Protect its regions and colours from every later change" onclick={() => app.freezeArea(area.id)}><Icon name="lock" size={14} />Freeze</button>
      </div>
      {#if area.points.length}{@render invert()}{/if}
    {/if}
  </div>
  {#snippet invert()}<button aria-pressed={area.covers === 'outside'} title="Use everything outside this shape instead of the inside" onclick={() => app.changeArea(area.id, { covers: area.covers === 'outside' ? 'inside' : 'outside' })}><Icon name="invert" size={15} /><span>Invert</span></button>{/snippet}
  {#if area.colors && !app.stop && !held.includes('colours')}
    <div class="row"><label class="level"><span>Up to</span><input type="range" min="1" max="30" step="1" value={area.colors} aria-label="Most colours in this area"
      oninput={(e) => app.changeArea(area.id, { colors: +e.currentTarget.value }, 'colors' + area.id, true)} onchange={(e) => app.changeArea(area.id, { colors: +e.currentTarget.value }, 'colors' + area.id)} /><output>{area.colors}</output></label>
      <small title="Nearly equal colours elsewhere in the picture become one pencil">colours here</small></div>
  {/if}
  {#if use === 'detail'}
    <div class="row">
      <label class="level"><span>Detail</span><input type="range" min="0" max="100" step="1" value={level} aria-label="Detail level of this area"
        oninput={(e) => app.changeArea(area.id, { level: +e.currentTarget.value }, 'level' + area.id, true)} onchange={(e) => app.changeArea(area.id, { level: +e.currentTarget.value }, 'level' + area.id)} /><output>{level}</output></label>
      {#if area.level === null || level === main}<small>Same as the picture</small>
      {:else}<button class="same" title="Use the same level as the picture" onclick={() => app.changeArea(area.id, { level: null })}>Picture: {main}</button>{/if}
    </div>
    <label class="check"><input type="checkbox" checked={area.outline} onchange={(e) => app.changeArea(area.id, { outline: e.currentTarget.checked })} />Keep its outline: no region crosses it</label>
  {/if}
</div>

<style>
  .card { border-top: 1px solid var(--line); background: var(--panel); padding: 7px 12px 10px; display: grid; gap: 7px }
  .top { display: flex; align-items: center; gap: 2px 8px; min-height: 32px }
  .top strong { white-space: nowrap }
  .top span, small { color: var(--soft); font-size: 12.5px; flex: 1; line-height: 1.3 }
  .row { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center }
  .row button:not(.icon) { display: flex; align-items: center; gap: 6px; padding-inline: 10px }
  .uses { display: flex }
  .uses button { border-radius: 0; margin-left: -1px }
  .uses button:first-child { border-radius: 7px 0 0 7px; margin-left: 0 }
  .uses button:last-child { border-radius: 0 7px 7px 0 }
  .level { display: flex; align-items: center; gap: 8px; flex: 1 1 180px }
  .level input { flex: 1; min-width: 80px }
  .level output { min-width: 26px; font-variant-numeric: tabular-nums; font-weight: 600 }
  small { flex: none }
  .row .same { min-height: 28px; font-size: 12.5px; padding-inline: 8px }
  .top button { min-height: 28px; height: 28px }
  @media (max-width: 380px) { .row button span { display: none } .row button { padding-inline: 8px } }
  .check { display: flex; align-items: center; gap: 7px }
</style>
