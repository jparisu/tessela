<script lang="ts">
  import { tick } from 'svelte'
  import Algorithms from './Algorithms.svelte'
  import Settings from './Settings.svelte'
  import Steps from './Steps.svelte'
  import Tutorial from './Tutorial.svelte'

  /** `place` is what follows #guide/ in the address: a chapter, and optionally an item in it */
  let { place, sample }: { place: string; sample: () => void } = $props()
  const chapters = [{ id: 'tutorial', name: 'Tutorial' }, { id: 'steps', name: 'Step by step' }, { id: 'settings', name: 'All settings' }, { id: 'algorithms', name: 'How it works' }]
  const chapter = $derived(chapters.find((c) => c.id === place.split('/')[0])?.id ?? 'tutorial')
  let page: HTMLDivElement
  $effect(() => {
    const item = place.split('/')[1]
    void tick().then(() => {
      const el = item && document.getElementById(`guide-${item}`)
      if (el) { el.scrollIntoView(); el.focus({ preventScroll: true }) } else page.scrollTop = 0
    })
  })
</script>

<div class="guide" bind:this={page}>
  <nav aria-label="Guide">{#each chapters as c}<a href={`#guide/${c.id}`} aria-current={chapter === c.id ? 'page' : undefined}>{c.name}</a>{/each}</nav>
  <main>
    {#if chapter === 'settings'}<Settings />{:else if chapter === 'steps'}<Steps />{:else if chapter === 'algorithms'}<Algorithms />{:else}<Tutorial {sample} />{/if}
    <footer>Tessela is open source under the Apache License 2.0. <a href="https://github.com/jparisu/tessela">Source code on GitHub</a></footer>
  </main>
</div>

<style>
  .guide { position: absolute; inset: 0; overflow-y: auto; background: var(--panel); font-size: 16px; line-height: 1.6; scroll-padding-top: 64px; z-index: 2 }
  nav { position: sticky; top: 0; z-index: 1; background: var(--panel); border-bottom: 1px solid var(--line); display: flex; justify-content: center; padding: 0 8px }
  nav a { padding: 11px 14px 8px; border-bottom: 3px solid transparent; color: var(--soft); text-decoration: none; font-weight: 600; font-size: 15px }
  @media (max-width: 480px) { nav { justify-content: flex-start; overflow-x: auto } nav a { padding-inline: 9px; white-space: nowrap; font-size: 14px } }
  nav a:hover { color: var(--ink) }
  nav a[aria-current] { color: var(--ink); border-bottom-color: var(--accent) }
  main { max-width: 860px; margin: 0 auto; padding: clamp(24px, 4vw, 44px) clamp(16px, 4vw, 32px) 60px }
  footer { margin-top: 56px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--soft); font-size: 14px }
  /* Shared by the chapters */
  .guide :global {
    h2 { font-size: clamp(27px, 4vw, 36px); line-height: 1.15; text-wrap: balance; margin-bottom: 12px }
    h3 { font-size: 22px; line-height: 1.25; margin: 48px 0 8px }
    h4 { font-size: 17px; margin: 0 }
    p, li { max-width: 68ch }
    p { margin: 0 0 12px }
    .lead { font-size: 18px; color: var(--soft) }
    ul, ol { padding-left: 22px; margin: 0 0 12px }
    li { margin-bottom: 5px }
    img { max-width: 100%; height: auto; display: block; border-radius: 6px; border: 1px solid var(--line) }
    figure { margin: 16px 0 20px }
    figcaption { font-size: 14px; color: var(--soft); margin-top: 5px }
    .compare { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 12px }
    .compare figure { margin: 0 }
    .compare img { width: 100% }
    kbd { font: inherit; font-size: .88em; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 5px; padding: 0 6px; background: var(--raised) }
    [tabindex='-1']:focus { outline: 0 }
  }
</style>
