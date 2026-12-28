<script lang="ts">
  import { normaliseHex } from '../engine/color'
  import { baseline, FIELDS, isChanged, levelParams, SECTIONS, STYLES, type Section as Id } from '../engine/schema'
  import type { Edit, Params } from '../engine/types'
  import Field from './Field.svelte'
  import Help from './Help.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import Section from './Section.svelte'
  import { app, type SourceTool, type ResultTool } from './state.svelte'

  const p = $derived(app.project.params)
  const fields = (s: Id) => FIELDS.filter((f) => f.section === s && (!f.when || f.when(p)))
  /** Settings of a section that differ from the chosen style */
  const changed = (s: Id): (keyof Params)[] => [
    ...FIELDS.filter((f) => f.section === s && isChanged(p, f.key)).map((f) => f.key),
    ...(s === 'colours' && p.colorMode !== 'auto' ? ['colorMode' as const] : []),
  ]
  function putBack(keys: (keyof Params)[]) {
    const b = baseline(p)
    app.patch({ ...(keys.includes('level') ? levelParams(b.level) : {}), ...Object.fromEntries(keys.map((k) => [k, b[k]])), ...(keys.includes('colorMode') ? { lockedColors: [] } : {}) })
  }
  const allChanged = $derived(SECTIONS.reduce((n, s) => n + changed(s.id).length, 0))

  // ---- Your colours
  let newColour = $state('#d8412f')
  let paste = $state('')
  // Everyday pencil sets. Real brands differ slightly; exact values can be pasted instead.
  const BOXES: Record<string, string[]> = {
    '12 pencils': ['#ffffff', '#1c1c1c', '#fbe04b', '#f39330', '#d8302f', '#f0a3b5', '#7d3f98', '#1f4fa3', '#58b0e3', '#1e7d3f', '#8cc63f', '#7a4a28'],
    '24 pencils': ['#ffffff', '#1c1c1c', '#8b8f94', '#c9ccd0', '#fff29a', '#fbe04b', '#f7b733', '#f39330', '#e8562c', '#d8302f', '#9c1f2e', '#f0a3b5', '#e0559a', '#7d3f98', '#b497d6', '#26306e', '#1f4fa3', '#58b0e3', '#7fd0cf', '#1e7d3f', '#8cc63f', '#6b7a2e', '#f3cfa8', '#7a4a28'],
  }
  const add = (list: string[]) => app.patch({ lockedColors: [...new Set([...p.lockedColors, ...list])], colorMode: p.colorMode === 'auto' ? 'mixed' : p.colorMode })
  function addPasted() {
    const parts = paste.split(/[\s,;]+/).filter(Boolean), good = parts.map(normaliseHex).filter((c) => c !== null)
    if (good.length) { add(good); paste = '' }
    if (good.length < parts.length) app.fail(new Error('Some colours were not understood. Use codes such as #d8412f, separated by spaces.'))
  }

  // ---- My changes
  const issue = (id: string) => app.result?.issues.find((i) => i.id === id)?.message
  const is = (...k: Edit['kind'][]) => app.project.edits.filter((e) => k.includes(e.kind))
  const cropped = $derived(p.crop.w < 0.9999 || p.crop.h < 0.9999)
  const turned = $derived(p.rotate !== 0 || p.flipH || p.flipV)
  const broken = $derived(app.result?.issues.length ?? 0)
  const starts: { icon: IconName; name: string; hint: string; source?: SourceTool; result?: ResultTool }[] = [
    { icon: 'lasso', name: 'Draw a region', hint: 'Draw around something on the original. It always becomes one region.', source: 'lasso' },
    { icon: 'more', name: 'Mark where detail matters', hint: 'Paint over a face or other important part of the original to get smaller regions there.', source: 'more' },
    { icon: 'select', name: 'Recolour a region', hint: 'Click a region in the result, then choose its colour.', result: 'select' },
    { icon: 'merge', name: 'Merge two regions', hint: 'Click two touching regions in the result to join them.', result: 'merge' },
    { icon: 'split', name: 'Split a region', hint: 'Draw a line across a region in the result to cut it in two.', result: 'split' },
  ]
  function begin(s: (typeof starts)[number]) {
    if (s.source) { app.sourceTool = s.source; app.pane = 'source' }
    if (s.result) { app.resultTool = s.result; app.pane = 'result' }
  }
</script>

{#snippet list(s: Id)}
  {#each fields(s) as f (f.key)}
    <Field field={f} value={p[f.key]} onchange={(v, live) => app.set(f.key, v, live)} onreset={isChanged(p, f.key) ? () => putBack([f.key]) : undefined} />
  {/each}
{/snippet}

{#snippet stored()}<p class="stored">{app.lent ? 'Some settings came with this sample. Only those you change are kept for your next image.' : 'Remembered in this browser and used for your next image too.'}</p>{/snippet}

{#snippet editRow(e: Edit)}
  <li class={issue(e.id) ? 'bad' : ''}>
    <span>
      {#if e.kind === 'palette'}<i style:background={e.from}></i> changed to <i style:background={e.to}></i>
      {:else if e.kind === 'remove'}<i style:background={e.color}></i> removed
      {:else if e.kind === 'region'}Region coloured <i style:background={e.color}></i>
      {:else}{e.kind === 'merge' ? 'Two regions merged' : 'Region split'}{/if}
      {#if issue(e.id)}<small>Not applied: {issue(e.id)}</small>{/if}
    </span>
    <button class="icon" aria-label="Undo this change" title="Undo this change" onclick={() => app.removeEdit(e.id)}><Icon name="trash" size={15} /></button>
  </li>
{/snippet}

<div class="tabs" role="tablist" aria-label="Settings">
  {#each [['picture', 'Picture'], ['page', 'Page'], ['mine', 'My changes']] as const as [id, name]}
    <button role="tab" id={`tab-${id}`} aria-selected={app.tab === id} aria-controls="tabpanel" onclick={() => (app.tab = id)}>{name}
      {#if id === 'mine' && app.changeCount}<b class={broken ? 'alert' : ''}>{app.changeCount}</b>{/if}</button>
  {/each}
</div>

<div class="scroll" role="tabpanel" id="tabpanel" aria-labelledby={`tab-${app.tab}`}>
  {#if app.tab === 'picture'}
    <p class="intro">How your image is turned into regions and colours.</p>
    {#each SECTIONS.filter((s) => s.tab === 'picture') as s (s.id)}
      <Section name={s.name} hint={s.hint} bind:open={app.sections[s.id]} changed={changed(s.id).length} onreset={() => putBack(changed(s.id))}>
        {#if s.id === 'main'}
          <div class="label">Style <Help about="Style" text="A starting point for everything. It also sets line widths and number sizes on the Page tab. You can change any setting afterwards." /></div>
          <div class="segments" role="group" aria-label="Style">
            {#each STYLES as s}<button aria-pressed={p.style === s.id} onclick={() => app.applyStyle(s.id)}>{s.name}</button>{/each}
          </div>
          <p class="note">{STYLES.find((s) => s.id === p.style)!.hint}{allChanged ? app.lent ? '. Fine-tuned for this sample.' : `. Adjusted by you in ${allChanged} place${allChanged === 1 ? '' : 's'}.` : ''}</p>
        {/if}
        {@render list(s.id)}
        {#if s.id === 'colours'}
          <div class="label">Your own colours <Help about="Your own colours" text="Automatic: the app chooses. Include mine: yours are always used and the app adds the rest. Only mine: nothing else is used. To change a colour of the finished page instead, click it below the result." /></div>
          <div class="segments" role="group" aria-label="How to use your colours">
            {#each [['auto', 'Automatic'], ['mixed', 'Include'], ['only', 'Only mine']] as const as [id, name]}<button aria-pressed={p.colorMode === id} onclick={() => app.set('colorMode', id)}>{name}</button>{/each}
          </div>
          {#if p.colorMode !== 'auto'}
            {#if p.lockedColors.length}
              <ul class="chips">
                {#each p.lockedColors as c, i (c)}
                  <li><input type="color" value={c} aria-label={`Change ${c}`} onchange={(e) => app.patch({ lockedColors: [...new Set(p.lockedColors.map((x, k) => (k === i ? e.currentTarget.value : x)))] })} />
                    <button class="icon" aria-label={`Remove ${c}`} title="Remove" onclick={() => app.patch({ lockedColors: p.lockedColors.filter((x) => x !== c) })}><Icon name="close" size={13} /></button></li>
                {/each}
              </ul>
            {:else}<p class="note">None added yet, so the app still chooses them all.</p>{/if}
            <div class="add"><input type="color" bind:value={newColour} aria-label="New colour" /><button onclick={() => add([newColour])}>Add</button>
              <button onclick={() => { app.sourceTool = 'pick'; app.pane = 'source' }}>Pick from image</button>
              {#if p.lockedColors.length}<button onclick={() => app.patch({ lockedColors: [] })}>Clear</button>{/if}</div>
            <div class="add">{#each Object.entries(BOXES) as [name, box]}<button onclick={() => app.patch({ lockedColors: box, colorMode: 'only' })}>{name}</button>{/each}</div>
            <form class="add" onsubmit={(e) => { e.preventDefault(); addPasted() }}><input type="text" bind:value={paste} placeholder="#d8412f #1f4fa3" aria-label="Paste colour codes" /><button disabled={!paste.trim()}>Add codes</button></form>
          {/if}
        {/if}
      </Section>
    {/each}
    {@render stored()}
  {:else if app.tab === 'page'}
    <p class="intro">How the page looks when printed: size, legend, numbers and lines.</p>
    {#each SECTIONS.filter((s) => s.tab === 'page') as s (s.id)}
      <Section name={s.name} hint={s.hint} bind:open={app.sections[s.id]} changed={changed(s.id).length} onreset={() => putBack(changed(s.id))}>{@render list(s.id)}</Section>
    {/each}
    {@render stored()}
  {:else}
    <p class="intro">What you changed by hand on this image. It is applied on top of the settings, and applied again whenever a setting changes.</p>
    {#if broken}<p class="alertbox">{broken} change{broken === 1 ? ' no longer fits' : 's no longer fit'} the current settings and {broken === 1 ? 'was' : 'were'} skipped. Delete {broken === 1 ? 'it' : 'them'}, or go back to earlier settings.</p>{/if}
    {#if cropped || turned}
      <Section name="Framing" hint="Crop, rotation and flips of the original." bind:open={app.sections.framing}>
      <ul class="list">
        {#if cropped}<li><span>Cropped</span><button class="icon" aria-label="Undo crop" title="Undo crop" onclick={() => app.patch({ crop: { x: 0, y: 0, w: 1, h: 1 } })}><Icon name="trash" size={15} /></button></li>{/if}
        {#if turned}<li><span>Rotated or flipped</span><button class="icon" aria-label="Undo rotation and flips" title="Undo" onclick={() => app.patch({ rotate: 0, flipH: false, flipV: false })}><Icon name="trash" size={15} /></button></li>{/if}
      </ul></Section>
    {/if}
    {#if app.project.drawn.length || app.project.strokes.length}
      <Section name="Drawn on the original" hint="Regions you drew and places you marked for more or less detail. Click a region here or on the original to move or resize it." bind:open={app.sections.drawn}>
      <ul class="list">
        {#each app.project.drawn as d, i (d.id)}
          <li class={app.drawnId === d.id ? 'on' : ''}><span><button class="link" title="Show it on the original, to move or resize it" onclick={() => { app.selectDrawn(d.id); app.pane = 'source' }}>Region {i + 1}</button></span>
            <select aria-label={`Drawn region ${i + 1}`} value={d.mode} onchange={(e) => app.commit({ ...app.project, drawn: app.project.drawn.map((x) => (x === d ? { ...d, mode: e.currentTarget.value as 'single' } : x)) })}>
              <option value="single">Keep as one</option><option value="border">Divide inside</option></select>
            <button class="icon" aria-label={`Remove drawn region ${i + 1}`} title="Remove" onclick={() => app.removeDrawn(d.id)}><Icon name="trash" size={15} /></button></li>
        {/each}
        {#if app.project.strokes.length}<li><span>Detail marks</span><button class="icon" aria-label="Remove detail marks" title="Remove" onclick={() => app.commit({ ...app.project, strokes: [] })}><Icon name="trash" size={15} /></button></li>{/if}
      </ul></Section>
    {/if}
    {#if is('palette', 'remove').length}<Section name="Colours" hint="Colours you changed, joined or removed everywhere." bind:open={app.sections.recoloured}><ul class="list">{#each is('palette', 'remove') as e (e.id)}{@render editRow(e)}{/each}</ul></Section>{/if}
    {#if is('region', 'merge', 'split').length}<Section name="Regions in the result" hint="Single regions you recoloured, merged or split." bind:open={app.sections.edited}><ul class="list">{#each is('region', 'merge', 'split') as e (e.id)}{@render editRow(e)}{/each}</ul></Section>{/if}
    {#if !app.changeCount}<p class="note">Nothing changed yet.</p>{/if}
    <Section name="Make a change" hint="Pick a tool, then use it on the original or on the result." bind:open={app.sections.start}>
    <ul class="starts">
      {#each starts as s}<li><button onclick={() => begin(s)}><Icon name={s.icon} />{s.name}</button><Help about={s.name} text={s.hint} /></li>{/each}
      <li class="tip">To change, join or remove a colour, click it below the result.</li>
    </ul></Section>
    {#if app.changeCount}<button class="wide" onclick={() => app.clearChanges()}>Remove all my changes</button>{/if}
    <p class="stored">Belongs to this image only. Opening another image starts fresh.</p>
  {/if}
</div>

<style>
  .tabs { display: flex; border-bottom: 1px solid var(--line); padding: 0 8px }
  .tabs button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; background: transparent; padding: 8px 10px 6px; font-weight: 600; color: var(--soft); white-space: nowrap; min-height: 42px }
  .tabs button[aria-selected='true'] { color: var(--ink); border-bottom-color: var(--accent) }
  .tabs b { display: inline-block; min-width: 19px; padding: 0 5px; margin-left: 3px; border-radius: 10px; background: var(--brand); color: var(--brand-ink); font-size: 12px; line-height: 19px }
  .tabs b.alert { background: #a3260f; color: #fff }
  .scroll { overflow-y: auto; padding: 12px 14px 20px; flex: 1; min-height: 0; scrollbar-gutter: stable }
  .intro { color: var(--soft); margin-bottom: 12px }
  .label { display: flex; align-items: center; gap: 6px; font-weight: 550; margin: 4px 0 6px }
  .segments { display: grid; grid-template-columns: repeat(3, 1fr) }
  .segments button { border-radius: 0; margin-left: -1px; padding-inline: 4px }
  .segments button:first-child { border-radius: 7px 0 0 7px; margin-left: 0 }
  .segments button:last-child { border-radius: 0 7px 7px 0 }
  .note { color: var(--soft); font-size: 12.5px; margin: 5px 0 6px }
  .stored { color: var(--soft); font-size: 12.5px; border-top: 1px solid var(--line); margin-top: 10px; padding-top: 10px }
  ul { list-style: none; margin: 0; padding: 0 }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px }
  .chips li { display: flex; align-items: center; border: 1px solid var(--line); border-radius: 7px }
  .chips input { border: 0; width: 34px }
  .chips button { width: 24px; min-height: 30px }
  .add { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; align-items: center }
  .add input[type='text'] { flex: 1 1 110px }
  .list li { display: flex; align-items: center; gap: 6px; padding: 2px 0; border-bottom: 1px solid var(--line) }
  .list span { flex: 1 }
  .list select { width: auto }
  .list i { display: inline-block; width: 16px; height: 16px; border-radius: 4px; border: 1px solid var(--soft); vertical-align: -3px }
  .link { border: 0; background: transparent; padding: 0; min-height: 30px; text-decoration: underline; text-underline-offset: 3px }
  .list .on { background: color-mix(in srgb, var(--focus) 12%, transparent); padding-left: 8px }
  .list small { display: block; color: var(--warn) }
  .list .bad { background: color-mix(in srgb, var(--warn) 9%, transparent); padding-left: 8px }
  .alertbox { color: var(--warn); font-weight: 600; margin-bottom: 6px }
  .wide { width: 100%; margin-top: 10px }
  .starts li { display: flex; align-items: center; gap: 8px; margin-top: 6px }
  .starts li button:first-child { flex: 1; display: flex; align-items: center; gap: 9px }
  .tip { color: var(--soft) }
</style>
