<script lang="ts">
  import { ringPoints } from '../engine/contours'
  import { haloFor } from '../export/scene'
  import { drawItem, toPath } from '../export/writers'
  import type { Pt } from '../engine/types'
  import Icon, { type IconName } from './Icon.svelte'
  import Viewer from './Viewer.svelte'
  import { app, type Look, type ResultTool } from './state.svelte'

  let line = $state.raw<Pt[]>([])
  let mergeFrom = $state(-1)
  let hoverRegion = $state(-1)

  const tool = $derived(app.resultTool)
  const tools: { id: ResultTool; icon: IconName; name: string }[] = [
    { id: 'select', icon: 'select', name: 'Select a region' }, { id: 'merge', icon: 'merge', name: 'Merge two regions' }, { id: 'split', icon: 'split', name: 'Split a region' },
  ]
  const looks: { id: Look; name: string }[] = [{ id: 'page', name: 'Page' }, { id: 'coloured', name: 'Coloured' }, { id: 'overlay', name: 'Over photo' }]
  const hint = $derived(tool === 'merge' ? (mergeFrom < 0 ? 'Click the region to keep.' : 'Now click the neighbour to join to it.') : tool === 'split' ? 'Draw a line across a region, from edge to edge.' : '')
  $effect(() => { void app.result; mergeFrom = -1; hoverRegion = -1 })
  const choose = (t: ResultTool) => { line = []; mergeFrom = -1; app.resultTool = t }

  const page = $derived(app.pages?.pages[0])
  const L = $derived(app.pages?.layout)
  // Building the paths once per result keeps panning and zooming smooth
  const paths = $derived(page?.items.map((i) => [i, toPath(i)] as const) ?? [])

  /** The selected region, or every region of the selected colour: shown in the colour it will have */
  const lit = $derived.by(() => {
    const r = app.result
    if (!r || !L) return null
    const sel = app.selectedRegion, col = app.pickedIndex
    const has = (q: number) => q >= 0 && (sel >= 0 ? q === sel : r.regions[q].color === col)
    if (sel < 0 && col < 0) return null
    const path = new Path2D(), s = L.scale
    r.regions.forEach((g, q) => { if (has(q)) for (const ring of g.rings) { ringPoints(r.arcs, ring).forEach((v, i, p) => { if (i % 2) (i > 1 ? path.lineTo(L.x + p[i - 1] * s, L.y + v * s) : path.moveTo(L.x + p[0] * s, L.y + v * s)) }); path.closePath() } })
    return { has, path, hex: r.palette[sel >= 0 ? r.regions[sel].color : col].hex }
  })

  const draw = $derived.by(() => {
    const list = paths, lay = L, r = app.result, look = app.look, photo = app.preview, glow = lit, keep = mergeFrom, hov = hoverRegion, l = line
    return (ctx: CanvasRenderingContext2D, k: number) => {
      if (!lay || !r) return
      const px = 1 / k
      ctx.save()
      ctx.translate(-lay.x, -lay.y)
      ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3
      ctx.lineJoin = ctx.lineCap = 'round'
      let filled = !glow
      const fill = () => { filled = true; ctx.fillStyle = glow!.hex; ctx.fill(glow!.path, 'evenodd') }
      list.forEach(([i, p], n) => {
        // Under the lines and numbers, over any other fill
        if (!filled && (i.t === 'text' || !i.fill)) fill()
        if (i.t === 'text' && i.region !== undefined && glow?.has(i.region)) i = { ...i, halo: haloFor(i.color, glow.hex) }
        drawItem(ctx, i, p)
        if (n === 0) {
          ctx.shadowColor = 'transparent'
          if (look === 'overlay' && photo) { ctx.globalAlpha = 0.55; ctx.drawImage(photo, lay.x, lay.y, lay.w, lay.h); ctx.globalAlpha = 1 }
        }
      })
      if (!filled) fill()
      ctx.restore()
      const outline = (test: (q: number) => boolean) => {
        const s = lay.scale
        ctx.beginPath()
        for (const a of r.arcs) if (test(a.l) !== test(a.r)) for (let i = 0; i < a.pts.length; i += 2) i ? ctx.lineTo(a.pts[i] * s, a.pts[i + 1] * s) : ctx.moveTo(a.pts[0] * s, a.pts[1] * s)
      }
      const stroke = (c: string, w: number) => { ctx.setLineDash([]); ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = (w + 2) * px; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = w * px; ctx.stroke() }
      if (hov >= 0 && !glow?.has(hov)) { outline((q) => q === hov); stroke('#0d5c5f', 1.5) }
      if (glow) { outline(glow.has); stroke('#111111', 2) }
      if (keep >= 0) { outline((q) => q === keep); stroke('#c8471f', 3) }
      if (l.length) { ctx.beginPath(); l.forEach(([u, v], i) => (i ? ctx.lineTo(u * lay.w, v * lay.h) : ctx.moveTo(u * lay.w, v * lay.h))); stroke('#c8471f', 2) }
    }
  })

  function tap(p: Pt) {
    const q = app.regionAt(p)
    if (tool === 'select') app.select(q >= 0 && q !== app.selectedRegion ? p : null)
    else if (tool === 'merge' && q >= 0) {
      if (mergeFrom < 0) mergeFrom = q
      else if (q !== mergeFrom) { app.mergeRegions(mergeFrom, q); mergeFrom = -1 }
    }
  }
  function release() {
    const l = line
    line = []
    if (l.length < 2 || !app.result) return
    // The region most of the line passes through is the one to cut
    const votes = new Map<number, number>()
    for (let i = 1; i < l.length; i++) for (let t = 0; t < 12; t++) {
      const q = app.regionAt([l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * t) / 12, l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * t) / 12])
      if (q >= 0) votes.set(q, (votes.get(q) ?? 0) + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]))
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0]
    if (best) app.splitRegion(best[0], l)
  }
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') { if (tool !== 'select') choose('select'); else app.deselect() } }} />

<div class="tools" role="toolbar" aria-label="Result tools">
  {#each tools as t}<button class="icon" title={t.name} aria-label={t.name} aria-pressed={tool === t.id} onclick={() => choose(t.id)}><Icon name={t.icon} /></button>{/each}
  <span class="gap"></span>
  <div class="looks" role="group" aria-label="View">
    {#each looks as o}<button aria-pressed={app.look === o.id} onclick={() => (app.look = o.id)}>{o.name}</button>{/each}
  </div>
</div>
<div class="stage">
  {#if L && page}
    <Viewer label="Colour-by-number result" w={L.w} h={L.h} around={{ l: L.x, t: L.y, r: L.pageW - L.x - L.w, b: L.pageH - L.y - L.h }} view={app.view} {draw}
      active={tool === 'split'} cursor={tool === 'split' ? 'crosshair' : 'pointer'}
      onpress={(p) => (line = [p])} ondrag={(p) => { if (line.length) line = [...line, p] }} onrelease={release} ontap={tap}
      onhover={(p) => (hoverRegion = p ? app.regionAt(p) : -1)} />
  {/if}
  {#if app.busy}<div class="bar" role="status" aria-label="Converting"></div>{/if}
  {#if hint}<p class="hint">{hint}</p>{/if}
</div>

<style>
  .tools { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--line); align-items: center }
  .gap { width: 1px; height: 20px; background: var(--line); margin: 0 5px }
  .looks { display: flex }
  .looks button { border-radius: 0; margin-left: -1px }
  .looks button:first-child { border-radius: 7px 0 0 7px }
  .looks button:last-child { border-radius: 0 7px 7px 0 }
  .stage { position: relative; flex: 1; min-height: 0; background: var(--desk); overflow: hidden }
  .hint { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 20px); background: var(--ink); color: var(--panel); padding: 5px 12px; border-radius: 7px; pointer-events: none; font-size: 13px }
  .bar { position: absolute; inset: 0 0 auto; height: 3px; background: linear-gradient(90deg, transparent, var(--accent), transparent); animation: slide 1s linear infinite }
  @keyframes slide { from { transform: translateX(-100%) } to { transform: translateX(100%) } }
  @media (prefers-reduced-motion: reduce) { .bar { animation: none; background: var(--accent) } }
</style>
