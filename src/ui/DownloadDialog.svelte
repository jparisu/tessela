<script lang="ts">
  import { buildPages } from '../export/scene'
  import { artPixels } from '../engine/geometry'
  import { layout } from '../engine/paper'
  import { pngSize, toPdf, toPng, toSvg, toZip } from '../export/writers'
  import { FIELDS, SECTIONS, type Key } from '../engine/schema'
  import type { Params } from '../engine/types'
  import Field from './Field.svelte'
  import Icon from './Icon.svelte'
  import { app, newId } from './state.svelte'

  type Format = 'pdf' | 'svg' | 'png'
  interface Version { id: string; on: boolean; name: string; format: Format; changes: Partial<Params> }

  let { save }: { save: (name: string, data: Blob) => Promise<void> } = $props()
  let dialog: HTMLDialogElement
  let working = $state('')
  let error = $state('')
  let versions = $state<Version[]>([
    { id: 'a', on: true, name: 'with numbers', format: 'pdf', changes: { numbers: true, fill: 'none' } },
    { id: 'b', on: false, name: 'without numbers', format: 'pdf', changes: { numbers: false, fill: 'none' } },
    { id: 'c', on: false, name: 'coloured', format: 'pdf', changes: { fill: 'full', numbers: false } },
  ])
  export function open() { error = ''; dialog.showModal() }

  const chosen = $derived(versions.filter((v) => v.on))
  const merged = (v: Version): Params => ({ ...app.project.params, ...v.changes })
  const field = (k: string) => FIELDS.find((f) => f.key === k)!
  // Leave out settings that belong to the image itself
  const available = (v: Version) => FIELDS.filter((f) => !(f.key in v.changes) && f.section !== 'image' && f.key !== 'level' && (!f.when || f.when(merged(v))))
  /** Pixels of a PNG version, and whether its numbers would be too small to read */
  function png(v: Version) {
    const p = merged(v), r = app.result, i = app.image
    if (!r || !i) return null
    const L = layout(p, r.width, r.height, r.palette.length), a = artPixels(p, i.width, i.height)
    const s = pngSize({ w: L.pageW, h: L.pageH, px: p.paper === 'image' ? { w: a.w, h: Math.round((a.h * L.pageH) / L.h) } : undefined }, p)
    return { ...s, small: p.numbers && (p.numberSize * s.w) / L.pageW < 9, image: p.paper === 'image' }
  }
  function duplicate(v: Version) {
    const i = versions.indexOf(v)
    versions.splice(i + 1, 0, { id: newId(), on: true, name: v.name + ' copy', format: v.format, changes: $state.snapshot(v.changes) as Partial<Params> })
  }

  async function run() {
    error = ''
    const files: { name: string; blob: Blob }[] = [], names = new Set<string>()
    try {
      // Snapshot first, so the files match what was on screen when the button was pressed
      const project = app.project, base = project.params, list = $state.snapshot(chosen) as Version[]
      for (const [i, v] of list.entries()) {
        working = `Making ${i + 1} of ${list.length}…`
        const params = { ...base, ...v.changes }
        const { result } = await app.engine.send({ type: 'run', project: { ...project, params }, base, preview: false, draft: false })
        const { pages } = buildPages(result!, params, app.image!)
        let stem = `${app.image!.name} - ${v.name.trim() || 'version'}`.replace(/[\\/:*?"<>|]/g, '_')
        while (names.has(stem + v.format)) stem += ' 2'
        names.add(stem + v.format)
        if (v.format === 'pdf') files.push({ name: stem + '.pdf', blob: new Blob([toPdf(pages)], { type: 'application/pdf' }) })
        else for (const [n, page] of pages.entries()) {
          const name = `${stem}${n ? ' - legend' : ''}.${v.format}`
          files.push({ name, blob: v.format === 'svg' ? new Blob([toSvg(page)], { type: 'image/svg+xml' }) : await toPng(page, params) })
        }
      }
      if (files.length === 1) await save(files[0].name, files[0].blob)
      else {
        const zip = toZip(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) }))))
        await save(`${app.image!.name} - Tessela.zip`, new Blob([zip], { type: 'application/zip' }))
      }
      dialog.close()
    } catch (e) { error = e instanceof Error ? e.message : String(e) } finally {
      working = ''
    }
  }
</script>

{#snippet pixels(s: ReturnType<typeof png>)}
  {#if s}<p class={s.small ? 'error' : 'soft'}>{s.w} × {s.h} pixels{s.small ? `. The numbers will be hard to read: ${s.image ? 'add "PNG enlargement"' : 'raise "PNG resolution"'} here, or use PDF.` : ''}</p>{/if}
{/snippet}

<dialog bind:this={dialog} aria-labelledby="dl-title" onclick={(e) => { if (e.target === dialog && !working) dialog.close() }}>
  <header><h2 id="dl-title">Download</h2><button class="icon" aria-label="Close" onclick={() => dialog.close()}><Icon name="close" /></button></header>
  <p class="soft">Tick the versions you want. Each one uses your current settings except for what you change here. Several files come as one ZIP.</p>
  <ul>
    {#each versions as v (v.id)}
      <li class={v.on ? '' : 'off'}>
        <div class="top">
          <input type="checkbox" bind:checked={v.on} aria-label={`Include ${v.name}`} />
          <input type="text" bind:value={v.name} aria-label="Version name" />
          <select bind:value={v.format} aria-label="Format"><option value="pdf">PDF</option><option value="svg">SVG</option><option value="png">PNG</option></select>
          <button class="icon" title="Duplicate" aria-label={`Duplicate ${v.name}`} onclick={() => duplicate(v)}><Icon name="copy" size={16} /></button>
          <button class="icon" title="Remove" aria-label={`Remove ${v.name}`} disabled={versions.length === 1} onclick={() => (versions = versions.filter((x) => x !== v))}><Icon name="trash" size={16} /></button>
        </div>
        {#if v.on}
          <div class="changes">
            {#each Object.keys(v.changes) as k (k)}
              <div class="change"><Field field={field(k)} id={`v-${v.id}-${k}`} value={v.changes[k as Key]} onchange={(x) => ((v.changes as Record<string, unknown>)[k] = x)} />
                <button class="icon" title="Use the current setting" aria-label={`Use the current setting for ${field(k).label}`} onclick={() => { delete v.changes[k as Key] }}><Icon name="close" size={14} /></button></div>
            {/each}
            <select value="" aria-label={`Change another setting in ${v.name}`} onchange={(e) => { const k = e.currentTarget.value as Key; (v.changes as Record<string, unknown>)[k] = app.project.params[k]; e.currentTarget.value = '' }}>
              <option value="" disabled>Change another setting…</option>
              {#each SECTIONS.filter((s) => available(v).some((f) => f.section === s.id)) as g}<optgroup label={g.name}>{#each available(v).filter((f) => f.section === g.id) as f}<option value={f.key}>{f.label}</option>{/each}</optgroup>{/each}
            </select>
            {#if v.format === 'png'}{@render pixels(png(v))}{/if}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <footer>
    <span class="soft">{app.project.params.paper === 'image' ? 'PNG and SVG have the size of your image. A PDF fits on A4.' : 'Print at 100% or "actual size" to keep the millimetre sizes.'}</span>
    <button class="primary" disabled={!chosen.length || !!working} onclick={run}>{working || (chosen.length > 1 ? `Download ${chosen.length} versions` : 'Download')}</button>
  </footer>
</dialog>

<style>
  dialog { width: min(620px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); border: 0; border-radius: 12px; background: var(--panel); color: var(--ink); padding: 0; box-shadow: 0 18px 60px rgb(0 0 0 / .35) }
  dialog[open] { display: flex; flex-direction: column }
  dialog::backdrop { background: rgb(8 20 19 / .55) }
  header { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px 4px }
  h2 { font-size: 20px }
  dialog > p { padding: 0 18px 10px }
  ul { list-style: none; margin: 0; padding: 0 18px; overflow-y: auto; flex: 1 }
  li { border: 1px solid var(--line); border-radius: 9px; padding: 8px 10px; margin-bottom: 8px }
  .off { background: var(--raised) }
  .top { display: flex; gap: 8px; align-items: center }
  .top input[type='text'] { flex: 1 }
  .top select { width: auto }
  .changes { padding: 6px 0 2px 26px }
  .change { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px }
  footer { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; padding: 12px 18px; border-top: 1px solid var(--line) }
  footer span { flex: 1 1 220px; font-size: 12.5px }
  .soft { color: var(--soft) }
  .error { color: var(--warn); font-weight: 600 }
</style>
