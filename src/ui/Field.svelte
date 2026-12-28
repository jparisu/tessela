<script lang="ts">
  import type { Field } from '../engine/schema'

  interface Props { field: Field; value: unknown; onchange: (v: never, live: boolean) => void; id?: string; help?: boolean }
  let { field: f, value, onchange, id = 'f-' + f.key, help = true }: Props = $props()
  const send = (v: unknown, live = false) => onchange(v as never, live)
  function typed(e: Event) {
    const el = e.currentTarget as HTMLInputElement, v = parseFloat(el.value)
    if (Number.isFinite(v)) send(Math.min(f.max!, Math.max(f.min!, v)))
    el.value = String(value)
  }
  const groups = $derived([...new Set(f.options?.map((o) => o.group))])
</script>

<div class="field">
  <label for={id} title={f.help}>{f.label}</label>
  {#if f.type === 'range'}
    <span class="num"><input type="number" aria-label={f.label + ', exact value'} min={f.min} max={f.max} step={f.step} value={value as number} onchange={typed} />{#if f.unit}<span>{f.unit}</span>{/if}</span>
    <input {id} type="range" min={f.min} max={f.max} step={f.step} value={value as number}
      oninput={(e) => send(+e.currentTarget.value, true)} onchange={(e) => send(+e.currentTarget.value)} />
  {:else if f.type === 'toggle'}
    <input {id} type="checkbox" checked={value as boolean} onchange={(e) => send(e.currentTarget.checked)} />
  {:else if f.type === 'color'}
    <input {id} type="color" value={value as string} oninput={(e) => send(e.currentTarget.value, true)} />
  {:else}
    <select {id} value={value as string} onchange={(e) => send(e.currentTarget.value)}>
      {#each groups as g}
        {#if g}<optgroup label={g}>{#each f.options!.filter((o) => o.group === g) as o}<option value={o.value}>{o.label}</option>{/each}</optgroup>
        {:else}{#each f.options! as o}<option value={o.value}>{o.label}</option>{/each}{/if}
      {/each}
    </select>
  {/if}
  {#if help}<p>{f.help}</p>{/if}
</div>

<style>
  .field { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center; padding: 7px 0 }
  label { font-weight: 550 }
  input[type='range'], select, p { grid-column: 1 / -1 }
  p { color: var(--soft); font-size: 12.5px; line-height: 1.35 }
  .num { display: flex; align-items: center; gap: 4px; color: var(--soft) }
  .num input { width: 62px; text-align: right; color: var(--ink) }
  .num span { min-width: 26px }
</style>
