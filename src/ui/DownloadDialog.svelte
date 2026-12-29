<script lang="ts">
  import { buildPack, buildPages, PACK, type Page } from '../export/scene'
  import { artPixels } from '../engine/geometry'
  import { layout } from '../engine/paper'
  import { drawPage, pngSize, toPdf, toPng, toSvg, toZip } from '../export/writers'
  import { FIELDS, SECTIONS, type Key } from '../engine/schema'
  import type { Params } from '../engine/types'
  import Field from './Field.svelte'
  import Icon from './Icon.svelte'
  import { LOOKS, newId, useApp } from './state.svelte'

  const app = useApp()

  type Format = 'pdf' | 'svg' | 'png'
  type Mode = 'asis' | 'pack' | 'versions'
  interface Version { id: string; on: boolean; name: string; format: Format; changes: Partial<Params> }

  let { save }: { save: (name: string, data: Blob) => Promise<void> } = $props()
  let dialog: HTMLDialogElement
  let mode = $state<Mode>('asis')
  let format = $state<Format>('pdf')
  let packFormat = $state<Format>('png')
  let working = $state('')
  let error = $state('')
  let versions = $state<Version[]>([
    { id: 'a', on: true, name: 'with numbers', format: 'pdf', changes: { numbers: true, fill: 'none' } },
    { id: 'b', on: false, name: 'without numbers', format: 'pdf', changes: { numbers: false, fill: 'none' } },
    { id: 'c', on: false, name: 'coloured', format: 'pdf', changes: { fill: 'full', numbers: false } },
  ])
  const modes: { id: Mode; name: string; hint: string }[] = [
    { id: 'asis', name: 'As it is', hint: 'One file, the way the result looks now.' },
    { id: 'pack', name: 'Advanced download', hint: 'Four pages at once, made from the current regions and colours.' },
    { id: 'versions', name: 'Own versions', hint: 'Tick the versions you want. Each one uses your current settings except for what you change here. Several files come as one ZIP.' },
  ]
  let shown = $state(false)
  export function open() { error = ''; pack = null; shown = true; dialog.showModal() }

  const chosen = $derived(versions.filter((v) => v.on))
  const merged = (v: Version): Params => ({ ...app.project.params, ...v.changes })
  const field = (k: string) => FIELDS.find((f) => f.key === k)!
  // Leave out settings that belong to the image itself
  const available = (v: Version) => FIELDS.filter((f) => !(f.key in v.changes) && f.section !== 'image' && f.section !== 'frame' && (!f.flow || f.flow === app.flow) && f.key !== 'level' && (!f.when || f.when(merged(v))))

  const looks = { page: 'the page', coloured: 'coloured in, with numbers', finished: 'coloured in, without numbers', overlay: 'the page, without the photo behind it' }
  const asIs = $derived<Params>({ ...app.project.params, ...LOOKS[app.look] })

  /** Pixels of a PNG made with these settings, and whether its numbers would be too small to read */
  function png(p: Params) {
    const r = app.result, i = app.image
    if (!r || !i) return null
    const L = layout(p, r.width, r.height, r.palette.length), a = artPixels(p, i.width, i.height)
    const s = pngSize({ w: L.pageW, h: L.pageH, px: p.paper === 'image' ? { w: a.w, h: Math.round((a.h * L.pageH) / L.h) } : undefined }, p)
    return { ...s, small: p.numbers && (p.numberSize * s.w) / L.pageW < 9, image: p.paper === 'image' }
  }
  function duplicate(v: Version) {
    const i = versions.indexOf(v)
    versions.splice(i + 1, 0, { id: newId(), on: true, name: v.name + ' copy', format: v.format, changes: $state.snapshot(v.changes) as Partial<Params> })
  }

  const convert = async (project: typeof app.project) => (await app.engine.send({ type: 'run', project, preview: false, draft: false })).result!
  /** The four pages. Numbers are placed even when the page on screen has none. */
  async function makePack() {
    const project = app.project, params = { ...project.params, numbers: true }
    return { params, pages: buildPack(await convert({ ...project, params }), params, app.image!) }
  }
  let pack = $state.raw<Awaited<ReturnType<typeof makePack>> | null>(null)
  $effect(() => {
    if (!shown || mode !== 'pack' || pack) return
    let stale = false
    makePack().then((p) => { if (!stale) pack = p }, (e) => { error = e instanceof Error ? e.message : String(e) })
    return () => { stale = true }
  })
  const thumb = (page: Page) => (c: HTMLCanvasElement) => {
    const k = 480 / Math.max(page.w, page.h), ctx = c.getContext('2d')!
    c.width = Math.round(page.w * k); c.height = Math.round(page.h * k)
    ctx.scale(k, k)
    drawPage(ctx, page)
  }

  type File = { name: string; blob: Blob }
  const blobs = async (stem: string, pages: Page[], format: Format, p: Params, name: (i: number) => string): Promise<File[]> =>
    format === 'pdf' ? [{ name: `${stem}.pdf`, blob: new Blob([toPdf(pages)], { type: 'application/pdf' }) }]
      : pages.reduce<Promise<File[]>>(async (done, page, i) => [...await done, // one at a time: large pictures need a lot of memory
        { name: `${stem}${name(i)}.${format}`, blob: format === 'svg' ? new Blob([toSvg(page)], { type: 'image/svg+xml' }) : await toPng(page, p) }], Promise.resolve([]))
  const legendName = (i: number) => (i ? ' - legend' : '')
  const clean = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_')

  async function make(): Promise<File[]> {
    // Snapshot first, so the files match what was on screen when the button was pressed
    const project = app.project, image = app.image!
    if (mode === 'asis') {
      const params = { ...asIs }
      return blobs(clean(image.name), buildPages(await convert({ ...project, params }), params, image).pages, format, params, legendName)
    }
    if (mode === 'pack') {
      const { pages, params } = pack ?? await makePack()
      return blobs(clean(image.name) + (packFormat === 'pdf' ? ' - 4 pages' : ''), pages, packFormat, params, (i) => ` - ${i + 1} ${PACK[i].name}`)
    }
    const files: File[] = [], names = new Set<string>(), list = $state.snapshot(chosen) as Version[]
    for (const [i, v] of list.entries()) {
      working = `Making ${i + 1} of ${list.length}…`
      const params = { ...project.params, ...v.changes }
      let stem = clean(`${image.name} - ${v.name.trim() || 'version'}`)
      while (names.has(stem + v.format)) stem += ' 2'
      names.add(stem + v.format)
      files.push(...await blobs(stem, buildPages(await convert({ ...project, params }), params, image).pages, v.format, params, legendName))
    }
    return files
  }
  async function run() {
    error = ''
    working = 'Making…'
    try {
      const files = await make()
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
  {#if s}<p class={s.small ? 'error' : 'soft'}>{s.w} × {s.h} pixels{s.small ? `. The numbers will be hard to read: raise "${s.image ? 'PNG enlargement' : 'PNG resolution'}"${mode === 'versions' ? ' here' : ' on the Page tab'}, or use PDF.` : ''}</p>{/if}
{/snippet}
{#snippet formats(value: Format, set: (f: Format) => void, names: [Format, string][])}
  <div class="formats" role="group" aria-label="Format">{#each names as [f, name]}<button aria-pressed={value === f} onclick={() => set(f)}>{name}</button>{/each}</div>
{/snippet}

<dialog bind:this={dialog} aria-labelledby="dl-title" onclose={() => (shown = false)} onclick={(e) => { if (e.target === dialog && !working) dialog.close() }}>
  <header><h2 id="dl-title">Download</h2><button class="icon" aria-label="Close" onclick={() => dialog.close()}><Icon name="close" /></button></header>
  <div class="modes" role="tablist" aria-label="What to download">
    {#each modes as m}<button role="tab" id={`dl-${m.id}`} aria-selected={mode === m.id} aria-controls="dl-body" onclick={() => { mode = m.id; error = '' }}>{m.name}</button>{/each}
  </div>
  <div class="body" role="tabpanel" id="dl-body" aria-labelledby={`dl-${mode}`}>
    <p class="soft">{modes.find((m) => m.id === mode)!.hint}</p>
    {#if mode === 'asis'}
      <p>You are looking at {looks[app.look]}. To download it differently, choose another view above the result first.</p>
      {@render formats(format, (f) => (format = f), [['pdf', 'PDF'], ['png', 'PNG'], ['svg', 'SVG']])}
      {#if format === 'png'}{@render pixels(png(asIs))}{/if}
    {:else if mode === 'pack'}
      <ol class="pack">
        {#each PACK as x, i}<li>{#if pack}{#key pack}<canvas {@attach thumb(pack.pages[i])} aria-hidden="true"></canvas>{/key}{:else}<div class="wait"></div>{/if}<span>{i + 1}. {x.hint}</span></li>{/each}
      </ol>
      {@render formats(packFormat, (f) => (packFormat = f), [['png', '4 PNG images'], ['svg', '4 SVG images'], ['pdf', 'One PDF, 4 pages']])}
      {#if packFormat === 'png'}{@render pixels(png({ ...app.project.params, legend: 'none', numbers: true }))}{/if}
    {:else}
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
                {#if v.format === 'png'}{@render pixels(png(merged(v)))}{/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <footer>
    <span class="soft">{mode === 'pack' && packFormat !== 'pdf' ? 'The four images come in one ZIP file.' : app.project.params.paper === 'image' ? 'PNG and SVG have the size of your image. A PDF fits on A4.' : 'Print at 100% or "actual size" to keep the millimetre sizes.'}</span>
    <button class="primary" disabled={(mode === 'versions' && !chosen.length) || !!working} onclick={run}>{working || (mode === 'versions' && chosen.length > 1 ? `Download ${chosen.length} versions` : 'Download')}</button>
  </footer>
</dialog>

<style>
  dialog { width: min(660px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); border: 0; border-radius: 12px; background: var(--panel); color: var(--ink); padding: 0; box-shadow: 0 18px 60px rgb(0 0 0 / .35) }
  dialog[open] { display: flex; flex-direction: column }
  dialog::backdrop { background: rgb(8 20 19 / .55) }
  header { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px 4px }
  h2 { font-size: 20px }
  dialog > p { padding: 8px 18px }
  .modes { display: flex; padding: 0 10px; border-bottom: 1px solid var(--line) }
  .modes button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; background: transparent; padding: 8px 8px 6px; font-weight: 600; color: var(--soft); min-height: 42px }
  .modes button[aria-selected='true'] { color: var(--ink); border-bottom-color: var(--accent) }
  .body { padding: 14px 18px; overflow-y: auto; flex: 1; display: grid; gap: 12px; align-content: start }
  .formats { display: flex; flex-wrap: wrap }
  .formats button { border-radius: 0; margin-left: -1px }
  .formats button:first-child { border-radius: 7px 0 0 7px; margin-left: 0 }
  .formats button:last-child { border-radius: 0 7px 7px 0 }
  .pack { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px }
  .pack li { border: 0; padding: 0; margin: 0; display: grid; gap: 5px; align-content: end; justify-items: center; font-size: 13px; text-align: center }
  .pack canvas { max-width: 100%; max-height: 190px; border: 1px solid var(--line); background: #fff }
  .wait { width: 100%; height: 150px; background: var(--raised); border-radius: 6px }
  ul { list-style: none; margin: 0; padding: 0 }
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
