import type { Arc } from './types'

/**
 * Turn the region map into outlines. Each border between two regions is traced once and shared by both,
 * so smoothing can never open a gap or draw a line twice.
 */
export function traceArcs(map: Int32Array, W: number, H: number, smooth: number, tolerance: number, firmness = 0.5): { arcs: Arc[]; rings: number[][][] } {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : map[y * W + x])
  const S = W + 1
  // Cracks between pixels. horizontal[y*S+x]: (x,y)-(x+1,y). vertical[y*S+x]: (x,y)-(x,y+1).
  const hor = new Uint8Array(S * (H + 1)), ver = new Uint8Array(S * (H + 1))
  for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
    if (x < W && at(x, y - 1) !== at(x, y)) hor[y * S + x] = 1
    if (y < H && at(x - 1, y) !== at(x, y)) ver[y * S + x] = 1
  }
  // Directions: 0 right, 1 down, 2 left, 3 up
  const has = (x: number, y: number, d: number) =>
    d === 0 ? x < W && hor[y * S + x] : d === 1 ? y < H && ver[y * S + x] : d === 2 ? x > 0 && hor[y * S + x - 1] : y > 0 && ver[(y - 1) * S + x]
  const take = (x: number, y: number, d: number) => {
    if (d === 0) hor[y * S + x] = 2
    else if (d === 1) ver[y * S + x] = 2
    else if (d === 2) hor[y * S + x - 1] = 2
    else ver[(y - 1) * S + x] = 2
  }
  const used = (x: number, y: number, d: number) =>
    (d === 0 ? hor[y * S + x] : d === 1 ? ver[y * S + x] : d === 2 ? hor[y * S + x - 1] : ver[(y - 1) * S + x]) === 2
  const isNode = (x: number, y: number) => {
    if ((x === 0 || x === W) && (y === 0 || y === H)) return true
    let n = 0
    for (let d = 0; d < 4; d++) if (has(x, y, d)) n++
    return n > 2
  }
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]
  // Region to the left / right of a step (y grows downwards)
  const sides = (x: number, y: number, d: number): [number, number] =>
    d === 0 ? [at(x, y - 1), at(x, y)] : d === 1 ? [at(x, y), at(x - 1, y)] : d === 2 ? [at(x - 1, y), at(x - 1, y - 1)] : [at(x - 1, y - 1), at(x, y - 1)]

  const arcs: Arc[] = []
  const ends: [number, number][] = []
  const walk = (x0: number, y0: number, d0: number) => {
    const [l, r] = sides(x0, y0, d0)
    const xs = [x0], ys = [y0]
    let x = x0, y = y0, d = d0
    for (;;) {
      take(x, y, d)
      x += DX[d]; y += DY[d]
      xs.push(x); ys.push(y)
      if ((x === x0 && y === y0) || isNode(x, y)) break
      const back = (d + 2) % 4
      for (let k = 0; k < 4; k++) if (k !== back && has(x, y, k)) { d = k; break }
    }
    const loop = x === x0 && y === y0 && !isNode(x0, y0)
    arcs.push({ pts: refine(xs, ys, loop, l < 0 || r < 0 ? 0 : smooth, tolerance, firmness), l, r })
    ends.push(loop ? [-1, -1] : [y0 * S + x0, y * S + x])
  }
  for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) if (isNode(x, y))
    for (let d = 0; d < 4; d++) if (has(x, y, d) && !used(x, y, d)) walk(x, y, d)
  for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) if (hor[y * S + x] === 1) walk(x, y, 0)

  // Chain arcs into closed rings, always keeping the region on the left
  let count = 0
  for (let i = 0; i < map.length; i++) if (map[i] >= count) count = map[i] + 1
  const out: Map<number, number[]>[] = Array.from({ length: count }, () => new Map())
  const rings: number[][][] = Array.from({ length: count }, () => [])
  arcs.forEach((a, i) => {
    const [s, e] = ends[i]
    const add = (r: number, from: number, ref: number) => {
      if (r < 0) return
      if (from < 0) { rings[r].push([ref]); return }
      const l = out[r].get(from)
      if (l) l.push(ref)
      else out[r].set(from, [ref])
    }
    add(a.l, s, i)
    add(a.r, e, ~i)
  })
  out.forEach((m, r) => {
    for (const [start, list] of m) while (list.length) {
      const ring: number[] = []
      let node = start
      for (;;) {
        const next = m.get(node)?.pop()
        if (next === undefined) break
        ring.push(next)
        node = next >= 0 ? ends[next][1] : ends[~next][0]
        if (node === start) break
      }
      rings[r].push(ring)
    }
  })
  return { arcs, rings }
}

function refine(xs: number[], ys: number[], loop: boolean, smooth: number, tol: number, firmness: number): Float32Array {
  let X: number[], Y: number[]
  const n = xs.length
  if (!smooth) { X = xs; Y = ys }
  else {
    // Midpoints of the pixel steps already remove most of the staircase
    X = []; Y = []
    if (!loop) { X.push(xs[0]); Y.push(ys[0]) }
    for (let i = 1; i < n; i++) { X.push((xs[i] + xs[i - 1]) / 2); Y.push((ys[i] + ys[i - 1]) / 2) }
    if (!loop) { X.push(xs[n - 1]); Y.push(ys[n - 1]) }
    // Alternate a smoothing pass with a partial push back out (after Taubin). Less push removes longer wobbles;
    // closed shapes are then scaled back to their original area so they never shrink away.
    const m = X.length
    const size = () => { let a = 0; for (let i = 0, j = m - 1; i < m; j = i++) a += X[j] * Y[i] - X[i] * Y[j]; return Math.abs(a) }
    const before = loop ? size() : 0
    if (m > 4) for (let it = 0; it < smooth * 2; it++) {
      const k = it % 2 ? -firmness : 0.5
      const x2 = X.slice(), y2 = Y.slice()
      for (let i = loop ? 0 : 1; i < (loop ? m : m - 1); i++) {
        const p = (i + m - 1) % m, q = (i + 1) % m
        x2[i] = X[i] + k * ((X[p] + X[q]) / 2 - X[i])
        y2[i] = Y[i] + k * ((Y[p] + Y[q]) / 2 - Y[i])
      }
      X = x2; Y = y2
    }
    if (loop) {
      const k = Math.sqrt(before / Math.max(size(), before / 4, 1e-9)), cx = X.reduce((a, v) => a + v, 0) / m, cy = Y.reduce((a, v) => a + v, 0) / m
      if (k > 1) for (let i = 0; i < m; i++) { X[i] = cx + (X[i] - cx) * k; Y[i] = cy + (Y[i] - cy) * k }
      X.push(X[0]); Y.push(Y[0])
    }
  }
  // Ramer–Douglas–Peucker, iterative
  const m = X.length, keep = new Uint8Array(m)
  keep[0] = keep[m - 1] = 1
  const stack: [number, number][] = []
  if (X[0] === X[m - 1] && Y[0] === Y[m - 1] && m > 3) {
    // Closed: a chord of zero length says nothing, so split at the farthest point first
    let f = 0, fd = -1
    for (let i = 1; i < m - 1; i++) { const d = (X[i] - X[0]) ** 2 + (Y[i] - Y[0]) ** 2; if (d > fd) { fd = d; f = i } }
    keep[f] = 1
    stack.push([0, f], [f, m - 1])
  } else stack.push([0, m - 1])
  while (stack.length) {
    const [a, b] = stack.pop()!
    const dx = X[b] - X[a], dy = Y[b] - Y[a], L = Math.hypot(dx, dy) || 1
    let f = -1, fd = tol
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((X[i] - X[a]) * dy - (Y[i] - Y[a]) * dx) / L
      if (d > fd) { fd = d; f = i }
    }
    if (f > 0) { keep[f] = 1; stack.push([a, f], [f, b]) }
  }
  const pts: number[] = []
  for (let i = 0; i < m; i++) if (keep[i]) pts.push(X[i], Y[i])
  return Float32Array.from(pts)
}

/** The closed outline of one ring as x,y pairs. */
export function ringPoints(arcs: Arc[], ring: number[]): number[] {
  const out: number[] = []
  for (const ref of ring) {
    const p = arcs[ref < 0 ? ~ref : ref].pts, n = p.length / 2
    // Skip each arc's last point: the next arc starts there
    for (let i = 0; i < n - 1; i++) {
      const j = ref < 0 ? n - 1 - i : i
      out.push(p[j * 2], p[j * 2 + 1])
    }
  }
  return out
}
