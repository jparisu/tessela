<script lang="ts">
  import { cropOf, toArt } from '../engine/geometry'
  import { toHex } from '../engine/color'
  import type { Area, Pt } from '../engine/types'
  import AreaCard from './AreaCard.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import Viewer from './Viewer.svelte'
  import { newId, useApp, type SourceTool } from './state.svelte'
  import { PAPERS } from '../engine/paper'

  const app = useApp()

  let line = $state.raw<Pt[]>([])
  let hover = $state.raw<Pt | null>(null)
  let aspect = $state('free')
  let grab: { mode: string; at: Pt; rect: typeof app.cropRect } | null = null

  const tool = $derived(app.sourceTool)
  const picture = $derived(tool === 'crop' ? app.cropPreview : app.preview)
  const drawTools: { id: SourceTool; icon: IconName; name: string }[] = [
    { id: 'lasso', icon: 'lasso', name: 'Draw an area freehand' }, { id: 'polygon', icon: 'polygon', name: 'Draw an area point by point' },
    { id: 'rect', icon: 'rect', name: 'Rectangle area' }, { id: 'ellipse', icon: 'ellipse', name: 'Ellipse area' },
  ]
  const brushTools: { id: SourceTool; icon: IconName; name: string }[] = [
    { id: 'brush', icon: 'brush', name: 'Detail brush' }, { id: 'erase', icon: 'erase', name: 'Erase detail marks' },
  ]
  const main = $derived(app.project.params.level)
  const hints: Partial<Record<SourceTool, string>> = $derived({
    lasso: 'Draw around something, then choose what the area is for.', polygon: 'Click each corner. Click the first one, or press Enter, to finish.',
    rect: 'Drag to mark an area. Hold Shift for a square.', ellipse: 'Drag to mark an area. Hold Shift for a circle.',
    brush: app.brushLevel === main ? 'This is the level the picture already has. Move the Detail slider first.' : `Paint where you want ${app.brushLevel > main ? 'more, smaller' : 'fewer, bigger'} regions. The picture is at ${main}.`, erase: 'Paint over detail marks to remove them.',
    pick: 'Click a colour in the image to add it to your colours.', crop: 'Drag the frame or its corners. Your regions and colours stay as they are.',
  })
  const choose = (t: SourceTool) => { line = []; app.areaId = null; app.sourceTool = app.sourceTool === t ? 'pan' : t }
  const isBrush = $derived(tool === 'brush' || tool === 'erase')

  function turn(by: 90 | 270) {
    app.patch({ rotate: ((app.project.params.rotate + by) % 360) as 0 })
  }

  // ---- Cropping. The frame may be tilted: `near` turns a point into the frame's own directions, `back` out of them.
  type Frame = typeof app.cropRect
  const swing = (c: Frame, degrees: number, [x, y]: Pt): Pt => {
    const i = app.cropPreview!, t = (degrees * Math.PI) / 180, cx = c.x + c.w / 2, cy = c.y + c.h / 2, dx = (x - cx) * i.width, dy = (y - cy) * i.height
    return [cx + (dx * Math.cos(t) - dy * Math.sin(t)) / i.width, cy + (dx * Math.sin(t) + dy * Math.cos(t)) / i.height]
  }
  const near = (c: Frame, p: Pt) => (app.cropAngle ? swing(c, app.cropAngle, p) : p), back = (c: Frame, p: Pt) => (app.cropAngle ? swing(c, -app.cropAngle, p) : p)
  /** As large as fits: no corner of a tilted frame may leave the image */
  const fit = (r: Frame): Frame => { const i = app.cropPreview!, within = (v: number) => Math.min(0.98, Math.max(0.02, v)); return app.cropAngle ? cropOf({ crop: { ...r, x: within(r.x + r.w / 2) - r.w / 2, y: within(r.y + r.h / 2) - r.h / 2 }, angle: app.cropAngle, aspect: i.width / i.height }) : r }
  function tilt(v: number) { app.cropAngle = v; app.cropRect = fit(app.cropBase) }

  function finishRegion(pts: Pt[]) {
    line = []
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    if (pts.length < 3 || Math.max(...xs) - Math.min(...xs) < 0.005 || Math.max(...ys) - Math.min(...ys) < 0.005) return
    app.addArea(pts) // selected, ready to be adjusted
  }
  const box = (a: Pt, b: Pt): Pt[] => tool === 'ellipse'
    ? Array.from({ length: 48 }, (_, i): Pt => { const t = (i / 24) * Math.PI; return [(a[0] + b[0]) / 2 + (Math.abs(a[0] - b[0]) / 2) * Math.cos(t), (a[1] + b[1]) / 2 + (Math.abs(a[1] - b[1]) / 2) * Math.sin(t)] })
    : [a, [b[0], a[1]], b, [a[0], b[1]]]

  function cropMode(p: Pt): string {
    const r = app.cropRect, q = near(r, p), by = (a: number, b: number) => Math.abs(a - b) < 0.035
    const l = by(q[0], r.x), rr = by(q[0], r.x + r.w), t = by(q[1], r.y), b = by(q[1], r.y + r.h)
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
  function setCrop(x0: number, y0: number, x1: number, y1: number, anchor = '', from: Frame | null = null) {
    if (!app.cropAngle) { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1) }
    let w = Math.max(0.04, x1 - x0), h = Math.max(0.04, y1 - y0)
    const q = ratio()
    if (q) { if (w / h > q) w = h * q; else h = w / q }
    if (anchor.includes('l')) x0 = x1 - w
    if (anchor.includes('t')) y0 = y1 - h
    if (app.cropAngle) { const c = back(from ?? app.cropRect, [x0 + w / 2, y0 + h / 2]); app.cropRect = fit({ x: c[0] - w / 2, y: c[1] - h / 2, w, h }) }
    else app.cropRect = { x: Math.max(0, x0), y: Math.max(0, y0), w, h }
    app.cropBase = { ...app.cropRect }
  }

  // ---- Moving and resizing drawn shapes
  type Box = { x0: number; y0: number; x1: number; y1: number }
  const HANDLES = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l']
  let hold = $state.raw<{ id: string; at: Pt; mode: string; points: Pt[]; box: Box; key: string; moved: boolean } | null>(null)
  let over = $state('')
  const shape = (d: Area): Pt[] => d.points.map((q) => toArt(app.project.params, q))
  const boxOf = (pts: Pt[]): Box => ({ x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) })
  const corner = (b: Box, h: string): Pt => [h.includes('l') ? b.x0 : h.includes('r') ? b.x1 : (b.x0 + b.x1) / 2, h.includes('t') ? b.y0 : h.includes('b') ? b.y1 : (b.y0 + b.y1) / 2]
  /** Handles on the sides would crowd a shape that is small on screen */
  const handles = (b: Box, W: number, H: number, k: number) => HANDLES.filter((h) => h.length === 2 || (/[tb]/.test(h) ? (b.x1 - b.x0) * W : (b.y1 - b.y0) * H) * k > 56)
  function inside(pts: Pt[], [x, y]: Pt): boolean {
    let turns = 0
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[j]
      if (y1 <= y !== y2 <= y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) turns += y1 < y2 ? 1 : -1
    }
    return turns !== 0
  }
  /** What is under the pointer: a handle or the inside of the selected shape, or else the smallest shape there */
  function hit(p: Pt, k: number, reach: number): { d: Area; mode: string } | null {
    if (!picture) return null
    const shapes = app.project.areas.filter((d) => d.points.length)
    const W = picture.width, H = picture.height, sel = shapes.find((d) => d.id === app.areaId)
    if (sel) {
      const b = boxOf(shape(sel))
      let mode = '', near = reach
      // What is frozen belongs to its place, so it cannot be moved
      if (!sel.frozen) for (const h of handles(b, W, H, k)) { const c = corner(b, h), d = Math.hypot((c[0] - p[0]) * W, (c[1] - p[1]) * H) * k; if (d < near) { near = d; mode = h } }
      if (mode) return { d: sel, mode }
      if (inside(shape(sel), p)) return { d: sel, mode: sel.frozen ? 'still' : 'move' }
    }
    const size = (d: Area) => { const b = boxOf(shape(d)); return (b.x1 - b.x0) * (b.y1 - b.y0) }
    const d = shapes.filter((d) => inside(shape(d), p)).sort((a, b) => size(a) - size(b))[0]
    return d ? { d, mode: d.frozen ? 'still' : 'move' } : null
  }
  function grabs(p: Pt, k: number, e: PointerEvent): boolean {
    if (tool !== 'pan') return false
    const h = hit(p, k, e.pointerType === 'mouse' ? 10 : 22)
    // Zoomed in, a drag across a shape that is not selected still moves the view
    if (!h || h.mode === 'still' || (h.d.id !== app.areaId && app.view.zoom > 1)) return false
    const points = shape(h.d)
    hold = { id: h.d.id, at: p, mode: h.mode, points, box: boxOf(points), key: 'drag:' + newId(), moved: false }
    return true
  }
  function reshape(p: Pt, keep: boolean, done: boolean) {
    const { id, at, mode, points, box: b, key } = hold!, dx = p[0] - at[0], dy = p[1] - at[1]
    const within = (v: number, a: number, z: number) => Math.min(1 - (a + z) / 2, Math.max(-(a + z) / 2, v)) // the centre stays on the image
    let next: Pt[]
    if (mode === 'move') { const mx = within(dx, b.x0, b.x1), my = within(dy, b.y0, b.y1); next = points.map(([x, y]) => [x + mx, y + my]) }
    else {
      const MIN = 0.01, w = b.x1 - b.x0, h = b.y1 - b.y0
      let sx = mode.includes('l') ? (w - dx) / w : mode.includes('r') ? (w + dx) / w : 1, sy = mode.includes('t') ? (h - dy) / h : mode.includes('b') ? (h + dy) / h : 1
      if (keep && mode.length === 2) sx = sy = Math.max(sx, sy)
      sx = Math.max(MIN / w, sx); sy = Math.max(MIN / h, sy)
      const ox = mode.includes('l') ? b.x1 : b.x0, oy = mode.includes('t') ? b.y1 : b.y0
      next = points.map(([x, y]) => [ox + (x - ox) * sx, oy + (y - oy) * sy])
    }
    app.reshapeArea(id, next, key, !done)
  }
  const CURSORS: Record<string, string> = { move: 'move', t: 'ns-resize', b: 'ns-resize', l: 'ew-resize', r: 'ew-resize', tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize' }
  function hovering(p: Pt | null, k: number) {
    hover = p
    if (!hold) over = tool === 'pan' && p ? (hit(p, k, 10)?.mode ?? '') : ''
  }

  // The card takes room below the picture, so it must not come or go while something is being dragged
  let cardId = $state<string | null>(null)
  $effect(() => { if (!hold) cardId = tool === 'pan' ? app.areaId : null })
  const card = $derived(app.project.areas.find((a) => a.id === cardId))

  const clip = (p: Pt): Pt => [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))]
  function press(p: Pt) {
    if (hold) { if (app.areaId !== hold.id) app.selectArea(hold.id); return }
    if (tool === 'crop') grab = { mode: cropMode(p), at: p, rect: { ...app.cropRect } }
    else if (tool === 'polygon' || tool === 'pick') return
    else line = [clip(p)]
  }
  function drag(p: Pt, e: PointerEvent) {
    if (hold) {
      // A click that wobbles by a pixel or two is not a drag
      if (!hold.moved && Math.hypot((p[0] - hold.at[0]) * picture!.width, (p[1] - hold.at[1]) * picture!.height) < 0.004 * picture!.width / app.view.zoom) return
      hold = { ...hold, moved: true }
      return reshape(p, e.shiftKey, false)
    }
    if (tool === 'crop' && grab) {
      const { rect: r, mode } = grab, q = near(r, p), at = near(r, grab.at), dx = q[0] - at[0], dy = q[1] - at[1]
      if (mode === 'move') { const mx = p[0] - grab.at[0], my = p[1] - grab.at[1]; app.cropRect = app.cropAngle ? fit({ ...r, x: r.x + mx, y: r.y + my }) : { ...r, x: Math.min(1 - r.w, Math.max(0, r.x + mx)), y: Math.min(1 - r.h, Math.max(0, r.y + my)) }; app.cropBase = { ...app.cropRect } }
      else setCrop(r.x + (mode.includes('l') ? dx : 0), r.y + (mode.includes('t') ? dy : 0), r.x + r.w + (mode.includes('r') ? dx : 0), r.y + r.h + (mode.includes('b') ? dy : 0), mode, r)
    } else if (line.length) {
      const q = clip(p)
      if (tool === 'rect' || tool === 'ellipse') {
        const [a, W, H] = [line[0], picture!.width, picture!.height]
        if (e.shiftKey) { const s = Math.min(Math.abs(q[0] - a[0]) * W, Math.abs(q[1] - a[1]) * H); q[0] = a[0] + (Math.sign(q[0] - a[0]) * s) / W; q[1] = a[1] + (Math.sign(q[1] - a[1]) * s) / H }
        line = [a, q]
      }
      else if (Math.hypot(q[0] - line.at(-1)![0], q[1] - line.at(-1)![1]) > 0.003) line = [...line, q]
    }
  }
  function release(p: Pt, e: PointerEvent) {
    if (hold) { if (hold.moved) reshape(p, e.shiftKey, true); hold = null; return }
    grab = null
    if (!line.length || tool === 'polygon') return
    if (tool === 'lasso') finishRegion(line)
    else if (tool === 'rect' || tool === 'ellipse') { if (line.length > 1) finishRegion(box(line[0], line[1])); else line = [] }
    else if (isBrush) {
      const crop = cropOf(app.project.params)
      const stroke = { level: tool === 'erase' ? null : app.brushLevel, points: line.map((p) => app.toOriginal(p)), radius: app.brush * Math.max(crop.w, crop.h) }
      line = []
      app.addStroke(stroke)
    }
  }
  function tap(p: Pt) {
    if (tool === 'pan') { const h = hit(p, 1, 0); if (h) { if (h.d.id !== app.areaId) { app.selectArea(h.d.id); return } if (!h.d.frozen) return } }
    if (p[0] < 0 || p[1] < 0 || p[0] > 1 || p[1] > 1 || !picture) return
    if (tool === 'polygon') {
      if (line.length > 2 && Math.hypot((p[0] - line[0][0]) * picture.width, (p[1] - line[0][1]) * picture.height) * app.view.zoom < picture.width * 0.025) finishRegion(line)
      else line = [...line, p]
    } else if (tool === 'pick') {
      const x = Math.max(1, Math.floor(p[0] * picture.width)) - 1, y = Math.max(1, Math.floor(p[1] * picture.height)) - 1
      const d = picture.getContext('2d')!.getImageData(x, y, 3, 3).data, s = [0, 0, 0]
      for (let i = 0; i < 36; i++) if (i % 4 < 3) s[i % 4] += d[i] / 9
      const hex = toHex(s.map(Math.round) as [number, number, number]), q = app.project.params
      app.showSection('colours') // where the picked colour appears
      if (!q.lockedColors.includes(hex)) app.patch({ lockedColors: [...q.lockedColors, hex], colorMode: q.colorMode === 'auto' ? 'mixed' : q.colorMode })
      app.say(`Added ${hex} to your colours.`)
    } else if (tool === 'pan') app.select(p)
  }
  function key(e: KeyboardEvent) {
    const d = app.area, step = e.shiftKey ? 10 : 1
    const busy = (e.target as HTMLElement).closest?.('input, select, textarea, dialog, [role=separator]')
    if (d && !busy && picture && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return app.removeArea(d.id) }
      const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Pt>)[e.key]
      if (by && d.points.length && !d.frozen) { e.preventDefault(); return app.reshapeArea(d.id, shape(d).map(([x, y]) => [x + (by[0] * step) / picture.width, y + (by[1] * step) / picture.height]), 'nudge' + d.id, false) }
    }
    if (e.key === 'Escape') { if (app.areaId) app.areaId = null; else if (tool === 'crop') app.endCrop(false); else if (line.length) line = []; else app.sourceTool = 'pan' }
    if (e.key === 'Enter' && tool === 'polygon' && line.length > 2) finishRegion(line)
  }

  /** Orange for more detail than the picture has, blue for less; stronger the further away */
  function tint(l: number, main: number, strength = 1) {
    const d = l - main, a = Math.min(1, (0.24 + Math.abs(d) / 260) * strength)
    return d === 0 ? `rgba(110,120,120,${a})` : d > 0 ? `rgba(214,84,44,${a})` : `rgba(24,104,190,${a})`
  }
  /** Frozen places, hatched */
  const icy = $derived.by(() => {
    const r = app.result
    if (!r?.frozen) return null
    const c = document.createElement('canvas'), W = (c.width = r.width), H = (c.height = r.height), every = Math.max(6, Math.round(Math.max(W, H) / 90)), thick = every / 4
    const ctx = c.getContext('2d')!, d = ctx.createImageData(W, H)
    for (let i = 0; i < r.frozen.length; i++) if (r.frozen[i]) { const x = i % W, y = (i / W) | 0, f = r.frozen[i], on = (f & 1 && (x + y) % every < thick) || (f & 2 && (x - y + H * every) % every < thick); d.data.set(on ? [235, 247, 255, 200] : [110, 180, 230, 80], i * 4) }
    ctx.putImageData(d, 0, 0)
    return c
  })

  const draw = $derived.by(() => {
    const img = picture, l = line, p = app.project, h = hover, cropping = tool === 'crop', rect = { ...app.cropRect }, _tilt = app.cropAngle, brushSize = app.brush
    const res = app.result, sel = app.selectedRegion, chosen = tool === 'pan' ? app.areaId : null, ice = icy, level = main
    return (ctx: CanvasRenderingContext2D, k: number) => {
      if (!img) return
      const W = img.width, H = img.height, px = 1 / k
      ctx.imageSmoothingEnabled = k < 3
      ctx.drawImage(img, 0, 0)
      const trace = (pts: Pt[]) => { ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(u * W, v * H) : ctx.moveTo(u * W, v * H))) }
      const twoTone = (color: string) => { ctx.lineJoin = 'round'; ctx.lineWidth = 4 * px; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); ctx.lineWidth = 2 * px; ctx.strokeStyle = color; ctx.stroke() }
      if (cropping) {
        ctx.fillStyle = 'rgba(10,16,15,.6)'
        const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]): Pt => back(rect, [rect.x + x * rect.w, rect.y + y * rect.h]))
        const border = () => { corners.forEach(([u, v], i) => (i ? ctx.lineTo(u * W, v * H) : ctx.moveTo(u * W, v * H))); ctx.closePath() }
        ctx.beginPath(); ctx.rect(0, 0, W, H); border(); ctx.fill('evenodd')
        ctx.beginPath(); border(); twoTone('#c8471f')
        for (const [x, y] of corners) {
          ctx.beginPath(); ctx.arc(x * W, y * H, 7 * px, 0, 7)
          ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2 * px; ctx.stroke()
        }
        return
      }
      const wide = Math.max(W, H), seen = cropOf(p.params)
      if (ice) ctx.drawImage(ice, 0, 0, W, H)
      const mark = (pts: Pt[], r: number, to: number | null) => {
        ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 2 * r
        ctx.strokeStyle = to === null ? 'rgba(255,255,255,.5)' : tint(to, level)
        trace(pts.length > 1 ? pts : [pts[0], pts[0]]); ctx.stroke()
      }
      if (isBrush) for (const s of p.strokes) if (s.level !== null) mark(s.points.map((q) => toArt(p.params, q)), (s.radius / Math.max(seen.w, seen.h)) * wide, s.level)
      const outlines = (list: Area[]) => { for (const d of list) { d.points.forEach((q, i) => { const [u, v] = toArt(p.params, q); if (i) ctx.lineTo(u * W, v * H); else ctx.moveTo(u * W, v * H) }); ctx.closePath() } }
      const own = p.areas.find((d) => d.id === chosen)
      // The side that is meant, when it is not the inside
      if (own && own.covers !== 'inside') {
        ctx.fillStyle = own.frozen ? 'rgba(120,190,240,.35)' : own.use === 'detail' && own.level !== null ? tint(own.level, level) : 'rgba(13,92,95,.42)'
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip()
        // One hole at a time: overlapping shapes must not cancel each other out
        for (const d of own.covers === 'rest' ? p.areas.filter((x) => x.covers !== 'rest' && x.points.length) : [own]) { ctx.beginPath(); ctx.rect(-W, -H, 3 * W, 3 * H); outlines([d]); ctx.clip('evenodd') }
        ctx.fillRect(0, 0, W, H); ctx.restore()
      }
      for (const d of p.areas) if (d.points.length) {
        ctx.beginPath(); outlines([d])
        const detail = d.use === 'detail' && d.level !== null && !d.frozen
        if (detail && d.covers === 'inside') { ctx.fillStyle = tint(d.level!, level, 0.5); ctx.fill() }
        ctx.setLineDash(d.use === 'single' || (d.use === 'detail' && d.outline) ? [] : [8 * px, 5 * px]); twoTone(d.frozen ? '#2a7fb8' : detail ? tint(d.level!, level, 2.4) : '#0d5c5f'); ctx.setLineDash([])
        const b = boxOf(shape(d)), mark = d.covers !== 'inside' ? '' : d.frozen ? (d.frozen.keeps && d.frozen.keeps !== 'both' ? d.frozen.keeps + ' frozen' : 'frozen') : detail && d.id !== chosen ? String(d.level) : ''
        if (mark) {
          const x = Math.min(.97, Math.max(.03, (b.x0 + b.x1) / 2)) * W, y = Math.min(.97, Math.max(.03, b.y0)) * H
          ctx.font = `600 ${12 * px}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          const w = ctx.measureText(mark).width + 12 * px
          ctx.beginPath(); ctx.roundRect(x - w / 2, y - 9 * px, w, 18 * px, 9 * px); ctx.fillStyle = d.frozen ? '#1d628f' : tint(d.level!, level, 2.4); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(mark, x, y + 0.5 * px)
        }
      }
      if (own?.points.length && !own.frozen) {
        const b = boxOf(shape(own))
        ctx.beginPath(); ctx.rect(b.x0 * W, b.y0 * H, (b.x1 - b.x0) * W, (b.y1 - b.y0) * H); ctx.lineWidth = px; ctx.setLineDash([4 * px, 3 * px]); ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.lineDashOffset = 3.5 * px; ctx.strokeStyle = '#0d5c5f'; ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0
        for (const h of handles(b, W, H, k)) { const c = corner(b, h); ctx.beginPath(); ctx.arc(c[0] * W, c[1] * H, 5.5 * px, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2 * px; ctx.strokeStyle = '#0d5c5f'; ctx.stroke() }
      }
      // The region selected in the result, outlined here too
      if (res && sel >= 0) {
        ctx.save(); ctx.scale(W / res.width, H / res.height); ctx.beginPath()
        for (const a of res.arcs) if (a.l === sel || a.r === sel) for (let i = 0; i < a.pts.length; i += 2) i ? ctx.lineTo(a.pts[i], a.pts[i + 1]) : ctx.moveTo(a.pts[0], a.pts[1])
        ctx.restore(); twoTone('#111111')
      }
      if (l.length) {
        if (isBrush) mark(l, brushSize * wide, tool === 'erase' ? null : app.brushLevel)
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
    <label class="inline">Straighten <input type="range" min="-45" max="45" step="0.5" value={app.cropAngle} oninput={(e) => tilt(+e.currentTarget.value)} /><output>{app.cropAngle}°</output></label>
    <button onclick={() => { app.cropBase = { x: 0, y: 0, w: 1, h: 1 }; app.cropRect = fit(app.cropBase) }}>Whole image</button>
    <button onclick={() => app.endCrop(false)}>Cancel</button>
    <button class="primary" onclick={() => app.endCrop(true)}>Crop</button>
  {:else}
    <button class="icon" title="Select, move and zoom" aria-label="Select, move and zoom" aria-pressed={tool === 'pan'} onclick={() => choose('pan')}><Icon name="hand" /></button>
    <button class="icon" title="Crop" aria-label="Crop" onclick={() => app.startCrop()}><Icon name="crop" /></button>
    <button class="icon" title="Rotate left" aria-label="Rotate left" onclick={() => turn(270)}><Icon name="rotateL" /></button>
    <button class="icon" title="Rotate right" aria-label="Rotate right" onclick={() => turn(90)}><Icon name="rotateR" /></button>
    <button class="icon" title="Flip left to right" aria-label="Flip left to right" onclick={() => app.flip('h')}><Icon name="flipH" /></button>
    <button class="icon" title="Flip top to bottom" aria-label="Flip top to bottom" onclick={() => app.flip('v')}><Icon name="flipV" /></button>
    <span class="gap"></span>
    {#each drawTools as t}<button class="icon" title={t.name} aria-label={t.name} aria-pressed={tool === t.id} onclick={() => choose(t.id)}><Icon name={t.icon} /></button>{/each}
    <button class="icon" title="The rest: everything outside your areas" aria-label="The rest: everything outside your areas" aria-pressed={app.area?.covers === 'rest'} onclick={() => app.selectRest()}><Icon name="rest" /></button>
    <span class="gap"></span>
    {#each brushTools as t}<button class="icon" title={t.name} aria-label={t.name} aria-pressed={tool === t.id} onclick={() => choose(t.id)}><Icon name={t.icon} /></button>{/each}
    <button class="icon" title="Pick a colour" aria-label="Pick a colour" aria-pressed={tool === 'pick'} onclick={() => choose('pick')}><Icon name="pick" /></button>
    {#if isBrush}<label class="inline">Size <input type="range" min="0.01" max="0.15" step="0.005" bind:value={app.brush} /></label>{/if}
    {#if tool === 'brush'}<label class="inline">Detail <input type="range" min="0" max="100" step="5" bind:value={app.brushLevel} /><output>{app.brushLevel}</output></label>{/if}
  {/if}
</div>
<div class="stage">
  {#if picture}
    <Viewer label="Original image" w={picture.width} h={picture.height} view={app.view} {draw} active={tool !== 'pan'} {grabs}
      cursor={tool === 'pan' ? (CURSORS[hold?.mode ?? over] ?? 'grab') : tool === 'crop' ? 'move' : isBrush ? 'none' : 'crosshair'}
      onpress={press} ondrag={drag} onrelease={release} ontap={tap} onhover={hovering} />
  {/if}
  {#if hints[tool]}<p class="hint">{hints[tool]}</p>{/if}
</div>
{#if card}<AreaCard area={card} />{/if}

<style>
  .tools { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--line); align-items: center }
  .tools > button:not(.icon) { margin-left: 4px }
  .gap { width: 1px; height: 20px; background: var(--line); margin: 0 5px }
  .inline { display: flex; align-items: center; gap: 6px; padding: 0 6px; color: var(--soft) }
  .inline input { width: 80px }
  .inline output { min-width: 24px; font-variant-numeric: tabular-nums; color: var(--ink) }
  .stage { position: relative; flex: 1; min-height: 0; background: var(--desk) }
  .hint { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 20px); background: var(--ink); color: var(--panel); padding: 5px 12px; border-radius: 7px; pointer-events: none; font-size: 13px }
</style>
