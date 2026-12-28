<script lang="ts">
  import type { Pt } from '../engine/types'

  interface Props {
    label: string
    /** Artwork size, in any unit */
    w: number
    h: number
    /** How far the drawing extends beyond the artwork on each side (paper margins, legend), same unit */
    around?: { l: number; t: number; r: number; b: number }
    view: { zoom: number; x: number; y: number }
    /** Draw with the origin at the artwork's top-left corner, in artwork units; k = screen pixels per unit */
    draw: (ctx: CanvasRenderingContext2D, k: number) => void
    /** When set, dragging draws instead of panning */
    active?: boolean
    /** Whether a press here takes hold of something instead of panning */
    grabs?: (p: Pt, k: number, e: PointerEvent) => boolean
    cursor?: string
    onpress?: (p: Pt, e: PointerEvent) => void
    ondrag?: (p: Pt, e: PointerEvent) => void
    onrelease?: (p: Pt, e: PointerEvent) => void
    onhover?: (p: Pt | null, k: number) => void
    /** A press and release without moving */
    ontap?: (p: Pt, e: PointerEvent) => void
  }
  let { label, w, h, around = { l: 0, t: 0, r: 0, b: 0 }, view, draw, active = false, grabs, cursor = 'grab', onpress, ondrag, onrelease, onhover, ontap }: Props = $props()

  let canvas: HTMLCanvasElement
  let size = $state({ w: 0, h: 0, dpr: 1 })
  const PAD = 14

  // Fit so that everything is visible while the artwork's centre stays in the middle: both panes then line up.
  const fit = $derived(Math.max(1e-6, Math.min(
    (size.w - 2 * PAD) / (w + 2 * Math.max(around.l, around.r)),
    (size.h - 2 * PAD) / (h + around.t + around.b),
  )))
  const k = $derived(fit * view.zoom)
  const shiftY = $derived(((around.t - around.b) / 2) * fit * Math.max(0, 2 - view.zoom))
  const ox = $derived(size.w / 2 - view.x * w * k)
  const oy = $derived(size.h / 2 - view.y * h * k + shiftY)

  $effect(() => {
    const ro = new ResizeObserver(() => { size = { w: canvas.clientWidth, h: canvas.clientHeight, dpr: window.devicePixelRatio || 1 } })
    ro.observe(canvas)
    return () => ro.disconnect()
  })
  $effect(() => {
    if (!size.w || !size.h) return
    const { dpr } = size, paint = draw, scale = k, x = ox, y = oy
    const id = requestAnimationFrame(() => {
      canvas.width = Math.round(size.w * dpr); canvas.height = Math.round(size.h * dpr)
      const ctx = canvas.getContext('2d')!
      ctx.setTransform(scale * dpr, 0, 0, scale * dpr, x * dpr, y * dpr)
      paint(ctx, scale)
    })
    return () => cancelAnimationFrame(id)
  })

  const at = (e: { clientX: number; clientY: number }): Pt => {
    const b = canvas.getBoundingClientRect()
    return [(e.clientX - b.left - ox) / (w * k), (e.clientY - b.top - oy) / (h * k)]
  }
  function zoomAt(e: { clientX: number; clientY: number }, factor: number) {
    const p = at(e), z = Math.min(24, Math.max(1, view.zoom * factor)), f = view.zoom / z
    view.x = p[0] + (view.x - p[0]) * f
    view.y = p[1] + (view.y - p[1]) * f
    view.zoom = z
    clamp()
  }
  function clamp() {
    view.x = Math.min(1, Math.max(0, view.x)); view.y = Math.min(1, Math.max(0, view.y))
    if (view.zoom <= 1.001) { view.zoom = 1; view.x = view.y = 0.5 }
  }

  const fingers = new Map<number, PointerEvent>()
  let mode: 'none' | 'pan' | 'draw' | 'pinch' = 'none'
  let start = { x: 0, y: 0 }, moved = false
  let panning = $state(false)

  function down(e: PointerEvent) {
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, e)
    if (fingers.size === 2) { if (mode === 'draw') onrelease?.(at(e), e); mode = 'pinch'; return }
    start = { x: e.clientX, y: e.clientY }; moved = false
    mode = e.button === 0 && (active || grabs?.(at(e), k, e)) ? 'draw' : 'pan'
    panning = mode === 'pan'
    if (mode === 'draw') onpress?.(at(e), e)
  }
  function move(e: PointerEvent) {
    const prev = fingers.get(e.pointerId)
    if (!prev) { onhover?.(at(e), k); return }
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true
    if (mode === 'pinch' && fingers.size === 2) {
      const other = [...fingers.entries()].find(([id]) => id !== e.pointerId)![1]
      const was = Math.hypot(prev.clientX - other.clientX, prev.clientY - other.clientY), now = Math.hypot(e.clientX - other.clientX, e.clientY - other.clientY)
      if (was > 0) zoomAt({ clientX: (e.clientX + other.clientX) / 2, clientY: (e.clientY + other.clientY) / 2 }, now / was)
      moved = true
    } else if (mode === 'pan' && moved && view.zoom > 1) {
      view.x -= (e.clientX - prev.clientX) / (w * k); view.y -= (e.clientY - prev.clientY) / (h * k)
      clamp()
    } else if (mode === 'draw') ondrag?.(at(e), e)
    if (mode === 'draw') onhover?.(at(e), k)
    fingers.set(e.pointerId, e)
  }
  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return
    if (mode === 'draw') onrelease?.(at(e), e)
    if (!moved && mode !== 'pinch' && e.type === 'pointerup' && e.button === 0) ontap?.(at(e), e)
    if (!fingers.size) { mode = 'none'; panning = false }
  }
  function wheel(e: WheelEvent) {
    e.preventDefault()
    zoomAt(e, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0018)))
  }
  $effect(() => {
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => canvas.removeEventListener('wheel', wheel)
  })
</script>

<canvas bind:this={canvas} aria-label={label} style:cursor={panning && view.zoom > 1 ? 'grabbing' : cursor}
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onpointerleave={() => onhover?.(null, k)}></canvas>

<style>
  canvas { display: block; width: 100%; height: 100%; touch-action: none; user-select: none }
</style>
