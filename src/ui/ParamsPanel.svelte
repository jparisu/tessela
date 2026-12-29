<script lang="ts">
  import { normaliseHex } from '../engine/color'
  import { artPixels } from '../engine/geometry'
  import { baseline, fieldsOf, isChanged, levelParams, SECTIONS, STEPS, STYLES, type Section as Id } from '../engine/schema'
  import type { Area, Edit, Params } from '../engine/types'
  import Field from './Field.svelte'
  import Help from './Help.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import Section from './Section.svelte'
  import { aspects, useApp, type SourceTool, type ResultTool, type Tab } from './state.svelte'

  let { clear }: { clear: () => void } = $props()
  const app = useApp(), steps = app.flow === 'steps'

  const p = $derived(app.project.params)
  const fields = (s: Id) => fieldsOf(s, app.flow).filter((f) => !f.when || f.when(p))
  const tabs: { id: Tab; name: string }[] = steps ? [...STEPS, { id: 'mine', name: 'Changes' }] : [{ id: 'picture', name: 'Picture' }, { id: 'page', name: 'Page' }, { id: 'mine', name: 'My changes' }]
  const sections = $derived(SECTIONS.filter((s) => (steps ? s.step : s.tab) === app.tab))
  const intro = $derived(({
    picture: 'How your image is turned into regions and colours.', page: 'How the page looks when printed: size, legend, numbers and lines.',
    image: 'First get the photo ready. You can come back to any step at any time.',
    regions: 'Decide the shapes. Each region shows its average colour for now. The colours come next, and will not move a border.',
    colours: 'Choose the pencils. Your regions stay exactly as they are.', mine: '',
  } satisfies Record<Tab, string>)[app.tab])
  const at = $derived(STEPS.findIndex((s) => s.id === app.tab))
  /** Settings of a section that differ from the chosen style */
  const changed = (s: Id): (keyof Params)[] => [
    ...fieldsOf(s, app.flow).filter((f) => isChanged(p, f.key)).map((f) => f.key),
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
  const issue = (id: string) => app.result?.issues.find((i) => i.id === id)
  const FROZEN = { both: 'Frozen', regions: 'Regions frozen', colours: 'Colours frozen' }
  const purpose = (a: Area) => (a.frozen ? FROZEN[a.frozen.keeps ?? 'both'] : a.use === 'single' ? 'One region' : a.use === 'detail' ? `Detail ${a.level ?? p.level}${a.outline ? ', fixed outline' : ''}` : a.colors ? '' : 'No purpose yet') + (a.colors ? `${a.frozen || a.use !== 'none' ? ', ' : ''}${a.colors} colours` : '')
  const is = (...k: Edit['kind'][]) => app.project.edits.filter((e) => k.includes(e.kind))
  const cropped = $derived(p.crop.w < 0.9999 || p.crop.h < 0.9999)
  const turned = $derived(p.rotate !== 0 || p.flipH || p.flipV || p.angle !== 0)
  const resized = $derived(p.resize !== 100 || p.stretch !== 100)
  const broken = $derived(app.result?.issues.filter((i) => !i.soft).length ?? 0)
  const starts: { icon: IconName; name: string; hint: string; source?: SourceTool; result?: ResultTool }[] = [
    { icon: 'lasso', name: 'Mark an area', hint: 'Draw around something on the original. Then make it one region, give it its own detail level, or freeze it as it is.', source: 'lasso' },
    { icon: 'brush', name: 'Paint detail', hint: 'Choose a detail level and paint it over a face or a busy background on the original.', source: 'brush' },
    { icon: 'select', name: 'Recolour a region', hint: 'Click a region in the result, then choose its colour.', result: 'select' },
    { icon: 'merge', name: 'Merge two regions', hint: 'Click two touching regions in the result to join them.', result: 'merge' },
    { icon: 'cut', name: 'Cut a region in two', hint: 'Draw a short line across a region in the result, or across the thin bridge between two parts. They stay apart, even with the same colour.', result: 'split' },
  ]
  function begin(s: (typeof starts)[number]) {
    if (steps) app.tab = s.result === 'select' ? 'colours' : 'regions'
    if (s.source) { app.sourceTool = s.source; app.pane = 'source' }
    if (s.result) { app.resultTool = s.result; app.pane = 'result' }
  }

  // ---- Size in pixels
  let locked = $state(true)
  const natural = $derived(app.image ? artPixels({ ...p, resize: 100, stretch: 100 }, app.image.width, app.image.height) : { w: 1, h: 1 })
  const size = $derived(app.image ? artPixels(p, app.image.width, app.image.height) : { w: 1, h: 1 })
  function resize(side: 'w' | 'h', el: HTMLInputElement) {
    const v = Math.round(+el.value), fine = (x: number, a: number, b: number) => Math.min(b, Math.max(a, Math.round(x * 100) / 100))
    if (v > 0) {
      const next = { ...size, [side]: v }
      if (locked) app.patch({ resize: fine(side === 'w' ? (100 * v) / ((natural.w * p.stretch) / 100) : (100 * v) / natural.h, 10, 400) })
      else app.patch({ resize: fine((100 * next.h) / natural.h, 10, 400), stretch: fine((100 * (next.w / next.h)) / (natural.w / natural.h), 50, 200) })
    }
    el.value = String(size[side])
  }
  const turn = (by: 90 | 270) => app.patch({ rotate: ((p.rotate + by) % 360) as 0 })
</script>

{#snippet framing()}
  <div class="add tight">
    <button onclick={() => { app.pane = 'source'; void app.startCrop() }}><Icon name="crop" size={16} />Crop</button>
    <button class="icon" title="Rotate left" aria-label="Rotate left" onclick={() => turn(270)}><Icon name="rotateL" /></button>
    <button class="icon" title="Rotate right" aria-label="Rotate right" onclick={() => turn(90)}><Icon name="rotateR" /></button>
    <button class="icon" title="Flip left to right" aria-label="Flip left to right" onclick={() => app.flip('h')}><Icon name="flipH" /></button>
    <button class="icon" title="Flip top to bottom" aria-label="Flip top to bottom" onclick={() => app.flip('v')}><Icon name="flipV" /></button>
  </div>
{/snippet}

{#snippet pixels()}
  {#if p.paper === 'image'}
    <div class="label">Size in pixels <Help about="Size in pixels" text="The exact size of the result as PNG or SVG. Untick Keep proportions to stretch the picture into another shape." /></div>
    <div class="add tight"><input type="number" min="1" value={size.w} aria-label="Width in pixels" onchange={(e) => resize('w', e.currentTarget)} /><span>×</span><input type="number" min="1" value={size.h} aria-label="Height in pixels" onchange={(e) => resize('h', e.currentTarget)} />
      <label class="check"><input type="checkbox" bind:checked={locked} />Keep proportions</label></div>
  {/if}
{/snippet}

{#snippet hold(what: 'regions' | 'colours')}
  {@const on = aspects(app.whole?.frozen).includes(what)}
  <Section name="Freeze" hint={what === 'regions' ? 'Protects every border from later changes. To protect only a part, mark an area on the original or click a region in the result.' : 'Protects the colour of every region from later changes. To protect less, click a region, a colour below the result, or mark an area.'} bind:open={app.sections.whole}>
    <label class="check"><input type="checkbox" checked={on} onchange={(e) => { const el = e.currentTarget; void app.holdArea(null, what, el.checked).then(() => (el.checked = aspects(app.whole?.frozen).includes(what))) }} />Freeze all {what}</label>
    <p class="note">{what === 'regions' ? (on ? 'No setting moves a border now. Colours can still change.' : 'Do this once you like the shapes.') : on ? 'Every region keeps its colour. A region you change later takes the colour that was there.' : 'Do this once you like the colours.'}</p>
  </Section>
{/snippet}

{#snippet list(s: Id)}
  {#each fields(s) as f (f.key)}
    <Field field={f} value={p[f.key]} onchange={(v, live) => app.set(f.key, v, live)} onreset={isChanged(p, f.key) ? () => putBack([f.key]) : undefined} />
  {/each}
{/snippet}

{#snippet stored()}<p class="stored">{app.lent ? 'Some settings came with this ' + app.lent.from + '. Only those you change are kept for your next image.' : 'Remembered in this browser and used for your next image too.'}</p>{/snippet}

{#snippet refit()}
  {#if app.misfit}<div class="refit"><p>{app.misfit === 'crop' ? 'Regions and colours are still those of the uncropped picture.' : 'Regions keep the shapes made for the earlier page size.'}</p>
    <button title="Makes the regions anew with your settings. Areas, frozen parts and other changes are kept." onclick={() => app.refit()}><Icon name="reset" size={14} />Recalculate for this {app.misfit === 'crop' ? 'crop' : 'size'}</button></div>{/if}
{/snippet}

{#snippet editRow(e: Edit)}
  {@const no = issue(e.id)}
  <li class={no && !no.soft ? 'bad' : ''}>
    <span>
      {#if e.kind === 'palette'}<i style:background={e.from}></i> changed to <i style:background={e.to}></i>
      {:else if e.kind === 'remove'}<i style:background={e.color}></i> removed
      {:else if e.kind === 'region'}Region coloured <i style:background={e.color}></i>
      {:else}{e.kind === 'merge' ? 'Two regions merged' : 'Region cut'}{/if}
      {#if no}<small class={no.soft ? 'soft' : ''}>{no.soft ? '' : 'Not applied: '}{no.message}</small>{/if}
    </span>
    <button class="icon" aria-label="Undo this change" title="Undo this change" onclick={() => app.removeEdit(e.id)}><Icon name="trash" size={15} /></button>
  </li>
{/snippet}

<div class={['tabs', steps && 'steps']} role="tablist" aria-label={steps ? 'Steps' : 'Settings'}>
  {#each tabs as { id, name }}
    <button role="tab" id={`tab-${id}`} aria-selected={app.tab === id} aria-controls="tabpanel" onclick={() => (app.tab = id)}>{name}
      {#if id === 'mine' && app.changeCount}<b class={broken ? 'alert' : ''}>{app.changeCount}</b>{/if}</button>
  {/each}
</div>

<div class="scroll" role="tabpanel" id="tabpanel" aria-labelledby={`tab-${app.tab}`}>
  {#if app.tab !== 'mine'}
    <p class="intro">{#if at >= 0}<strong>Step {at + 1} of {STEPS.length}.</strong>{' '}{/if}{intro}</p>
    {#if app.frozenCount && app.tab !== 'page' && app.tab !== 'image'}<p class="cold"><Icon name="lock" size={14} /><span>{app.frozenCount === 1 ? 'One part is' : `${app.frozenCount} parts are`} frozen, and not changed by these settings. <button class="link" onclick={() => { app.tab = 'mine'; app.sections.areas = true }}>Show</button></span></p>{/if}
    {#each sections as s (s.id)}
      <Section name={steps && s.id === 'main' ? 'Detail' : s.name} hint={s.hint} bind:open={app.sections[s.id]} changed={changed(s.id).length} onreset={() => putBack(changed(s.id))}>
        {#if s.id === 'main'}
          <div class="label">Style <Help about="Style" text="A starting point for everything. It also sets line widths and number sizes on the Page tab. You can change any setting afterwards." /></div>
          <div class="segments" role="group" aria-label="Style">
            {#each STYLES as s}<button aria-pressed={p.style === s.id} onclick={() => app.applyStyle(s.id)}>{s.name}</button>{/each}
          </div>
          <p class="note">{STYLES.find((s) => s.id === p.style)!.hint}{allChanged ? app.lent ? `. Fine-tuned for this ${app.lent.from}.` : `. Adjusted by you in ${allChanged} place${allChanged === 1 ? '' : 's'}.` : ''}</p>
        {/if}
        {#if s.id === 'frame'}{@render framing()}{/if}
        {@render list(s.id)}
        {#if s.id === 'frame'}{@render pixels()}{/if}
        {#if s.id === 'paper' || s.id === 'frame'}{@render refit()}{/if}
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
    {#if steps && (app.tab === 'regions' || app.tab === 'colours')}{@render hold(app.tab)}{/if}
    {@render stored()}
  {:else}
    <p class="intro">What you changed by hand on this image. It is applied on top of the settings, and applied again whenever a setting changes.</p>
    {#if app.changeCount}<button class="wide" onclick={clear}><Icon name="trash" size={15} />Remove all my changes…</button>{/if}
    {#if broken}<p class="alertbox">{broken} change{broken === 1 ? ' was' : 's were'} not applied. The reason is next to {broken === 1 ? 'it' : 'each'}. </p>{/if}
    {@render refit()}
    {#if cropped || turned || resized}
      <Section name="Framing" hint="Crop, rotation, flips and size of the original. They never change your regions or colours." bind:open={app.sections.framing}>
      <ul class="list">
        {#if cropped}<li><span>Cropped</span><button class="icon" aria-label="Undo crop" title="Undo crop" onclick={() => app.patch({ crop: { x: 0, y: 0, w: 1, h: 1 } })}><Icon name="trash" size={15} /></button></li>{/if}
        {#if turned}<li><span>{p.angle && !p.rotate && !p.flipH && !p.flipV ? 'Straightened' : 'Rotated or flipped'}</span><button class="icon" aria-label="Undo rotation and flips" title="Undo" onclick={() => app.patch({ rotate: 0, flipH: false, flipV: false, angle: 0 })}><Icon name="trash" size={15} /></button></li>{/if}
        {#if resized}<li><span>Resized to {size.w} × {size.h} px</span><button class="icon" aria-label="Undo resizing" title="Undo" onclick={() => app.patch({ resize: 100, stretch: 100 })}><Icon name="trash" size={15} /></button></li>{/if}
      </ul></Section>
    {/if}
    {#if app.project.areas.length || app.project.strokes.length}
      <Section name="Areas on the original" hint="Parts of the original you marked: as one region, with their own detail level, or frozen. Click one to change it." bind:open={app.sections.areas}>
      <ul class="list">
        {#each app.project.areas as a (a.id)}
          {@const no = issue(a.id)}
          <li class={[app.areaId === a.id && 'on', no && 'bad']}><span><button class="link" title="Show it on the original, to change it" onclick={() => { app.pane = a.points.length || a.covers !== 'inside' ? 'source' : 'result'; app.showArea(a) }}>{app.nameOf(a)}</button>{#if no}<small>{no.message}</small>{/if}</span>
            <em>{#if a.frozen}<Icon name="lock" size={13} />{/if}{purpose(a)}</em>
            <button class="icon" aria-label={`Remove ${app.nameOf(a)}`} title={a.frozen ? 'Remove, and allow changes again' : 'Remove'} onclick={() => app.removeArea(a.id)}><Icon name="trash" size={15} /></button></li>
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
    <p class="stored">Belongs to this image only, and is saved with the project.</p>
  {/if}
</div>
{#if at >= 0}
  <div class="next">{#if at}<button onclick={() => (app.tab = STEPS[at - 1].id)}>Back</button>{/if}
    {#if at < STEPS.length - 1}<button class="primary" onclick={() => (app.tab = STEPS[at + 1].id)}>Next: {STEPS[at + 1].name}<Icon name="expand" size={15} /></button>{/if}</div>
{/if}

<style>
  .tabs { display: flex; border-bottom: 1px solid var(--line); padding: 0 8px }
  .tabs button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; background: transparent; padding: 8px 10px 6px; font-weight: 600; color: var(--soft); white-space: nowrap; min-height: 42px }
  .tabs button[aria-selected='true'] { color: var(--ink); border-bottom-color: var(--accent) }
  .tabs b { display: inline-block; min-width: 19px; padding: 0 5px; margin-left: 3px; border-radius: 10px; background: var(--brand); color: var(--brand-ink); font-size: 12px; line-height: 19px }
  .tabs b.alert { background: #a3260f; color: #fff }
  .steps { padding: 0 4px }
  .steps button { padding-inline: 5px; flex: 1 1 auto }
  .next { display: flex; gap: 8px; justify-content: space-between; padding: 8px 14px; border-top: 1px solid var(--line) }
  .next .primary { margin-left: auto; display: flex; align-items: center; gap: 5px }
  .check { display: flex; align-items: center; gap: 8px; min-height: 34px }
  .tight { margin: 2px 0 6px }
  .tight > button:not(.icon) { display: flex; align-items: center; gap: 7px }
  .tight input[type='number'] { width: 78px }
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
  .list i { display: inline-block; width: 16px; height: 16px; border-radius: 4px; border: 1px solid var(--soft); vertical-align: -3px }
  .link { border: 0; background: transparent; padding: 0; min-height: 30px; text-decoration: underline; text-underline-offset: 3px }
  .list em { font-style: normal; color: var(--soft); font-size: 12.5px; display: flex; align-items: center; gap: 4px }
  .list .on { background: color-mix(in srgb, var(--focus) 12%, transparent); padding-left: 8px }
  .list small { display: block; color: var(--warn) }
  .list small.soft { color: var(--soft) }
  .list .bad { background: color-mix(in srgb, var(--warn) 9%, transparent); padding-left: 8px }
  .cold { display: flex; gap: 8px; align-items: baseline; font-size: 13px; background: color-mix(in srgb, #4aa3dc 16%, transparent); border-radius: 7px; padding: 5px 10px; margin-bottom: 10px }
  .cold .link { min-height: 0 }
  .refit { display: grid; gap: 7px; justify-items: start; background: color-mix(in srgb, var(--focus) 9%, transparent); border-radius: 7px; padding: 9px 11px; margin: 10px 0 }
  .refit p { font-size: 13px }
  .refit button { display: flex; align-items: center; gap: 7px }
  .alertbox { color: var(--warn); font-weight: 600; margin-bottom: 6px }
  .wide { width: 100%; margin-bottom: 12px; display: flex; align-items: center; justify-content: center; gap: 7px }
  .starts li { display: flex; align-items: center; gap: 8px; margin-top: 6px }
  .starts li button:first-child { flex: 1; display: flex; align-items: center; gap: 9px }
  .tip { color: var(--soft) }
</style>
