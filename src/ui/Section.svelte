<script lang="ts">
  import type { Snippet } from 'svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  interface Props { name: string; hint: string; open: boolean; changed?: number; onreset?: () => void; children: Snippet }
  let { name, hint, open = $bindable(), changed = 0, onreset, children }: Props = $props()
  const id = $props.id()
</script>

<section>
  <div class="head">
    <h3><button aria-expanded={open} aria-controls={id} onclick={() => (open = !open)}><span class={['arrow', open && 'down']}><Icon name="expand" size={15} /></span>{name}</button></h3>
    <Help text={hint} about={name} />
    <span class="grow"></span>
    {#if changed}<button class="back" title={`Put ${name} back to the style's settings`} onclick={onreset}><Icon name="reset" size={13} />{changed} changed</button>{/if}
  </div>
  {#if open}<div {id} class="body">{@render children()}</div>{/if}
</section>

<style>
  section { border-top: 1px solid var(--line) }
  .head { display: flex; align-items: center; gap: 6px; min-height: 44px }
  h3 { font-size: 14px }
  h3 button { border: 0; background: transparent; padding: 6px 4px 6px 0; font-weight: 650; white-space: nowrap; display: flex; align-items: center; gap: 6px }
  h3 button:hover:not(:disabled) { background: transparent; color: var(--focus) }
  .arrow { display: grid; transition: transform .12s }
  .arrow.down { transform: rotate(90deg) }
  .grow { flex: 1 }
  .back { white-space: nowrap; flex: none; min-height: 26px; padding: 1px 8px; font-size: 12px; display: flex; align-items: center; gap: 5px; color: var(--accent); border-color: currentColor; background: transparent }
  .body { padding: 0 0 12px 21px }
  @media (prefers-reduced-motion: reduce) { .arrow { transition: none } }
</style>
