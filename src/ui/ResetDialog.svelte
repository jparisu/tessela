<script lang="ts">
  import Icon from './Icon.svelte'
  import { useApp } from './state.svelte'

  const app = useApp()
  let dialog: HTMLDialogElement
  let changes = $state(false), settings = $state(false)
  const count = $derived(app.changeCount)
  const mine = $derived(changes && count > 0), rest = $derived(settings && app.settingsChanged)

  /** What is ticked at first: only the changes when asked from their list, otherwise all there is to reset */
  export function open(only?: 'changes') {
    changes = count > 0
    settings = only !== 'changes' && app.settingsChanged
    dialog.showModal()
  }
  const some = (n: number, one: string, many = one + 's') => (n ? [`${n} ${n === 1 ? one : many}`] : [])
  const list = $derived.by(() => {
    const { areas, strokes, edits } = app.project, of = (...k: string[]) => edits.filter((e) => k.includes(e.kind)).length
    const parts = [
      ...(app.framed ? ['framing (crop, turn or size)'] : []), ...some(areas.filter((a) => !a.frozen).length, 'area'), ...some(app.frozenCount, 'frozen part'),
      ...(strokes.length ? ['detail marks'] : []), ...some(of('palette', 'remove'), 'colour change'), ...some(of('region', 'merge', 'split'), 'region change'),
    ].join(', ')
    return parts.charAt(0).toUpperCase() + parts.slice(1) + '.'
  })
  function reset() { dialog.close(); app.reset(mine, rest) }
</script>

<dialog bind:this={dialog} aria-labelledby="reset-title" onclick={(e) => { if (e.target === dialog) dialog.close() }}>
  <h2 id="reset-title">What do you want to reset?</h2>
  <label class={[!count && 'none']}><input type="checkbox" bind:checked={changes} disabled={!count} />
    <span><strong>My changes to this image</strong><small>{count ? list : 'You have not changed anything by hand.'}</small></span></label>
  <label class={[!app.settingsChanged && 'none']}><input type="checkbox" bind:checked={settings} disabled={!app.settingsChanged} />
    <span><strong>All settings</strong><small>{app.settingsChanged ? 'Style, detail, colours, light and page go back to their defaults.' : 'They are at their defaults already.'}</small></span></label>
  <p>Your image stays open, and Undo brings everything back.</p>
  <footer><button onclick={() => dialog.close()}>Cancel</button><button class="primary" disabled={!mine && !rest} onclick={reset}><Icon name="reset" size={15} />{mine && rest ? 'Reset both' : mine ? 'Remove my changes' : rest ? 'Reset settings' : 'Reset'}</button></footer>
</dialog>

<style>
  dialog { width: min(440px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow-y: auto; border: 0; border-radius: 12px; background: var(--panel); color: var(--ink); padding: 18px; box-shadow: 0 18px 60px rgb(0 0 0 / .35) }
  dialog::backdrop { background: rgb(8 20 19 / .55) }
  h2 { font-size: 20px; margin-bottom: 12px }
  label { display: flex; gap: 11px; align-items: flex-start; border: 1px solid var(--line); border-radius: 9px; padding: 11px 12px; margin-bottom: 8px; cursor: pointer }
  label.none { cursor: default; color: var(--soft) }
  input { margin-top: 2px; flex: none }
  small { display: block; font-size: 13px; color: var(--soft); margin-top: 2px }
  p { font-size: 13px; color: var(--soft); margin: 12px 0 }
  footer { display: flex; justify-content: flex-end; gap: 8px }
  footer button { display: flex; align-items: center; gap: 6px }
</style>
