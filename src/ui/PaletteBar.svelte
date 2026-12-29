<script lang="ts">
  import { contrast, normaliseHex } from '../engine/color'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  import { useApp } from './state.svelte'

  const app = useApp(), steps = app.flow === 'steps'

  const r = $derived(app.result)
  const ink = (h: string) => (contrast('#ffffff', h) > contrast('#111111', h) ? '#ffffff' : '#111111')
  const region = $derived(r && app.selectedRegion >= 0 ? r.regions[app.selectedRegion] : null)
  const index = $derived(region ? region.color : app.pickedIndex)
  const colour = $derived(r && index >= 0 ? r.palette[index] : null)
  const issues = $derived(r?.issues.filter((i) => !i.soft).length ?? 0)
  const many = (n: number) => `${n} region${n === 1 ? '' : 's'}`

  let text = $state('')
  $effect(() => { text = colour?.hex ?? '' })
  const change = (hex: string, live = false, existing = false) => (region ? app.recolourRegion(hex, existing, live) : app.replaceColour(hex, existing))
  function typed() {
    const h = normaliseHex(text)
    if (h) change(h)
    else text = colour?.hex ?? ''
  }
</script>

{#snippet freeze()}
  {#if steps}<span class="hold" role="group" aria-label="Freeze">{#if region}<button class="ice" aria-pressed={region.shape !== 'no'} title="Protect the border of this region from every later change" onclick={() => app.holdPicked('regions', region.shape === 'no')}><Icon name={region.shape === 'no' ? 'unlock' : 'lock'} size={14} />{region.shape === 'no' ? 'Freeze' : 'Frozen'} border</button>{/if}
    {#if !app.bare}{@const on = region ? region.frozen !== 'no' : app.pickedFrozen === 'all'}<button class="ice" aria-pressed={on} title={region ? 'Protect the colour of this region from every later change' : 'Every region that has this colour now keeps it, whatever you change later'} onclick={() => app.holdPicked('colours', !on)}><Icon name={on ? 'lock' : 'unlock'} size={14} />{on ? 'Frozen' : 'Freeze'} colour</button>{/if}</span>
  {:else}  {#if region?.frozen === 'no'}<button class="ice" title="Protect this region from every later change" onclick={() => app.freezeRegion()}><Icon name="lock" size={14} />Freeze</button>
  {:else}<button class="ice" title="Allow changes again to everything frozen together with it" onclick={() => app.unfreezeRegion()}><Icon name="unlock" size={14} />Unfreeze</button>{/if}{/if}
{/snippet}

{#if r && app.bare}
  <div class="bar">
    {#if region}
      <div class="card" role="dialog" aria-label="Selected region">
        <div class="title"><span class="big" style:background={r.palette[region.color].hex}></span>
          <div><strong>Selected region</strong><small>{region.shape === 'all' ? 'Frozen: nothing changes its border.' : region.shape === 'part' ? 'Part of its border is frozen.' : 'To change its shape, use the merge and cut tools above the result.'}</small></div>
          <button class="icon" aria-label="Close" title="Close" onclick={() => app.deselect()}><Icon name="close" size={16} /></button></div>
        <div class="line">{@render freeze()}</div>
      </div>
    {/if}
    <div class="heading"><strong>{many(r.regions.length)}</strong><Help about="Regions" text="Each region is shown in its average colour in the photo. The colours to print are chosen in the next step. Click a region to freeze it." />
      <button class="go" onclick={() => (app.tab = 'colours')}>Choose colours</button></div>
    {#if issues}<p class="warn">{issues} of your changes {issues === 1 ? 'was' : 'were'} not applied. <button onclick={() => (app.tab = 'mine')}>Show</button></p>{/if}
  </div>
{:else if r}
  <div class="bar">
    {#if colour}
      <div class="card" role="dialog" aria-label={region ? 'Selected region' : `Colour ${index + 1}`}>
        <div class="title"><span class="big" style:background={colour.hex} style:color={ink(colour.hex)}>{index + 1}</span>
          <div><strong>{region ? 'Selected region' : `Colour ${index + 1}`}</strong>
            <small>{region ? `Uses colour ${index + 1}${colour.regions > 1 ? `, like ${colour.regions - 1} other${colour.regions > 2 ? 's' : ''} marked softly` : ''}.${region.frozen === 'all' ? ' Frozen: nothing changes it.' : region.frozen === 'part' ? ' Part of it is frozen and stays.' : ' Only this one changes.'}` : `Used in ${many(colour.regions)}${colour.regions > 1 ? '. All of them change' : ''}${app.pickedFrozen === 'all' ? ', but they are frozen' : app.pickedFrozen === 'some' ? ', except the frozen ones' : ''}.`}</small></div>
          <button class="icon" aria-label="Close" title="Close" onclick={() => app.deselect()}><Icon name="close" size={16} /></button></div>
        <div class="line"><span>Change to</span>
          <input type="color" value={colour.hex} aria-label="New colour" oninput={(e) => change(e.currentTarget.value, true)} />
          <input type="text" bind:value={text} aria-label="Colour code" size="8" onchange={typed} onkeydown={(e) => { if (e.key === 'Enter') typed() }} /></div>
        {#if r.palette.length > 1}
          <div class="line top"><span>{region ? 'Or use' : 'Or join with'}</span>
            <div class="mini">{#each r.palette as c, i}{#if i !== index}<button style:background={c.hex} style:color={ink(c.hex)} aria-label={`${region ? 'Use' : 'Join with'} colour ${i + 1}`} onclick={() => change(c.hex, false, true)}>{i + 1}</button>{/if}{/each}</div></div>
          {#if region}<div class="line"><button onclick={() => app.pick(index)}>Change colour {index + 1} everywhere instead</button>{@render freeze()}</div>
          {:else}<div class="line"><button class="remove" onclick={() => app.removeColour()}><Icon name="trash" size={15} />Remove this colour</button><Help about="Remove this colour" text={'Its regions take the closest of the remaining colours.' + (steps && !app.project.params.joinSame ? '' : ' Touching regions that end up with the same colour become one.')} />{#if steps}{@render freeze()}{/if}</div>{/if}
        {/if}
      </div>
    {/if}
    <div class="heading"><strong>Colours on this page</strong><Help about="Colours on this page" text="Click a colour to change it, join it with another or remove it. Click a region in the picture to change only that region. A dot marks colours you chose or changed." />
      <span class="soft" role="status">{many(r.regions.length)}, {r.palette.length} colours{r.unlabelled ? `, ${r.unlabelled} too small for a number` : ''}</span></div>
    <div class="swatches" role="group" aria-label="Colours on this page">
      {#each r.palette as c, i}
        <button style:background={c.hex} style:color={ink(c.hex)} class={!region && index === i ? 'on' : ''} aria-pressed={!region && index === i}
          title={`${i + 1}: ${c.hex}, ${many(c.regions)}${c.origin === 'locked' ? ', from your colours' : c.origin === 'edited' ? ', changed by you' : ''}. Click to change`}
          onclick={() => (!region && index === i ? app.deselect() : app.pick(i))}>{i + 1}{#if c.origin !== 'auto'}<b aria-hidden="true"></b>{/if}</button>
      {/each}
    </div>
    {#if issues}<p class="warn">{issues} of your changes {issues === 1 ? 'was' : 'were'} not applied. <button onclick={() => (app.tab = 'mine')}>Show</button></p>{/if}
  </div>
{/if}

<style>
  .bar { border-top: 1px solid var(--line); padding: 8px 12px 10px; display: grid; gap: 4px; position: relative; background: var(--panel) }
  .heading { display: flex; align-items: center; gap: 7px; flex-wrap: wrap }
  .soft { color: var(--soft); font-size: 12.5px; margin-left: auto }
  .swatches { display: flex; flex-wrap: wrap; gap: 5px; max-height: 118px; overflow-y: auto; padding: 4px }
  .swatches button, .mini button { font-weight: 650; padding: 0; border-color: color-mix(in srgb, var(--ink) 30%, transparent) }
  .swatches button { width: 36px; position: relative }
  .swatches button:hover, .mini button:hover { outline: 2px solid var(--focus); outline-offset: 1px }
  .swatches button.on { outline: 3px solid var(--accent); outline-offset: 1px }
  .mini { display: flex; flex-wrap: wrap; gap: 4px; flex: 1; max-height: 100px; overflow-y: auto; padding: 3px }
  .mini button { width: 28px; min-height: 28px; font-size: 12.5px }
  b { position: absolute; right: 3px; top: 3px; width: 6px; height: 6px; border-radius: 50%; background: currentColor }
  /* In the flow, never over the picture: the selected region must stay visible */
  .card { display: flex; flex-wrap: wrap; gap: 9px 18px; align-items: center; padding-bottom: 9px; margin-bottom: 4px; border-bottom: 1px solid var(--line); position: relative }
  .title { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: center; flex: 1 1 100% }
  .big { width: 40px; height: 40px; border-radius: 8px; display: grid; place-items: center; font-weight: 700; font-size: 17px; border: 1px solid var(--line) }
  small { display: block; color: var(--soft); font-size: 12.5px }
  .line { display: flex; align-items: center; gap: 8px }
  .line.top { align-items: flex-start }
  .line.top > span { padding-top: 7px }
  .line.top { flex: 1 1 260px }
  .line > span { flex: none; color: var(--soft) }
  .hold { display: flex; flex-wrap: wrap; gap: 6px }
  .go { margin-left: auto; min-height: 30px; padding-block: 3px }
  .ice { display: flex; align-items: center; gap: 6px }
  .remove { display: flex; align-items: center; gap: 7px; color: var(--warn) }
  /* Little room: the card takes the place of the colour list */
  @media (max-width: 900px) { .card + .heading, .card + .heading + .swatches { display: none } .card { border: 0; margin: 0; padding: 0; gap: 7px 14px } }
  .warn { color: var(--warn); font-weight: 600; font-size: 12.5px }
  .warn button { min-height: 24px; padding: 0 8px }
</style>
