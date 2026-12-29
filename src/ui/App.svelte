<script lang="ts">
  import DownloadDialog from './DownloadDialog.svelte'
  import Guide from './guide/Guide.svelte'
  import Icon from './Icon.svelte'
  import PaletteBar from './PaletteBar.svelte'
  import ParamsPanel from './ParamsPanel.svelte'
  import ResetDialog from './ResetDialog.svelte'
  import ResultPane from './ResultPane.svelte'
  import SourcePane from './SourcePane.svelte'
  import { drawnSample, loadSample, SAMPLES } from './client'
  import { pngNow } from '../export/writers'
  import { isProject, unpackProject, type Kept } from './projects'
  import type { Flow, Params } from '../engine/types'
  import { apps, here } from './state.svelte'

  /** The way of working on screen, with its own picture, settings and history */
  const app = $derived(apps[here.flow]), steps = $derived(here.flow === 'steps')

  let picker: HTMLInputElement
  let download = $state() as DownloadDialog, resetting = $state<ResetDialog>()
  let main = $state<HTMLElement>()
  let over = $state(false)
  let open = $state({ params: true, source: true, result: true })
  let paramsW = $state(330)
  let split = $state(0.44)

  // The guide lies over the editor, so the work underneath stays as it is. Its address can be shared: #guide/settings
  let hash = $state(location.hash)
  const guide = $derived(hash.startsWith('#guide') ? hash.slice(7) : null)
  $effect(() => { if (guide !== null) app.deselect() })
  const flowAt = (h: string): Flow => (h === '#steps' ? 'steps' : 'auto')
  here.flow = flowAt(location.hash)
  function moved() { hash = location.hash; if (!hash.startsWith('#guide')) here.flow = flowAt(hash) }
  function go(flow: Flow) { here.flow = flow; location.hash = flow === 'steps' ? 'steps' : '' }
  const leaveGuide = () => { if (guide !== null) go(here.flow) }

  async function take(f?: File | null) {
    if (!f) return
    leaveGuide()
    if (!(await isProject(f))) return app.open(f, f.name)
    // A project opens where it was made
    try { const { saved, image } = await unpackProject(f), flow = saved.project.flow ?? 'auto'; go(flow); await apps[flow].restore(saved, image) } catch (e) { app.fail(e) }
  }
  async function reopen(k: Kept) { const flow = k.saved.project.flow ?? 'auto'; go(flow); await apps[flow].openRecent(k) }
  // The balloon is drawn by the app; the rest come from src/samples
  const balloon = drawnSample()
  const thumb = document.createElement('canvas')
  thumb.width = 320; thumb.height = 240
  thumb.getContext('2d')!.drawImage(balloon, 0, 0, 320, 240)
  const samples: { name: string; thumb: string; settings?: Partial<Params>; get: () => Promise<Blob> }[] = [{ name: 'Balloon', thumb: thumb.toDataURL('image/jpeg', 0.85), get: async () => pngNow(balloon) },
    ...SAMPLES.map((s) => ({ name: s.name, thumb: s.url, settings: s.settings, get: () => loadSample(s.url) }))]
  async function sample(s: (typeof samples)[number]) { leaveGuide(); try { await app.open(await s.get(), s.name, s.settings) } catch (e) { app.fail(e) } }

  async function save(name: string, data: Blob) {
    const a = document.createElement('a'), url = URL.createObjectURL(data)
    a.href = url; a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  function keys(e: KeyboardEvent) {
    const typing = (e.target as HTMLElement).matches?.('input[type=text], input[type=number]')
    if ((e.ctrlKey || e.metaKey) && !typing && guide === null) {
      const k = e.key.toLowerCase()
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo() }
      if (k === 'y') { e.preventDefault(); app.redo() }
      if (k === 'o') { e.preventDefault(); picker.click() }
      if (k === 's') { e.preventDefault(); void saveProject() }
    }
  }
  /** There is nothing to print before the colours are chosen, so go to where the page can be seen */
  function startDownload() { if (app.stop) app.tab = 'page'; download.open() }
  let saving = $state(false)
  async function saveProject() {
    if (!app.result || saving) return
    saving = true
    try { const f = await app.projectFile(); await save(f.name, f.data); app.say(`Saved as "${f.name}". Open that file here to continue, on any computer.`) } catch (e) { app.fail(e) } finally { saving = false }
  }
  $effect(() => { void app.listRecent() })
  const when = (t: number) => new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  let allRecent = $state(false)
  function drop(e: DragEvent) { e.preventDefault(); over = false; void take(e.dataTransfer?.files[0]) }
  function pasteImage(e: ClipboardEvent) { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) take(f) }

  /** Splitters: drag with the pointer or use the arrow keys */
  function dragSplit(which: 'params' | 'panes') {
    return (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement
      el.setPointerCapture(e.pointerId)
      const move = (m: PointerEvent) => {
        const b = main!.getBoundingClientRect()
        if (which === 'params') paramsW = Math.min(520, Math.max(240, m.clientX - b.left))
        else { const left = open.params ? paramsW : 40; split = Math.min(0.8, Math.max(0.2, (m.clientX - b.left - left) / (b.width - left))) }
      }
      el.addEventListener('pointermove', move)
      el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
    }
  }
  const nudge = (which: 'params' | 'panes') => (e: KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!d) return
    e.preventDefault()
    if (which === 'params') paramsW = Math.min(520, Math.max(240, paramsW + d * 20))
    else split = Math.min(0.8, Math.max(0.2, split + d * 0.03))
  }
  const columns = $derived([
    open.params ? `${paramsW}px 6px` : '40px 0px',
    open.source ? (open.result ? `minmax(0,${split}fr) 6px` : 'minmax(0,1fr) 0px') : '40px 0px',
    open.result ? `minmax(0,${open.source ? 1 - split : 1}fr)` : '40px',
  ].join(' '))
  const zoom = (f: number) => {
    app.view.zoom = Math.min(24, Math.max(1, app.view.zoom * f))
    if (app.view.zoom < 1.01) app.view = { zoom: 1, x: 0.5, y: 0.5 }
  }
  $effect(() => {
    if (!app.message || app.message.error) return
    if (app.message.until && app.message.until !== app.project) { app.message = null; return }
    const t = setTimeout(() => (app.message = null), app.message.action ? 15000 : 3000 + app.message.text.length * 45)
    return () => clearTimeout(t)
  })
</script>

<svelte:document onvisibilitychange={() => { if (document.hidden) for (const a of Object.values(apps)) void a.flush() }} />
<svelte:window onhashchange={moved} onkeydown={keys} onpaste={pasteImage} ondragover={(e) => { e.preventDefault(); over = true }} ondragleave={(e) => { if (!e.relatedTarget) over = false }} ondrop={drop} />
<input bind:this={picker} type="file" accept="image/*,.tessela" hidden onchange={(e) => { take(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />

<div class="app">
  <header>
    <h1><button class="home" title="Start screen" aria-label="Start screen" onclick={() => { leaveGuide(); if (app.image) void app.close() }}><svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path d="M3 3h12l-4 11-8 2z" fill="#f6b73c" /><path d="M17 3h12v10l-15 1z" fill="#f4efe2" /><path d="M3 19l8-3 6 13H3z" fill="#e2603a" /><path d="M14 16l15-1v14H20z" fill="#6cc0b5" /></svg><span>Tessela</span></button></h1>
    <nav class="places" aria-label="Main"><a href="#top" title="Create" aria-current={guide === null && !steps ? 'page' : undefined}><Icon name="edit" /><span>Create</span></a><a href="#steps" title="Step by step" aria-current={guide === null && steps ? 'page' : undefined}><Icon name="steps" /><span>Step by step</span></a><a href="#guide" title="Guide" aria-current={guide !== null ? 'page' : undefined}><Icon name="book" /><span>Guide</span></a></nav>
    {#if app.image && guide === null}
      <button class="icon" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!app.canUndo} onclick={() => app.undo()}><Icon name="undo" /></button>
      <button class="icon" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!app.canRedo} onclick={() => app.redo()}><Icon name="redo" /></button>
      <span class="zoom"><button class="icon" title="Zoom out" aria-label="Zoom out" onclick={() => zoom(1 / 1.4)}><Icon name="zoomOut" /></button>
        <output>{Math.round(app.view.zoom * 100)}%</output>
        <button class="icon" title="Zoom in" aria-label="Zoom in" onclick={() => zoom(1.4)}><Icon name="zoomIn" /></button>
        <button class="icon" title="Fit" aria-label="Fit" onclick={() => (app.view = { zoom: 1, x: 0.5, y: 0.5 })}><Icon name="fit" /></button></span>
      <span class="grow"></span>
      <button class="open" title="Open an image or a saved project (Ctrl+O)" aria-label="Open" onclick={() => picker.click()}><Icon name="open" /><span>Open</span></button>
      <button class="open" title="Save the project as a file: image, settings and all your changes (Ctrl+S)" aria-label="Save project" disabled={!app.result || saving} onclick={saveProject}><Icon name="save" /><span>Save project</span></button>
      <button class="primary" disabled={!app.result} onclick={startDownload}><Icon name="download" /><span>Download</span></button>
    {/if}
  </header>

  <div class="work">
  <div class="editor" inert={guide !== null}>
  {#key here.flow}
  {#if app.image}
    <nav class="tabs" aria-label="Picture"><button aria-pressed={app.pane === 'source'} onclick={() => (app.pane = 'source')}>Original</button><button aria-pressed={app.pane === 'result'} onclick={() => (app.pane = 'result')}>Result</button></nav>
    <main class={[(app.selectedRegion >= 0 || app.pickedIndex >= 0) && 'editing']} bind:this={main} style:--cols={columns} data-tab={app.pane}>
      <section class={['panel', 'params', !open.params && 'shut']}>
        <div class="head"><h2>Settings</h2>{#if open.params}<button class="reset" title="Remove your changes, put the settings back, or both. Asks first." onclick={() => resetting?.open()}><Icon name="reset" size={15} />Reset…</button>{/if}<button class="icon fold" title={open.params ? 'Collapse' : 'Expand'} aria-label={open.params ? 'Collapse settings' : 'Expand settings'} aria-expanded={open.params} onclick={() => (open.params = !open.params)}><Icon name={open.params ? 'collapse' : 'expand'} /></button></div>
        {#if open.params}<ParamsPanel clear={() => resetting?.open('changes')} />{/if}
      </section>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="grip" role="separator" aria-orientation="vertical" aria-label="Resize settings" tabindex={open.params ? 0 : -1} onpointerdown={dragSplit('params')} onkeydown={nudge('params')}></div>
      <section class={['panel', 'source', !open.source && 'shut']}>
        <div class="head"><h2>Original</h2><span class="file" title={app.image.name}>{app.image.name}</span>{#if app.saved === 'yes'}<span class="kept" title="Kept in this browser. You find it on the start screen.">Saved</span>{/if}<button class="icon fold" title={open.source ? 'Collapse' : 'Expand'} aria-label={open.source ? 'Collapse original' : 'Expand original'} aria-expanded={open.source} disabled={open.source && !open.result} onclick={() => (open.source = !open.source)}><Icon name={open.source ? 'collapse' : 'expand'} /></button></div>
        {#if open.source}<SourcePane />{/if}
      </section>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="grip" role="separator" aria-orientation="vertical" aria-label="Resize original and result" tabindex={open.source && open.result ? 0 : -1} onpointerdown={dragSplit('panes')} onkeydown={nudge('panes')}></div>
      <section class={['panel', 'result', !open.result && 'shut']}>
        <div class="head"><h2>Result</h2><button class="icon fold" title={open.result ? 'Collapse' : 'Expand'} aria-label={open.result ? 'Collapse result' : 'Expand result'} aria-expanded={open.result} disabled={open.result && !open.source} onclick={() => (open.result = !open.result)}><Icon name={open.result ? 'expand' : 'collapse'} /></button></div>
        {#if open.result}<ResultPane /><PaletteBar />{/if}
      </section>
    </main>
  {:else}
    <main class="start">
      <div class={['drop', over && 'over']}>
        <svg viewBox="0 0 240 150" aria-hidden="true">
          <g stroke="var(--ink)" stroke-width="1.6" stroke-linejoin="round" fill="var(--panel)"><path d="M4 4h232v142H4z" /><path fill="#7cc3e0" d="M4 4h112v84C80 70 40 72 4 90z" /><path d="M116 4h120v78c-40-18-80-14-120 6z" /><path fill="#6fae5e" d="M4 90c36-18 76-20 112-2v58H4z" /><path d="M116 88c40-20 80-24 120-6v64H116z" /><path fill="#e2603a" d="M116 22c-22 0-34 14-34 30 0 20 18 28 26 42h8z" /><path d="M116 22c22 0 34 14 34 30 0 20-18 28-26 42h-8z" /><path d="M190 26a14 14 0 1 0 .1 0z" /></g>
          <g fill="var(--ink)" font-size="11" text-anchor="middle" font-family="Arial, sans-serif"><text x="133" y="60">1</text><text x="190" y="44">2</text><text x="218" y="62">3</text><text x="178" y="120">4</text></g>
        </svg>
        <h2>{steps ? 'First the regions, then the colours' : 'Turn a picture into a colouring page'}</h2>
        <p>{steps ? 'Shape the regions until they are right. Then choose the colours, which never move a border. Drop an image here, paste one, or choose a file.' : 'Drop an image or a saved project here, paste one, or choose a file.'}</p>
        <div><button class="primary" onclick={() => picker.click()} disabled={app.loading}>{app.loading ? 'Opening…' : 'Choose an image'}</button>{#if steps && apps.auto.image}<button onclick={() => app.adopt(apps.auto)} disabled={app.loading} title="Its settings and areas come along. What you have in Create stays as it is.">Use “{apps.auto.image.name}” from Create</button>{/if}</div>
        {#if app.recent.length}
          <p id="recent">Continue where you left off:</p>
          <ul aria-labelledby="recent">{#each allRecent ? app.recent : app.recent.slice(0, 4) as k (k.id)}<li><button onclick={() => reopen(k)} disabled={app.loading}><img src={k.thumb} alt="" />{k.name}<small>{when(k.when)}{k.saved.project.flow === 'steps' ? ', step by step' : ''}</small></button><button class="icon bin" title="Delete from this browser" aria-label={`Delete ${k.name}`} onclick={() => { if (confirm(`Delete "${k.name}" from this browser? This cannot be undone.`)) void app.forgetRecent(k.id) }}><Icon name="trash" size={14} /></button></li>{/each}</ul>
          {#if app.recent.length > 4}<button onclick={() => (allRecent = !allRecent)}>{allRecent ? 'Show fewer' : `Show all ${app.recent.length}`}</button>{/if}
        {/if}
        <p id="samples">Or try a sample:</p>
        <ul aria-labelledby="samples">{#each samples as s}<li><button onclick={() => sample(s)} disabled={app.loading}><img src={s.thumb} alt="" loading="lazy" />{s.name}</button></li>{/each}</ul>
        <p>First time here? <a href="#guide">Follow the tutorial</a></p>
        <small>Your images stay on this device. Nothing is uploaded.</small>
      </div>
    </main>
  {/if}
  {/key}
  </div>
  {#if guide !== null}<Guide place={guide} sample={() => sample(samples[1])} />{/if}
  </div>

  {#if over && app.image}<div class="overlay">Drop to open this image</div>{/if}
  {#if app.message}<div class={['toast', app.message.error && 'error']} role={app.message.error ? 'alert' : 'status'}><span>{app.message.text}</span>{#if app.message.action}<button class="act" onclick={() => { const a = app.message!.action!; app.message = null; a.run() }}>{app.message.action.name}</button>{/if}<button class="icon" aria-label="Dismiss" onclick={() => (app.message = null)}><Icon name="close" size={15} /></button></div>{/if}
</div>
{#key here.flow}<DownloadDialog bind:this={download} {save} /><ResetDialog bind:this={resetting} />{/key}

<style>
  .app { height: 100%; display: flex; flex-direction: column }
  header { background: var(--brand); color: var(--brand-ink); display: flex; align-items: center; gap: 4px; padding: 7px 12px; min-height: 50px }
  h1 { margin-right: 12px }
  header .home { font-size: 20px; font-weight: 700; gap: 9px; background: transparent; border: 0; color: inherit; padding: 0 }
  header :global(button.icon) { color: inherit }
  header :global(button.icon:hover:not(:disabled)) { background: rgb(255 255 255 / .16) }
  header button:not(.icon) { display: flex; align-items: center; gap: 7px }
  header button.open { background: transparent; color: inherit; border-color: rgb(255 255 255 / .45) }
  header button.open:hover { background: rgb(255 255 255 / .16) }
  header button.primary { margin-left: 4px }
  header :focus-visible { outline-color: #fff }
  h1 svg { flex: none }
  .zoom { display: flex; align-items: center; margin-left: 8px }
  .zoom output { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums }
  .grow { flex: 1 }
  .places { display: flex; gap: 2px; align-self: stretch; margin: -7px 6px -7px 0 }
  .places a { display: flex; align-items: center; gap: 7px; padding: 3px 12px 0; color: inherit; text-decoration: none; font-weight: 600; border-bottom: 3px solid transparent; opacity: .8 }
  header :global(svg) { flex: none }
  .places a:hover { background: rgb(255 255 255 / .12); opacity: 1 }
  .places a[aria-current] { border-bottom-color: #f6b73c; opacity: 1 }
  .work { flex: 1; min-height: 0; position: relative }
  .editor { height: 100%; display: flex; flex-direction: column }
  main:not(.start) { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--cols); grid-template-rows: minmax(0, 1fr) }
  .panel { background: var(--panel); display: flex; flex-direction: column; min-height: 0; overflow: hidden }
  .head { display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 4px 14px; border-bottom: 1px solid var(--line) }
  .head h2 { font-size: 14px }
  .file { margin-left: 10px; color: var(--soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .file ~ :global(button) { margin-left: auto }
  .kept { margin-left: 8px; font-size: 12px; color: var(--soft) }
  .kept::before { content: '✓ ' }
  .shut .file, .shut .kept { display: none }
  .reset { margin-left: auto; margin-right: 4px; min-height: 30px; padding: 2px 10px; display: flex; align-items: center; gap: 6px; font-size: 13px }
  .shut .head { flex-direction: column-reverse; justify-content: flex-end; padding: 4px 2px; gap: 10px; border: 0; height: 100% }
  .shut h2 { writing-mode: vertical-rl }
  .grip { background: var(--line); cursor: col-resize; touch-action: none }
  .grip:hover, .grip:focus-visible { background: var(--focus); outline: 0 }
  .tabs { display: none }
  .start { flex: 1; display: grid; place-items: center; padding: 20px; overflow: auto }
  .drop { background: var(--panel); border: 2px dashed color-mix(in srgb, var(--soft) 60%, transparent); border-radius: 16px; padding: clamp(20px, 3.5vw, 36px); text-align: center; display: grid; gap: 12px; justify-items: center; max-width: 620px; width: 100% }
  .drop.over { border-color: var(--accent) }
  .drop svg { width: min(270px, 100%) }
  .drop h2 { font-size: clamp(24px, 4vw, 34px); line-height: 1.1; text-wrap: balance }
  .drop div { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center }
  .drop div button { padding: 10px 18px }
  .drop ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px }
  .drop li { position: relative }
  .drop li button.bin { position: absolute; right: 9px; top: 9px; width: 28px; min-height: 28px; padding: 0; place-items: center; background: var(--panel); border-color: var(--line) }
  .drop li button { padding: 5px 5px 7px; display: grid; gap: 6px; width: 124px; font-size: 13px }
  .drop li img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 5px; display: block }
  .drop p, .drop small { color: var(--soft); font-size: 15px }
  .drop small { font-size: 13px }
  .drop li small { font-size: 12px; margin-top: -4px }
  .overlay { position: fixed; inset: 0; background: rgb(13 92 95 / .85); color: #fff; display: grid; place-items: center; font-size: 26px; font-weight: 600; pointer-events: none; z-index: 5 }
  .toast { position: fixed; width: max-content; left: 50%; top: 60px; transform: translateX(-50%); background: var(--ink); color: var(--panel); border-radius: 9px; padding: 6px 6px 6px 16px; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 24px); z-index: 6 }
  .toast.error { background: #a3260f; color: #fff }
  .toast button { color: inherit; flex: none }
  .toast .act { background: transparent; border-color: color-mix(in srgb, currentColor 50%, transparent) }
  .toast button:hover:not(:disabled) { background: rgb(128 128 128 / .3) }

  /* With an image open the header needs the room for its buttons */
  @media (max-width: 1040px) { header:has(.open) .places span { display: none } header:has(.open) .places a { padding-inline: 10px } }
  @media (max-width: 820px) { header button.open span { display: none } }

  /* Medium: both pictures on top, settings underneath */
  @media (max-width: 900px) {
    main:not(.start) { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: minmax(0, 58fr) minmax(0, 42fr); gap: 1px; background: var(--line) }
    .grip, .fold { display: none }
    .params { grid-area: 2 / 1 / 3 / 3 }
    .source { grid-area: 1 / 1 }
    .result { grid-area: 1 / 2 }
  }
  /* While a colour or region is being changed, the picture needs the room more than the settings do */
  @media (max-width: 900px) { main.editing:not(.start) { grid-template-rows: minmax(0, 1fr) } main.editing .params { display: none } }
  /* Phone: one picture at a time, settings always reachable below */
  @media (max-width: 620px) {
    .tabs { display: grid; grid-template-columns: 1fr 1fr; background: var(--panel) }
    .tabs button { border-radius: 0; border-width: 0 0 1px }
    main:not(.start) { grid-template-columns: minmax(0, 1fr) }
    .params { grid-area: 2 / 1 }
    .source, .result { grid-area: 1 / 1 }
    [data-tab='result'] .source, [data-tab='source'] .result { display: none }
    .source .head, .result .head { display: none }
    header button span, .zoom { display: none }
    /* With an image open there is only room for the way to the guide */
    header:has(.open) .places a[aria-current], header:has(.open) .places span { display: none }
    header:has(.open) .places a { padding-inline: 8px }
    header button:not(.icon) { flex: none; padding: 6px 12px }
    main:not(.start):not(.editing) { grid-template-rows: minmax(0, 64fr) minmax(0, 36fr) }
    h1 { margin-right: 4px }
  }
  @media (max-width: 460px) {
    header:has(.open) h1 span { display: none }
    header:has(.open) { gap: 2px; padding-inline: 8px }
    header:has(.open) button:not(.icon, .home) { padding-inline: 9px }
    header:has(.open) > :global(button.icon) { width: 34px }
    header:has(.open) .places { margin-right: 0 }
    header:has(.open) .grow { flex: 1 }
  }
</style>
