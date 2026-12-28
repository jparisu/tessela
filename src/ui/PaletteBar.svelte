<script lang="ts">
  import { contrast, normaliseHex } from '../engine/color'
  import Icon from './Icon.svelte'
  import { app } from './state.svelte'

  let editing = $state<number | null>(null)
  let text = $state('')
  const r = $derived(app.result)
  const ink = (h: string) => (contrast('#ffffff', h) > contrast('#111111', h) ? '#ffffff' : '#111111')
  const region = $derived(r && app.selectedRegion >= 0 ? r.regions[app.selectedRegion] : null)
  const current = $derived(region ? region.color : editing)
  const swatch = $derived(r && current !== null ? r.palette[current] : null)
  $effect(() => { text = swatch?.hex ?? '' })
  $effect(() => { if (region) editing = null })
  $effect(() => { app.highlightColor = region ? null : editing })

  function use(hex: string, fromPalette: boolean) {
    if (!r || current === null || hex === swatch?.hex) return
    if (region) app.recolourRegion(app.selectedRegion, hex, fromPalette)
    else { app.replaceColour(current, hex); if (fromPalette) editing = null }
  }
  function tapSwatch(i: number) {
    if (region) use(r!.palette[i].hex, true)
    else editing = editing === i ? null : i
  }
  function typed() {
    const h = normaliseHex(text)
    if (h) use(h, false)
    else text = swatch?.hex ?? ''
  }
</script>

{#if r}
  <div class="bar">
    <div class="swatches" role="group" aria-label={region ? 'Choose a colour for the selected region' : 'Colours'}>
      {#each r.palette as c, i}
        <button style:background={c.hex} style:color={ink(c.hex)} aria-pressed={current === i} class={current === i ? 'on' : ''}
          title={`${i + 1}: ${c.hex}, ${c.regions} region${c.regions === 1 ? '' : 's'}${c.origin === 'locked' ? ', from your colours' : c.origin === 'edited' ? ', changed by you' : ''}`}
          onclick={() => tapSwatch(i)}>{i + 1}{#if c.origin !== 'auto'}<b aria-hidden="true"></b>{/if}</button>
      {/each}
    </div>
    {#if swatch && current !== null}
      <div class="edit">
        <strong>{region ? `Selected region: number ${current + 1}` : `Colour ${current + 1}, ${swatch.regions} region${swatch.regions === 1 ? '' : 's'}`}</strong>
        <span class="soft">{region ? 'Pick a number above, or another colour:' : 'Change it everywhere:'}</span>
        <input type="color" value={swatch.hex} aria-label="Colour" onchange={(e) => use(e.currentTarget.value, false)} />
        <input type="text" bind:value={text} aria-label="Colour code" size="8" onchange={typed} />
        {#if !region}
          <label class="soft">or join with
            <select value="" aria-label="Join with another colour" onchange={(e) => use(r!.palette[+e.currentTarget.value].hex, true)}>
              <option value="" disabled>number…</option>
              {#each r.palette as c, i}{#if i !== current}<option value={i}>{i + 1}</option>{/if}{/each}
            </select></label>
          {#if swatch.editId}<button onclick={() => { app.removeEdit(swatch!.editId!); editing = null }}>Undo this change</button>{/if}
        {/if}
        <button class="icon" aria-label="Close" title="Close" onclick={() => { app.selected = null; editing = null }}><Icon name="close" size={15} /></button>
      </div>
    {/if}
    <p class="soft" role="status">{r.regions.length} regions, {r.palette.length} colours{r.palette.length < app.project.params.maxColors ? ` (maximum ${app.project.params.maxColors})` : ''}{r.unlabelled ? `, ${r.unlabelled} too small for a number` : ''}
      {#if r.issues.length}<span class="warn">{r.issues.length} of your changes no longer {r.issues.length === 1 ? 'fits' : 'fit'}. See "Your changes".</span>{/if}</p>
  </div>
{/if}

<style>
  .bar { border-top: 1px solid var(--line); padding: 8px 12px; display: grid; gap: 7px }
  .swatches { display: flex; flex-wrap: wrap; gap: 4px; max-height: 118px; overflow-y: auto; padding: 3px }
  .swatches button { width: 36px; padding: 0; font-weight: 650; border-color: color-mix(in srgb, var(--ink) 30%, transparent); position: relative }
  .swatches button.on { outline: 3px solid var(--accent); outline-offset: 1px }
  b { position: absolute; right: 3px; top: 3px; width: 6px; height: 6px; border-radius: 50%; background: currentColor }
  .edit { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center }
  .edit label { display: flex; align-items: center; gap: 6px }
  .edit select { width: auto }
  .edit .icon { margin-left: auto }
  .soft { color: var(--soft) }
  p { font-size: 12.5px }
  .warn { color: var(--warn); font-weight: 600 }
</style>
