<script lang="ts">
  import type { Field } from '../engine/schema'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    field: Field; value: unknown; onchange: (v: never, live: boolean) => void; id?: string
    /** Shown when the value differs from the style; puts it back */
    onreset?: () => void
  }
  let { field: f, value, onchange, id = 'f-' + f.key, onreset }: Props = $props()
  const send = (v: unknown, live = false) => onchange(v as never, live)
  function typed(e: Event) {
    const el = e.currentTarget as HTMLInputElement, v = parseFloat(el.value)
    if (Number.isFinite(v)) send(Math.min(f.max!, Math.max(f.min!, v)))
    el.value = String(value)
  }
  const groups = $derived([...new Set(f.options?.map((o) => o.group))])
</script>

<div class="field">
  <div class="name"><label for={id}>{f.label}</label><Help text={f.help} about={f.label} />
    {#if onreset}<button class="reset" title="Changed by you. Click to put it back" aria-label={`Put ${f.label} back`} onclick={onreset}><Icon name="reset" size={13} /></button>{/if}</div>
  {#if f.type === 'range'}
    <span class="num"><input type="number" aria-label={f.label + ', exact value'} min={f.min} max={f.max} step={f.step} value={value as number} onchange={typed} />{#if f.unit}<span>{f.unit}</span>{/if}</span>
    <input class="full" {id} type="range" min={f.min} max={f.max} step={f.step} value={value as number}
      oninput={(e) => send(+e.currentTarget.value, true)} onchange={(e) => send(+e.currentTarget.value)} />
  {:else if f.type === 'toggle'}
    <input {id} type="checkbox" checked={value as boolean} onchange={(e) => send(e.currentTarget.checked)} />
  {:else if f.type === 'color'}
    <input {id} type="color" value={value as string} oninput={(e) => send(e.currentTarget.value, true)} />
  {:else}
    <select class="full" {id} value={value as string} onchange={(e) => send(e.currentTarget.value)}>
      {#each groups as g}
        {#if g}<optgroup label={g}>{#each f.options!.filter((o) => o.group === g) as o}<option value={o.value}>{o.label}</option>{/each}</optgroup>
        {:else}{#each f.options! as o}<option value={o.value}>{o.label}</option>{/each}{/if}
      {/each}
    </select>
  {/if}
</div>

<style>
  .field { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 3px 8px; align-items: center; padding: 6px 0; min-height: 40px }
  .name { display: flex; align-items: center; gap: 6px }
  label { font-weight: 550 }
  .full { grid-column: 1 / -1 }
  .num { display: flex; align-items: center; gap: 4px; color: var(--soft) }
  .num input { width: 60px; text-align: right; color: var(--ink) }
  .num span { min-width: 24px }
  .reset { min-height: 0; width: 20px; height: 20px; padding: 0; display: grid; place-items: center; border: 0; background: transparent; color: var(--accent); position: relative }
  .reset::after { content: ''; position: absolute; inset: -7px }
</style>
