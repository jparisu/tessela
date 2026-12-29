import { deltaE, type Lab } from './color'


/** 4-connected components of pixels that share a label (and, optionally, a group). */
export function components(label: Int32Array, W: number, H: number, group?: Int32Array): { map: Int32Array; count: number } {
  const N = W * H, map = new Int32Array(N).fill(-1), stack = new Int32Array(N)
  const last = W - 1, below = N - W
  let count = 0
  for (let s = 0; s < N; s++) {
    if (map[s] >= 0) continue
    const l = label[s], g = group ? group[s] : 0
    let top = 0
    stack[top++] = s
    map[s] = count
    while (top) {
      const i = stack[--top], x = i % W
      let j = i - 1
      if (x && map[j] < 0 && label[j] === l && (!group || group[j] === g)) { map[j] = count; stack[top++] = j }
      j = i + 1
      if (x < last && map[j] < 0 && label[j] === l && (!group || group[j] === g)) { map[j] = count; stack[top++] = j }
      j = i - W
      if (j >= 0 && map[j] < 0 && label[j] === l && (!group || group[j] === g)) { map[j] = count; stack[top++] = j }
      j = i + W
      if (i < below && map[j] < 0 && label[j] === l && (!group || group[j] === g)) { map[j] = count; stack[top++] = j }
    }
    count++
  }
  return { map, count }
}

/** Watershed by flooding: every local minimum of the gradient grows until basins meet on the ridges, i.e. on real edges. */
export function watershed(g: Float32Array, W: number, H: number): { map: Int32Array; count: number } {
  const N = W * H, LEVELS = 1024
  const level = new Int32Array(N)
  for (let i = 0; i < N; i++) level[i] = Math.min(LEVELS - 1, (g[i] * 16) | 0)
  const map = new Int32Array(N).fill(-1)
  // Regional minima: flat areas with no lower neighbour
  const flat = components(level, W, H)
  const lower = new Uint8Array(flat.count)
  for (let i = 0; i < N; i++) {
    const x = i % W, l = level[i]
    if ((x && level[i - 1] < l) || (x < W - 1 && level[i + 1] < l) || (i >= W && level[i - W] < l) || (i < N - W && level[i + W] < l)) lower[flat.map[i]] = 1
  }
  const id = new Int32Array(flat.count).fill(-1)
  let count = 0
  // Bucket queue: one linked list per gradient level
  const head = new Int32Array(LEVELS).fill(-1), tail = new Int32Array(LEVELS).fill(-1), next = new Int32Array(N).fill(-1)
  const push = (i: number, l: number) => {
    if (tail[l] < 0) head[l] = i
    else next[tail[l]] = i
    tail[l] = i
  }
  for (let i = 0; i < N; i++) {
    const f = flat.map[i]
    if (lower[f]) continue
    if (id[f] < 0) id[f] = count++
    map[i] = id[f]
    push(i, level[i])
  }
  for (let l = 0; l < LEVELS; l++) {
    while (head[l] >= 0) {
      const i = head[l]
      head[l] = next[i]
      if (head[l] < 0) tail[l] = -1
      const x = i % W
      const visit = (j: number) => {
        if (map[j] < 0) { map[j] = map[i]; push(j, Math.max(l, level[j])) }
      }
      if (x) visit(i - 1)
      if (x < W - 1) visit(i + 1)
      if (i >= W) visit(i - W)
      if (i < N - W) visit(i + W)
    }
  }
  return { map, count }
}

class Heap {
  key: number[] = []
  val: number[] = []
  get size() { return this.key.length }
  push(k: number, v: number) {
    const { key, val } = this
    let i = key.length
    key.push(k); val.push(v)
    while (i) {
      const p = (i - 1) >> 1
      if (key[p] <= k) break
      key[i] = key[p]; val[i] = val[p]; i = p
    }
    key[i] = k; val[i] = v
  }
  pop(): [number, number] {
    const { key, val } = this
    const out: [number, number] = [key[0], val[0]]
    const k = key.pop()!, v = val.pop()!, n = key.length
    if (n) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= n) break
        if (c + 1 < n && key[c + 1] < key[c]) c++
        if (key[c] >= k) break
        key[i] = key[c]; val[i] = val[c]; i = c
      }
      key[i] = k; val[i] = v
    }
    return out
  }
}

/** Regions and the borders between them. */
export class Graph {
  n: number
  area: Float64Array
  sum: Float64Array
  parent: Int32Array
  adj: Map<number, number>[]
  a: number[] = []
  b: number[] = []
  len: number[] = []
  grad: number[] = []

  constructor(map: Int32Array, n: number, W: number, H: number, lab: Float32Array, group: Int32Array, g?: Float32Array) {
    this.n = n
    this.area = new Float64Array(n)
    this.sum = new Float64Array(n * 3)
    this.parent = Int32Array.from({ length: n }, (_, i) => i)
    this.adj = Array.from({ length: n }, () => new Map())
    for (let i = 0; i < map.length; i++) {
      const r = map[i]
      this.area[r]++
      this.sum[r * 3] += lab[i * 3]; this.sum[r * 3 + 1] += lab[i * 3 + 1]; this.sum[r * 3 + 2] += lab[i * 3 + 2]
    }
    const link = (i: number, j: number) => {
      const p = map[i], q = map[j]
      // Regions in different groups are never neighbours: that is what makes a drawn outline uncrossable.
      if (p === q || group[i] !== group[j]) return
      let e = this.adj[p].get(q)
      if (e === undefined) {
        e = this.a.length
        this.a.push(p); this.b.push(q); this.len.push(0); this.grad.push(0)
        this.adj[p].set(q, e); this.adj[q].set(p, e)
      }
      this.len[e]++
      if (g) this.grad[e] += Math.max(g[i], g[j])
    }
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      if (x < W - 1) link(i, i + 1)
      if (y < H - 1) link(i, i + W)
    }
  }
  dist(p: number, q: number) {
    const s = this.sum, A = this.area[p], B = this.area[q]
    return Math.hypot(s[p * 3] / A - s[q * 3] / B, s[p * 3 + 1] / A - s[q * 3 + 1] / B, s[p * 3 + 2] / A - s[q * 3 + 2] / B)
  }
  /** Merge region p into q */
  merge(p: number, q: number) {
    this.area[q] += this.area[p]
    for (let c = 0; c < 3; c++) this.sum[q * 3 + c] += this.sum[p * 3 + c]
    this.parent[p] = q
    this.adj[q].delete(p)
    for (const [k, e] of this.adj[p]) {
      if (k === q) { this.a[e] = -1; continue }
      this.adj[k].delete(p)
      const o = this.adj[q].get(k)
      if (o !== undefined) { this.len[o] += this.len[e]; this.grad[o] += this.grad[e]; this.a[e] = -1 }
      else {
        this.a[e] = q; this.b[e] = k
        this.adj[q].set(k, e); this.adj[k].set(q, e)
      }
    }
    this.adj[p].clear()
  }
}

export function resolve(parent: Int32Array): Int32Array {
  const out = parent
  for (let i = 0; i < out.length; i++) {
    let r = i
    while (out[r] !== r) r = out[r]
    for (let j = i; out[j] !== r;) { const t = out[j]; out[j] = r; j = t }
  }
  return out
}

/** Renumber labels to 0..n-1 through a lookup, in order of first appearance. */
export function relabel(map: Int32Array, lookup: Int32Array): { map: Int32Array; count: number; from: number[] } {
  const id = new Int32Array(lookup.length).fill(-1), out = new Int32Array(map.length), from: number[] = []
  for (let i = 0; i < map.length; i++) {
    const r = lookup[map[i]]
    if (id[r] < 0) { id[r] = from.length; from.push(r) }
    out[i] = id[r]
  }
  return { map: out, count: from.length, from }
}

export interface MergeTree { n: number; p: Int32Array; q: Int32Array; cost: Float32Array }

/**
 * Merge the most similar neighbours first, all the way down, and remember the order.
 * The detail slider then only chooses where to stop, so moving it does not repeat this work.
 * `weight` (summed over each piece's pixels) makes merging dearer or cheaper in some places.
 */
export function buildMergeTree(gr: Graph, smallShapes: number, weight: Float32Array | null): MergeTree {
  // Low exponent: a small area with strong contrast (an eye, a button) survives longer.
  const alpha = 0.5 - 0.35 * (smallShapes / 100)
  const cost = (e: number) => {
    const p = gr.a[e], q = gr.b[e]
    const edge = 0.35 + gr.grad[e] / gr.len[e] / 8
    let c = gr.dist(p, q) * Math.min(gr.area[p], gr.area[q]) ** alpha * edge
    if (weight) c *= Math.max(weight[p] / gr.area[p], weight[q] / gr.area[q])
    return c
  }
  const heap = new Heap()
  for (let e = 0; e < gr.a.length; e++) heap.push(cost(e), e)
  const P: number[] = [], Q: number[] = [], C: number[] = []
  while (heap.size) {
    const [k, e] = heap.pop()
    if (gr.a[e] < 0) continue
    const c = cost(e)
    // The neighbours have grown since this was queued: put it back at its present cost.
    if (c > k * 1.001 + 1e-9) { heap.push(c, e); continue }
    let p = gr.a[e], q = gr.b[e]
    if (gr.adj[p].size > gr.adj[q].size) [p, q] = [q, p]
    if (weight) weight[q] += weight[p]
    gr.merge(p, q)
    P.push(p); Q.push(q); C.push(k)
  }
  return { n: gr.n, p: Int32Array.from(P), q: Int32Array.from(Q), cost: Float32Array.from(C) }
}

/** What the last merge cost on the way down to `target` regions. Differences below `noise` are merged regardless. */
export function priceOf(t: MergeTree, target: number, noise: number): number {
  let most = noise
  for (let i = 0; i < t.n - target && i < t.cost.length; i++) if (t.cost[i] > most) most = t.cost[i]
  return most
}

/**
 * Do every merge up to this price. A price and not a number of regions decides, so that a place with more or less
 * detail does not take regions from, or give them to, the rest of the picture.
 */
export function cutTree(t: MergeTree, price: number): Int32Array {
  const parent = Int32Array.from({ length: t.n }, (_, i) => i)
  for (let i = 0; i < t.p.length; i++) {
    if (t.cost[i] > price) break
    parent[t.p[i]] = t.q[i]
  }
  return resolve(parent)
}

/** Distance from each pixel centre to the edge of its own region (the picture's border counts as an edge). */
export function edgeDistance(map: Int32Array, W: number, H: number): Float32Array {
  const N = W * H, up = new Int32Array(N)
  // Vertical distance to the nearest edge pixel, by one sweep down and one up
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const r = map[i]
    const edge = !x || !y || x === W - 1 || y === H - 1 || map[i - 1] !== r || map[i + 1] !== r || map[i - W] !== r || map[i + W] !== r
    up[i] = edge ? 0 : up[i - W] + 1
  }
  for (let i = N - W - 1; i >= 0; i--) if (up[i + W] + 1 < up[i]) up[i] = up[i + W] + 1
  // Then the exact Euclidean distance along each row (Felzenszwalb & Huttenlocher)
  const out = new Float32Array(N), v = new Int32Array(W), z = new Float64Array(W + 1)
  for (let y = 0; y < H; y++) {
    const o = y * W
    let k = 0
    v[0] = 0; z[0] = -1e9; z[1] = 1e9
    for (let q = 1; q < W; q++) {
      const fq = up[o + q] * up[o + q] + q * q
      let r = v[k], s = (fq - up[o + r] * up[o + r] - r * r) / (2 * (q - r))
      while (k > 0 && s <= z[k]) { r = v[--k]; s = (fq - up[o + r] * up[o + r] - r * r) / (2 * (q - r)) }
      if (s > z[k]) k++
      v[k] = q
      if (k === 0) z[0] = -1e9
      else z[k] = s
      z[k + 1] = 1e9
    }
    k = 0
    for (let q = 0; q < W; q++) {
      while (z[k + 1] < q) k++
      const d = q - v[k], f = up[o + v[k]]
      out[o + q] = Math.sqrt(d * d + f * f) + 0.5
    }
  }
  return out
}

export interface Colored { map: Int32Array; count: number; color: Int32Array }

/** Join touching regions that have the same colour (within a group). */
export function fuse(map: Int32Array, color: Int32Array, W: number, H: number, group: Int32Array): Colored {
  const byColor = new Int32Array(map.length)
  for (let i = 0; i < map.length; i++) byColor[i] = color[map[i]]
  const c = components(byColor, W, H, group)
  const col = new Int32Array(c.count)
  for (let i = 0; i < map.length; i++) col[c.map[i]] = byColor[i]
  return { ...c, color: col }
}

/** Join touching regions that look alike, the closest first. `limit` is the difference allowed, for each pixel or everywhere. */
export function joinAlike(map: Int32Array, count: number, W: number, H: number, lab: Float32Array, group: Int32Array, limit: number | Float32Array): Colored {
  const gr = new Graph(map, count, W, H, lab, group), most = new Float64Array(count)
  if (typeof limit === 'number') most.fill(limit)
  else { for (let i = 0; i < map.length; i++) most[map[i]] += limit[i]; for (let q = 0; q < count; q++) most[q] /= gr.area[q] }
  const mean = (q: number): Lab => [gr.sum[q * 3] / gr.area[q], gr.sum[q * 3 + 1] / gr.area[q], gr.sum[q * 3 + 2] / gr.area[q]]
  const heap = new Heap(), cost = (e: number) => deltaE(mean(gr.a[e]), mean(gr.b[e]))
  // Where the detail differs, the finer side decides
  const queue = (e: number) => { const c = cost(e); if (c < Math.min(most[gr.a[e]], most[gr.b[e]])) heap.push(c, e) }
  for (let e = 0; e < gr.a.length; e++) queue(e)
  while (heap.size) {
    const [k, e] = heap.pop()
    if (gr.a[e] < 0 || Math.abs(cost(e) - k) > 1e-6) continue // gone, or queued again at its new cost
    let p = gr.a[e], q = gr.b[e]
    if (gr.adj[p].size > gr.adj[q].size) [p, q] = [q, p]
    most[q] = Math.min(most[p], most[q])
    gr.merge(p, q)
    for (const x of gr.adj[q].values()) queue(x)
  }
  const r = relabel(map, resolve(gr.parent))
  return { map: r.map, count: r.count, color: Int32Array.from({ length: r.count }, (_, q) => q) }
}

/** Straighten ragged borders: each pixel takes the colour most common around it. */
export function majority(color: Int32Array, W: number, H: number, group: Int32Array, r: number, k: number): Int32Array {
  const out = Int32Array.from(color)
  const count = new Int32Array(k)
  const dx: number[] = [], dy: number[] = []
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + 0.5) { dx.push(x); dy.push(y) }
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const c = color[i]
    // Only pixels near a border can change
    const x0 = Math.max(0, x - r), x1 = Math.min(W - 1, x + r), y0 = Math.max(0, y - r), y1 = Math.min(H - 1, y + r)
    if (color[y0 * W + x] === c && color[y1 * W + x] === c && color[y * W + x0] === c && color[y * W + x1] === c && color[y0 * W + x0] === c && color[y1 * W + x1] === c && color[y0 * W + x1] === c && color[y1 * W + x0] === c) continue
    let best = c
    count[c] = 0
    for (let q = 0; q < dx.length; q++) {
      const xx = x + dx[q], yy = y + dy[q]
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue
      const j = yy * W + xx
      if (group[j] === group[i]) count[color[j]]++
    }
    for (let q = 0; q < dx.length; q++) {
      const xx = x + dx[q], yy = y + dy[q]
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue
      const l = color[yy * W + xx]
      if (count[l] > count[best]) best = l
    }
    out[i] = best
    for (let q = 0; q < dx.length; q++) {
      const xx = x + dx[q], yy = y + dy[q]
      if (xx >= 0 && yy >= 0 && xx < W && yy < H) count[color[yy * W + xx]] = 0
    }
    count[c] = 0
  }
  return out
}

/**
 * Drawn shapes can cut off pockets too small to colour: where a shape comes close to the picture's edge or to another
 * shape. No neighbour may absorb them across a drawn outline, so hand each one to the shape or background around it.
 * Every shape keeps at least its largest part. Returns the same array when there is nothing to do.
 */
export function absorbPockets(group: Int32Array, W: number, H: number, minArea: number, minWidth: number): Int32Array {
  const c = components(group, W, H)
  if (c.count < 2) return group
  const N = W * H, area = new Float64Array(c.count), of = new Int32Array(c.count), radius = new Float32Array(c.count)
  const dist = edgeDistance(c.map, W, H)
  for (let i = 0; i < N; i++) { const q = c.map[i]; area[q]++; of[q] = group[i]; if (dist[i] > radius[q]) radius[q] = dist[i] }
  const largest = new Map<number, number>()
  for (let q = 0; q < c.count; q++) if (of[q] && !(area[q] <= area[largest.get(of[q])!])) largest.set(of[q], q)
  const pocket = (q: number) => largest.get(of[q]) !== q && (area[q] < minArea || 2 * radius[q] < minWidth)
  const border = new Map<number, Map<number, number>>()
  const touch = (p: number, q: number) => { if (p !== q && pocket(p) && !pocket(q)) { const m = border.get(p) ?? new Map<number, number>(); border.set(p, m); m.set(of[q], (m.get(of[q]) ?? 0) + 1) } }
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    if (x < W - 1) { touch(c.map[i], c.map[i + 1]); touch(c.map[i + 1], c.map[i]) }
    if (y < H - 1) { touch(c.map[i], c.map[i + W]); touch(c.map[i + W], c.map[i]) }
  }
  if (!border.size) return group
  const to = Int32Array.from(of)
  for (const [q, m] of border) to[q] = [...m].sort((a, b) => b[1] - a[1])[0][0]
  return c.map.map((q) => to[q])
}

/** A strip that runs along a drawn outline for this much of its border is a leftover, not a shape of its own */
const HUG = 0.3
/**
 * A shape drawn slightly smaller than its object leaves a ring of that object around it. Share such strips, up to
 * `width` wide, among the regions they touch, each point going to the nearest.
 */
export function dissolveStrips(r: Colored, W: number, H: number, group: Int32Array, width: number): Colored {
  const N = W * H, map = r.map, border = new Float64Array(r.count), drawn = new Float64Array(r.count), radius = new Float32Array(r.count)
  const edge = (i: number, j: number) => {
    const p = map[i], q = map[j]
    if (p === q) return
    border[p]++; border[q]++
    if (group[i] !== group[j]) { drawn[p]++; drawn[q]++ }
  }
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { if (x < W - 1) edge(i, i + 1); if (y < H - 1) edge(i, i + W) }
  if (!drawn.some((d, q) => d > HUG * border[q])) return r
  const dist = edgeDistance(map, W, H)
  for (let i = 0; i < N; i++) if (dist[i] > radius[map[i]]) radius[map[i]] = dist[i]
  const strip = Uint8Array.from(border, (b, q) => (drawn[q] > HUG * b && 2 * radius[q] < width ? 1 : 0))
  if (!strip.includes(1)) return r
  const color = new Int32Array(N), queue = new Int32Array(N)
  let tail = 0
  for (let i = 0; i < N; i++) if (strip[map[i]]) color[i] = -1; else { color[i] = r.color[map[i]]; queue[tail++] = i }
  for (let h = 0; h < tail; h++) {
    const i = queue[h], x = i % W
    const spread = (j: number) => { if (color[j] < 0 && group[j] === group[i]) { color[j] = color[i]; queue[tail++] = j } }
    if (x) spread(i - 1)
    if (x < W - 1) spread(i + 1)
    if (i >= W) spread(i - W)
    if (i < N - W) spread(i + W)
  }
  // Nothing beside it on this side of the outline: it stays
  for (let i = 0; i < N; i++) if (color[i] < 0) color[i] = r.color[map[i]]
  const c = components(color, W, H, group), col = new Int32Array(c.count)
  for (let i = 0; i < N; i++) col[c.map[i]] = color[i]
  return { ...c, color: col }
}

/** Absorb regions a person could not colour: too small, or too narrow for a pencil. */
export function mergeSmall(
  r: Colored, W: number, H: number, lab: Float32Array, group: Int32Array,
  minArea: number, minWidth: number, detail: Float32Array | null,
): Colored {
  const dist = edgeDistance(r.map, W, H)
  const radius = new Float32Array(r.count), det = new Float64Array(r.count), area = new Float64Array(r.count)
  for (let i = 0; i < r.map.length; i++) {
    const q = r.map[i]
    if (dist[i] > radius[q]) radius[q] = dist[i]
    det[q] += detail ? detail[i] : 1
    area[q]++
  }
  const small = (a: number, q: number) => {
    const d = det[q] / a
    return a < minArea / (d * d) || 2 * radius[q] < minWidth / d
  }
  if (!area.some(small)) return r
  const gr = new Graph(r.map, r.count, W, H, lab, group)
  const bad = (q: number) => small(gr.area[q], q)
  const heap = new Heap()
  for (let q = 0; q < r.count; q++) if (bad(q)) heap.push(gr.area[q], q)
  while (heap.size) {
    const [k, p] = heap.pop()
    if (gr.parent[p] !== p || gr.area[p] !== k || !bad(p)) continue
    let best = -1, score = -1
    for (const [q, e] of gr.adj[p]) {
      const s = Math.sqrt(gr.len[e]) / (gr.dist(p, q) + 4)
      if (s > score) { score = s; best = q }
    }
    if (best < 0) continue
    det[best] += det[p]
    radius[best] = Math.max(radius[best], radius[p])
    // Keep the neighbour's own colour as its identity: a speck should not shift it.
    gr.merge(p, best)
    if (bad(best)) heap.push(gr.area[best], best)
  }
  const m = relabel(r.map, resolve(gr.parent))
  const color = Int32Array.from(m.from, (f) => r.color[f])
  return fuse(m.map, color, W, H, group)
}

/** Remove thin tails and necks narrower than 2·r from otherwise good regions, giving the strip to its neighbours. */
export function trimThin(r: Colored, W: number, H: number, group: Int32Array, rad: number, detail: Float32Array | null): Colored {
  const N = W * H, map = r.map, dist = edgeDistance(map, W, H)
  const reach = new Float32Array(N).fill(1e9), hasCore = new Uint8Array(r.count)
  for (let i = 0; i < N; i++) if (dist[i] >= rad / (detail ? detail[i] : 1)) { reach[i] = 0; hasCore[map[i]] = 1 }
  // Distance back to the region's own core, by two chamfer sweeps
  const D = Math.SQRT2
  const relax = (i: number, j: number, c: number) => { if (map[i] === map[j] && reach[j] + c < reach[i]) reach[i] = reach[j] + c }
  for (let it = 0; it < 2; it++) {
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      if (x) relax(i, i - 1, 1)
      if (y) { relax(i, i - W, 1); if (x) relax(i, i - W - 1, D); if (x < W - 1) relax(i, i - W + 1, D) }
    }
    for (let y = H - 1, i = N - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--, i--) {
      if (x < W - 1) relax(i, i + 1, 1)
      if (y < H - 1) { relax(i, i + W, 1); if (x) relax(i, i + W - 1, D); if (x < W - 1) relax(i, i + W + 1, D) }
    }
  }
  const color = new Int32Array(N).fill(-1), queue = new Int32Array(N)
  let tail = 0
  for (let i = 0; i < N; i++) {
    if (!hasCore[map[i]] || reach[i] <= rad / (detail ? detail[i] : 1) * 1.15 + 1) { color[i] = r.color[map[i]]; queue[tail++] = i }
  }
  for (let h = 0; h < tail; h++) {
    const i = queue[h], x = i % W, c = color[i], g = group[i]
    if (x && color[i - 1] < 0 && group[i - 1] === g) { color[i - 1] = c; queue[tail++] = i - 1 }
    if (x < W - 1 && color[i + 1] < 0 && group[i + 1] === g) { color[i + 1] = c; queue[tail++] = i + 1 }
    if (i >= W && color[i - W] < 0 && group[i - W] === g) { color[i - W] = c; queue[tail++] = i - W }
    if (i < N - W && color[i + W] < 0 && group[i + W] === g) { color[i + W] = c; queue[tail++] = i + W }
  }
  for (let i = 0; i < N; i++) if (color[i] < 0) color[i] = r.color[map[i]]
  const c = components(color, W, H, group)
  const col = new Int32Array(c.count)
  for (let i = 0; i < N; i++) col[c.map[i]] = color[i]
  return { ...c, color: col }
}

