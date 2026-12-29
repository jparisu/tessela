<script lang="ts">
  import { tintHex } from '../engine/color'
  import { ringPoints } from '../engine/contours'
  import { haloFor } from '../export/scene'
  import { drawItem, toPath } from '../export/writers'
  import { rasterLine, splitRegion } from '../engine/edits'
  import { toArt } from '../engine/geometry'
  import type { Pt } from '../engine/types'
  import Icon, { type IconName } from './Icon.svelte'
  import Viewer from './Viewer.svelte'
  import { useApp, type Look, type ResultTool } from './state.svelte'

  const app = useApp()

  let line = $state.raw<Pt[]>([])
  let mergeFrom = $state(-1)
  let hoverRegion = $state(-1)

  const tool = $derived(app.resultTool)
  const tools: { id: ResultTool; icon: IconName; name: string }[] = [
    { id: 'select', icon: 'select', name: 'Select a region' }, { id: 'merge', icon: 'merge', name: 'Merge two regions' }, { id: 'split', icon: 'cut', name: 'Cut a region in two' },
  ]
  const looks: { id: Look; name: string; hint: string }[] = $derived(app.stop ? [
    { id: 'finished', name: 'Regions', hint: 'Every region in its average colour' }, { id: 'page', name: 'Lines', hint: 'Only the borders' }, { id: 'overlay', name: 'Over photo', hint: 'The borders over your image' },
  ] : [
    { id: 'page', name: 'Page', hint: 'The page to print' }, { id: 'coloured', name: 'Coloured', hint: 'Coloured in, with numbers' },
    { id: 'finished', name: 'Finished', hint: 'Coloured in, without numbers' }, { id: 'overlay', name: 'Over photo', hint: 'The page over your image' },
  ])
  const hint = $derived(tool === 'merge' ? (mergeFrom < 0 ? 'Click the region to keep.' : 'Now click the neighbour to join to it.') : tool === 'split' ? 'Draw a short line right across a region, or across the bridge between two parts.' : '')
  $effect(() => { void app.result; mergeFrom = -1; hoverRegion = -1 })
  const choose = (t: ResultTool) => { line = []; mergeFrom = -1; app.resultTool = t; app.sheet = 0 }

  const page = $derived(app.pages?.pages[0])
  const L = $derived(app.pages?.layout)
  // Building the paths once per result keeps panning and zooming smooth
  const paths = $derived(page?.items.map((i) => [i, toPath(i)] as const) ?? [])

  // The legend's own page, when there is one and it is on show
  const second = $derived(app.sheet ? app.pages?.pages[1] : undefined)
  const legendPaths = $derived(second?.items.map((i) => [i, toPath(i)] as const) ?? [])
  let legendView = $state({ zoom: 1, x: 0.5, y: 0.5 })
  const paperShadow = (ctx: CanvasRenderingContext2D) => { ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3; ctx.lineJoin = ctx.lineCap = 'round' }
  const drawLegend = $derived.by(() => {
    const list = legendPaths
    return (ctx: CanvasRenderingContext2D) => { ctx.save(); paperShadow(ctx); for (const [i, p] of list) { drawItem(ctx, i, p); ctx.shadowColor = 'transparent' } ctx.restore() }
  })

  /** How strongly the other regions of the selected region's colour are filled */
  const SOFT = 0.4
  /** The selected region, or every region of the selected colour: shown in the colour it will have */
  const lit = $derived.by(() => {
    const r = app.result
    if (!r || !L) return null
    const sel = app.selectedRegion, col = app.pickedIndex
    const has = (q: number) => q >= 0 && (sel >= 0 ? q === sel : r.regions[q].color === col)
    if (sel < 0 && col < 0) return null
    const colour = sel >= 0 ? r.regions[sel].color : col, kin = (q: number) => q >= 0 && r.regions[q].color === colour && !has(q)
    const path = new Path2D(), soft = new Path2D(), s = L.scale
    const trace = (path: Path2D, test: (q: number) => boolean) => r.regions.forEach((g, q) => { if (test(q)) for (const ring of g.rings) { ringPoints(r.arcs, ring).forEach((v, i, p) => { if (i % 2) (i > 1 ? path.lineTo(L.x + p[i - 1] * s, L.y + v * s) : path.moveTo(L.x + p[0] * s, L.y + v * s)) }); path.closePath() } })
    trace(path, has); trace(soft, kin)
    return { has, kin, path, soft, hex: r.palette[colour].hex }
  })

  /** Cuts that need another one before they separate anything */
  const unfinished = $derived(tool === 'split' ? app.project.edits.flatMap((e) => (e.kind === 'split' && app.result?.issues.some((i) => i.id === e.id && i.soft) ? [e.line.map((q) => toArt(app.resultParams, q))] : [])) : [])

  const draw = $derived.by(() => {
    const list = paths, lay = L, r = app.result, look = app.look, photo = app.preview, glow = lit, keep = mergeFrom, hov = hoverRegion, l = line, halves = unfinished
    return (ctx: CanvasRenderingContext2D, k: number) => {
      if (!lay || !r) return
      const px = 1 / k
      ctx.save()
      ctx.translate(-lay.x, -lay.y)
      paperShadow(ctx)
      let filled = !glow
      const solid = look === 'coloured' || look === 'finished'
      const fill = () => {
        filled = true; ctx.fillStyle = glow!.hex; ctx.fill(glow!.path, 'evenodd')
        // On a coloured page they already have the colour, and only the outline marks them
        if (!solid) { ctx.globalAlpha = SOFT; ctx.fill(glow!.soft, 'evenodd'); ctx.globalAlpha = 1 }
      }
      list.forEach(([i, p], n) => {
        // Under the lines and numbers, over any other fill
        if (!filled && (i.t === 'text' || !i.fill)) fill()
        if (i.t === 'text' && i.region !== undefined && glow?.has(i.region)) i = { ...i, halo: haloFor(i.color, glow.hex) }
        else if (!solid && i.t === 'text' && i.region !== undefined && glow?.kin(i.region)) i = { ...i, halo: haloFor(i.color, tintHex(glow.hex, SOFT)) }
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
      if (glow) { ctx.globalAlpha = 0.6; outline(glow.kin); stroke('#111111', 1); ctx.globalAlpha = 1 }
      if (hov >= 0 && !glow?.has(hov)) { outline((q) => q === hov); stroke('#0d5c5f', 1.5) }
      if (glow) { outline(glow.has); stroke('#111111', 2) }
      if (keep >= 0) { outline((q) => q === keep); stroke('#c8471f', 3) }
      for (const cut of halves) { ctx.beginPath(); cut.forEach(([u, v], i) => (i ? ctx.lineTo(u * lay.w, v * lay.h) : ctx.moveTo(u * lay.w, v * lay.h))); stroke('#c8471f', 2) }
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
  /**
   * Which region a line is meant to cut. A short line across a thin bridge lies mostly in the regions beside it, so what
   * counts is which region the line really divides, starting from its middle.
   */
  function release() {
    const l = line, r = app.result
    line = []
    if (l.length < 2 || !r) return
    const { width: W, height: H, regionMap: m } = r, at = l.map(([u, v]): Pt => [u * W, v * H]), cut = [...rasterLine(at, W, H)]
    if (cut.length < 3) return
    const mid = cut.length / 2, crossed = [...new Set(cut.map((i) => m[i]))]
      .map((q) => ({ q, off: Math.min(...cut.flatMap((i, k) => (m[i] === q ? [Math.abs(k - mid)] : []))) })).sort((a, b) => a.off - b.off).slice(0, 10).map((c) => c.q)
    const set = new Set(cut), divided = crossed.find((q) => splitRegion(m, W, H, q, set))
    if (divided !== undefined) return app.splitRegion(divided, l)
    // Right across, but the two sides still meet somewhere else: the next cut may finish it
    const edge = (i: number) => i % W < 2 || i % W > W - 3 || i < 2 * W || i >= (H - 2) * W, end = (i: number, q: number) => m[i] !== q || edge(i)
    const partly = crossed.find((q) => end(cut[0], q) && end(cut[cut.length - 1], q))
    if (partly === undefined) return app.say('Nothing was cut. The line has to go right across a region, from one side to the other.')
    app.splitRegion(partly, l)
    if (r.regions[partly].shape !== 'all') app.say('The two sides are still joined somewhere else. Cut there too, and they come apart.')
  }
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') { if (tool !== 'select') choose('select'); else app.deselect() } }} />

<div class="tools" role="toolbar" aria-label="Result tools">
  {#each tools as t}<button class="icon" title={t.name} aria-label={t.name} aria-pressed={tool === t.id} onclick={() => choose(t.id)}><Icon name={t.icon} /></button>{/each}
  <span class="gap"></span>
  <div class="looks" role="group" aria-label="View">
    {#each looks as o}<button title={o.hint} aria-pressed={app.look === o.id} onclick={() => (app.look = o.id)}>{o.name}</button>{/each}
  </div>
  {#if (app.pages?.pages.length ?? 0) > 1}
    <div class="looks sheets" role="group" aria-label="Page">{#each ['Picture', 'Legend'] as name, i}<button aria-pressed={i === (second ? 1 : 0)} onclick={() => (app.sheet = i)}>{name} page</button>{/each}</div>
  {/if}
</div>
<div class="stage">
  {#if second}
    <Viewer label="Colour legend" w={second.w} h={second.h} view={legendView} draw={drawLegend} />
  {:else if L && page}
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
  .sheets { margin-left: auto }
  .stage { position: relative; flex: 1; min-height: 0; background: var(--desk); overflow: hidden }
  .hint { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 20px); background: var(--ink); color: var(--panel); padding: 5px 12px; border-radius: 7px; pointer-events: none; font-size: 13px }
  .bar { position: absolute; inset: 0 0 auto; height: 3px; background: linear-gradient(90deg, transparent, var(--accent), transparent); animation: slide 1s linear infinite }
  @keyframes slide { from { transform: translateX(-100%) } to { transform: translateX(100%) } }
  @media (prefers-reduced-motion: reduce) { .bar { animation: none; background: var(--accent) } }
</style>
