<script lang="ts">
  let { text, about }: { text: string; about: string } = $props()
  let button: HTMLButtonElement
  let bubble: HTMLDivElement
  let pinned = false

  function show() {
    if (bubble.matches(':popover-open')) return
    bubble.showPopover()
    const b = button.getBoundingClientRect(), w = bubble.offsetWidth, h = bubble.offsetHeight
    bubble.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.left + b.width / 2 - w / 2)) + 'px'
    bubble.style.top = (b.bottom + h + 12 < innerHeight ? b.bottom + 6 : Math.max(8, b.top - h - 6)) + 'px'
  }
  const hide = () => { pinned = false; if (bubble.matches(':popover-open')) bubble.hidePopover() }
</script>

<svelte:window onscrollcapture={hide} />
<button bind:this={button} type="button" class="help" aria-label={`Help: ${about}`}
  onpointerenter={(e) => { if (e.pointerType === 'mouse') show() }} onpointerleave={(e) => { if (e.pointerType === 'mouse' && !pinned) hide() }}
  onfocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show() }} onblur={hide}
  onclick={() => { if (pinned) hide(); else { pinned = true; show() } }} onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); hide() } }}>?</button>
<div bind:this={bubble} popover="manual" role="tooltip" class="bubble">{text}</div>

<style>
  .help { min-height: 0; width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 1px solid var(--soft); background: transparent; color: var(--soft); font-size: 11.5px; font-weight: 700; line-height: 1; flex: none; position: relative; cursor: help }
  .help::after { content: ''; position: absolute; inset: -8px }
  .help:hover:not(:disabled) { background: var(--brand); color: var(--brand-ink); border-color: var(--brand) }
  .bubble { position: fixed; inset: auto; margin: 0; max-width: 270px; padding: 9px 12px; border: 0; border-radius: 8px; background: var(--ink); color: var(--panel); font-size: 13px; font-weight: 400; line-height: 1.4; box-shadow: 0 6px 24px rgb(0 0 0 / .3); pointer-events: none }
</style>
