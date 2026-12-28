<script lang="ts">
  import { toArt } from '../engine/geometry'
  import { toHex } from '../engine/color'
  import type { DrawnRegion, Pt } from '../engine/types'
  import Icon, { type IconName } from './Icon.svelte'
  import Viewer from './Viewer.svelte'
  import { app, newId, type SourceTool } from './state.svelte'
  import { PAPERS } from '../engine/paper'

  let line = $state.raw<Pt[]>([])
  let hover = $state.raw<Pt | null>(null)
  let aspect = $state('free')
  let grab: { mode: string; at: Pt; rect: typeof app.cropRect } | null = null

  const tool = $derived(app.sourceTool)
  const picture = $derived(tool === 'crop' ? app.cropPreview : app.preview)
  const drawTools: { id: SourceTool; icon: IconName; name: string }[] = [
    { id: 'lasso', icon: 'lasso', name: 'Draw a region freehand' }, { id: 'polygon', icon: 'polygon', name: 'Draw a region point by point' },
    { id: 'rect', icon: 'rect', name: 'Rectangle region' }, { id: 'ellipse', icon: 'ellipse', name: 'Ellipse region' },
  ]
  const brushTools: { id: SourceTool; icon: IconName; name: string }[] = [
    { id: 'more', icon: 'more', name: 'More detail here' }, { id: 'less', icon: 'less', name: 'Less detail here' }, { id: 'erase', icon: 'erase', name: 'Erase detail marks' },
  ]
  const hints: Partial<Record<SourceTool, string>> = {
    lasso: 'Draw around an area. It becomes one region.', polygon: 'Click each corner. Click the first one, or press Enter, to finish.',
    rect: 'Drag to mark an area. It becomes one region.', ellipse: 'Drag to mark an area. It becomes one region.',
    more: 'Paint where you want more, smaller regions.', less: 'Paint where you want fewer, bigger regions.', erase: 'Paint over detail marks to remove them.',
    pick: 'Click a colour in the image to add it to your colours.', crop: 'Drag the frame or its corners.',
  }
  const choose = (t: SourceTool) => { line = []; app.sourceTool = app.sourceTool === t ? 'pan' : t }
  const isBrush = $derived(tool === 'more' || tool === 'less' || tool === 'erase')

  function turn(by: 90 | 270) {
    app.patch({ rotate: ((app.project.params.rotate + by) % 360) as 0 })
  }
  // A flip must act on what is on screen, so after a quarter turn the axes swap
  const flip = (across: 'h' | 'v') => {
    const p = app.project.params, h = (across === 'h') !== (p.rotate % 180 !== 0)
    app.patch(h ? { flipH: !p.flipH } : { flipV: !p.flipV })
  }

  function finishRegion(pts: Pt[]) {
    line = []
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    if (pts.length < 3 || Math.max(...xs) - Math.min(...xs) < 0.005 || Math.max(...ys) - Math.min(...ys) < 0.005) return
    const d: DrawnRegion = { id: newId(), mode: 'single', points: pts.map((p) => app.toOriginal(p)) }
    app.commit({ ...app.project, drawn: [...app.project.drawn, d] })
  }
  const box = (a: Pt, b: Pt): Pt[] => tool === 'ellipse'
    ? Array.from({ length: 48 }, (_, i): Pt => { const t = (i / 24) * Math.PI; return [(a[0] + b[0]) / 2 + (Math.abs(a[0] - b[0]) / 2) * Math.cos(t), (a[1] + b[1]) / 2 + (Math.abs(a[1] - b[1]) / 2) * Math.sin(t)] })
    : [a, [b[0], a[1]], b, [a[0], b[1]]]

  function cropMode(p: Pt): string {
    const r = app.cropRect, near = (a: number, b: number) => Math.abs(a - b) < 0.035
    const l = near(p[0], r.x), rr = near(p[0], r.x + r.w), t = near(p[1], r.y), b = near(p[1], r.y + r.h)
    const s = (t ? 't' : b ? 'b' : '') + (l ? 'l' : rr ? 'r' : '')
    return s || 'move'
  }
  function ratio(): number | null {
    const c = app.cropPreview!, unit = c.height / c.width
    if (aspect === 'square') return unit
    if (aspect === 'paper' && app.project.params.paper !== 'image') {
      const p = app.project.params, s = p.paper === 'custom' ? { w: p.paperW, h: p.paperH } : PAPERS[p.paper]
      const a = (Math.min(s.w, s.h) - 2 * p.margin) / (Math.max(s.w, s.h) - 2 * p.margin)
      return (c.width > c.height ? 1 / a : a) * unit
    }
    return null
  }
  function setCrop(x0: number, y0: number, x1: number, y1: number, anchor = '') {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1)
    let w = Math.max(0.04, x1 - x0), h = Math.max(0.04, y1 - y0)
    const q = ratio()
    if (q) { if (w / h > q) w = h * q; else h = w / q }
    if (anchor.includes('l')) x0 = x1 - w
    if (anchor.includes('t')) y0 = y1 - h
    app.cropRect = { x: Math.max(0, x0), y: Math.max(0, y0), w, h }
  }

  const clip = (p: Pt): Pt => [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))]
  function press(p: Pt) {
    if (tool === 'crop') grab = { mode: cropMode(p), at: p, rect: { ...app.cropRect } }
    else if (tool === 'polygon' || tool === 'pick') return
    else line = [clip(p)]
  }
  function drag(p: Pt) {
    if (tool === 'crop' && grab) {
      const { rect: r, mode, at } = grab, dx = p[0] - at[0], dy = p[1] - at[1]
      if (mode === 'move') app.cropRect = { ...r, x: Math.min(1 - r.w, Math.max(0, r.x + dx)), y: Math.min(1 - r.h, Math.max(0, r.y + dy)) }
      else setCrop(r.x + (mode.includes('l') ? dx : 0), r.y + (mode.includes('t') ? dy : 0), r.x + r.w + (mode.includes('r') ? dx : 0), r.y + r.h + (mode.includes('b') ? dy : 0), mode)
    } else if (line.length) {
      const q = clip(p)
      if (tool === 'rect' || tool === 'ellipse') line = [line[0], q]
      else if (Math.hypot(q[0] - line.at(-1)![0], q[1] - line.at(-1)![1]) > 0.003) line = [...line, q]
    }
  }
  function release() {
    grab = null
    if (!line.length || tool === 'polygon') return
    if (tool === 'lasso') finishRegion(line)
    else if (tool === 'rect' || tool === 'ellipse') { if (line.length > 1) finishRegion(box(line[0], line[1])); else line = [] }
    else if (isBrush) {
      const { crop } = app.project.params
      const stroke = { kind: tool as 'more', points: line.map((p) => app.toOriginal(p)), radius: app.brush * Math.max(crop.w, crop.h) }
      line = []
      app.commit({ ...app.project, strokes: [...app.project.strokes, stroke] })
    }
  }
  function tap(p: Pt) {
    if (p[0] < 0 || p[1] < 0 || p[0] > 1 || p[1] > 1 || !picture) return
    if (tool === 'polygon') {
      if (line.length > 2 && Math.hypot((p[0] - line[0][0]) * picture.width, (p[1] - line[0][1]) * picture.height) * app.view.zoom < picture.width * 0.025) finishRegion(line)
      else line = [...line, p]
    } else if (tool === 'pick') {
      const x = Math.max(1, Math.floor(p[0] * picture.width)) - 1, y = Math.max(1, Math.floor(p[1] * picture.height)) - 1
      const d = picture.getContext('2d')!.getImageData(x, y, 3, 3).data, s = [0, 0, 0]
      for (let i = 0; i < 36; i++) if (i % 4 < 3) s[i % 4] += d[i] / 9
      const hex = toHex(s.map(Math.round) as [number, number, number]), q = app.project.params
      app.tab = 'picture'; app.sections.colours = true // where the picked colour appears
      if (!q.lockedColors.includes(hex)) app.patch({ lockedColors: [...q.lockedColors, hex], colorMode: q.colorMode === 'auto' ? 'mixed' : q.colorMode })
      app.say(`Added ${hex} to your colours.`)
    } else if (tool === 'pan') app.select(p)
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') { if (tool === 'crop') app.endCrop(false); else if (line.length) line = []; else app.sourceTool = 'pan' }
    if (e.key === 'Enter' && tool === 'polygon' && line.length > 2) finishRegion(line)
  }

  const draw = $derived.by(() => {
    const img = picture, l = line, p = app.project, h = hover, cropping = tool === 'crop', rect = { ...app.cropRect }, brushSize = app.brush
    const res = app.result, sel = app.selectedRegion
    return (ctx: CanvasRenderingContext2D, k: number) => {
      if (!img) return
      const W = img.width, H = img.height, px = 1 / k
      ctx.imageSmoothingEnabled = k < 3
      ctx.drawImage(img, 0, 0)
      const trace = (pts: Pt[]) => { ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(u * W, v * H) : ctx.moveTo(u * W, v * H))) }
      const twoTone = (color: string) => { ctx.lineJoin = 'round'; ctx.lineWidth = 4 * px; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); ctx.lineWidth = 2 * px; ctx.strokeStyle = color; ctx.stroke() }
      if (cropping) {
        ctx.fillStyle = 'rgba(10,16,15,.6)'
        ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(rect.x * W, rect.y * H, rect.w * W, rect.h * H); ctx.fill('evenodd')
        ctx.beginPath(); ctx.rect(rect.x * W, rect.y * H, rect.w * W, rect.h * H); twoTone('#c8471f')
        for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          ctx.beginPath(); ctx.arc((rect.x + x * rect.w) * W, (rect.y + y * rect.h) * H, 7 * px, 0, 7)
          ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2 * px; ctx.stroke()
        }
        return
      }
      const mark = (pts: Pt[], r: number, kind: string) => {
        ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 2 * r
        ctx.strokeStyle = kind === 'more' ? 'rgba(226,96,58,.42)' : kind === 'less' ? 'rgba(20,110,200,.42)' : 'rgba(255,255,255,.5)'
        trace(pts.length > 1 ? pts : [pts[0], pts[0]]); ctx.stroke()
      }
      if (isBrush) for (const s of p.strokes) if (s.kind !== 'erase') mark(s.points.map((q) => toArt(p.params, q)), (s.radius / Math.max(p.params.crop.w, p.params.crop.h)) * Math.max(W, H), s.kind)
      for (const d of p.drawn) { trace(d.points.map((q) => toArt(p.params, q))); ctx.closePath(); ctx.setLineDash(d.mode === 'border' ? [8 * px, 5 * px] : []); twoTone('#0d5c5f'); ctx.setLineDash([]) }
      // The region selected in the result, outlined here too
      if (res && sel >= 0) {
        ctx.save(); ctx.scale(W / res.width, H / res.height); ctx.beginPath()
        for (const a of res.arcs) if (a.l === sel || a.r === sel) for (let i = 0; i < a.pts.length; i += 2) i ? ctx.lineTo(a.pts[i], a.pts[i + 1]) : ctx.moveTo(a.pts[0], a.pts[1])
        ctx.restore(); twoTone('#111111')
      }
      if (l.length) {
        if (isBrush) mark(l, brushSize * Math.max(W, H), tool)
        else {
          trace(tool === 'rect' || tool === 'ellipse' ? (l.length > 1 ? box(l[0], l[1]) : l) : tool === 'polygon' && h ? [...l, h] : l)
          if (tool !== 'polygon') ctx.closePath()
          twoTone('#c8471f')
          if (tool === 'polygon') { ctx.beginPath(); ctx.arc(l[0][0] * W, l[0][1] * H, 6 * px, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke() }
        }
      }
      if (isBrush && h) { ctx.beginPath(); ctx.arc(h[0] * W, h[1] * H, brushSize * Math.max(W, H), 0, 7); ctx.lineWidth = px * 1.5; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.setLineDash([4 * px, 4 * px]); ctx.strokeStyle = '#111'; ctx.stroke(); ctx.setLineDash([]) }
    }
  })
</script>

<svelte:window onkeydown={key} />

<div class="tools" role="toolbar" aria-label="Original image tools">
  {#if tool === 'crop'}
    <label class="inline">Shape
      <select bind:value={aspect} onchange={() => setCrop(app.cropRect.x, app.cropRect.y, app.cropRect.x + app.cropRect.w, app.cropRect.y + app.cropRect.h)}>
        <option value="free">Free</option>{#if app.project.params.paper !== 'image'}<option value="paper">Fill the paper</option>{/if}<option value="square">Square</option>
      </select></label>
    <button onclick={() => (app.cropRect = { x: 0, y: 0, w: 1, h: 1 })}>Whole image</button>
    <button onclick={() => app.endCrop(false)}>Cancel</button>
    <button class="primary" onclick={() => app.endCrop(true)}>Crop</button>
  {:else}
    <button class="icon" title="Move and zoom" aria-label="Move and zoom" aria-pressed={tool === 'pan'} onclick={() => choose('pan')}><Icon name="hand" /></button>
    <button class="icon" title="Crop" aria-label="Crop" onclick={() => app.startCrop()}><Icon name="crop" /></button>
    <button class="icon" title="Rotate left" aria-label="Rotate left" onclick={() => turn(270)}><Icon name="rotateL" /></button>
    <button class="icon" title="Rotate right" aria-label="Rotate right" onclick={() => turn(90)}><Icon name="rotateR" /></button>
    <button class="icon" title="Flip left to right" aria-label="Flip left to right" onclick={() => flip('h')}><Icon name="flipH" /></button>
    <button class="icon" title="Flip top to bottom" aria-label="Flip top to bottom" onclick={() => flip('v')}><Icon name="flipV" /></button>
    <span class="gap"></span>
    {#each drawTools as t}<button class="icon" title={t.name} aria-label={t.name} aria-pressed={tool === t.id} onclick={() => choose(t.id)}><Icon name={t.icon} /></button>{/each}
    <span class="gap"></span>
    {#each brushTools as t}<button class="icon" title={t.name} aria-label={t.name} aria-pressed={tool === t.id} onclick={() => choose(t.id)}><Icon name={t.icon} /></button>{/each}
    <button class="icon" title="Pick a colour" aria-label="Pick a colour" aria-pressed={tool === 'pick'} onclick={() => choose('pick')}><Icon name="pick" /></button>
    {#if isBrush}<label class="inline">Brush <input type="range" min="0.01" max="0.15" step="0.005" bind:value={app.brush} /></label>{/if}
  {/if}
</div>
<div class="stage">
  {#if picture}
    <Viewer label="Original image" w={picture.width} h={picture.height} view={app.view} {draw} active={tool !== 'pan'}
      cursor={tool === 'pan' ? 'grab' : tool === 'crop' ? 'move' : isBrush ? 'none' : 'crosshair'}
      onpress={press} ondrag={drag} onrelease={release} ontap={tap} onhover={(p) => (hover = p)} />
  {/if}
  {#if hints[tool]}<p class="hint">{hints[tool]}</p>{/if}
</div>

<style>
  .tools { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--line); align-items: center }
  .tools > button:not(.icon) { margin-left: 4px }
  .gap { width: 1px; height: 20px; background: var(--line); margin: 0 5px }
  .inline { display: flex; align-items: center; gap: 6px; padding: 0 6px; color: var(--soft) }
  .inline input { width: 90px }
  .stage { position: relative; flex: 1; min-height: 0; background: var(--desk) }
  .hint { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 20px); background: var(--ink); color: var(--panel); padding: 5px 12px; border-radius: 7px; pointer-events: none; font-size: 13px }
</style>
