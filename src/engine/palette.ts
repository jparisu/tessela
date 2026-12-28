import { deltaE, hexToLab, labToHex, type Lab } from './color'

export interface PaletteOptions {
  max: number
  /** Smallest CIEDE2000 difference allowed between two automatic colours */
  minDistance: number
  /** 0..100: how strongly rare but distinctive colours are kept */
  distinctive: number
  mode: 'auto' | 'mixed' | 'only'
  locked: string[]
  /** Colours covering less than this are not worth a slot of their own */
  minWeight: number
}
/** `lab` decides which regions get the colour; `hex` is what is printed. They differ only for some forced colours. */
export interface Swatch { lab: Lab; hex: string; locked: boolean; /** Only frozen parts use it */ cold?: boolean }

const d2 = (l: ArrayLike<number>, i: number, c: Lab) => (l[i * 3] - c[0]) ** 2 + (l[i * 3 + 1] - c[1]) ** 2 + (l[i * 3 + 2] - c[2]) ** 2

/**
 * Choose the palette for a set of samples (mean colour + area).
 * `max` is an upper limit: fewer colours come back when more would look alike.
 */
export function choosePalette(lab: ArrayLike<number>, area: ArrayLike<number>, o: PaletteOptions): Swatch[] {
  const n = area.length
  const w = new Float64Array(n), p = 1 - 0.65 * (o.distinctive / 100)
  for (let i = 0; i < n; i++) w[i] = area[i] ** p
  const locked: Swatch[] = o.mode === 'auto' ? [] : [...new Set(o.locked)].map((hex) => ({ hex, lab: hexToLab(hex), locked: true }))

  if (o.mode === 'only' && locked.length) return best(lab, w, locked, o.max)

  const max = Math.max(o.max, locked.length, 1)
  let cs: Swatch[] = [...locked]
  const near = new Float64Array(n).fill(Infinity)
  const refreshNear = () => {
    for (let i = 0; i < n; i++) {
      near[i] = Infinity
      for (const c of cs) near[i] = Math.min(near[i], d2(lab, i, c.lab))
    }
  }
  /** The colour the current palette serves worst, if it is different enough to earn a slot */
  const addWorst = (): boolean => {
    let bi = -1, bs = 0
    for (let i = 0; i < n; i++) {
      if (area[i] < o.minWeight && cs.length) continue
      const s = w[i] * (cs.length ? near[i] : 1)
      if (s > bs) {
        if (cs.length && o.minDistance > 0) {
          const l: Lab = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]
          if (cs.some((c) => deltaE(c.lab, l) < o.minDistance)) continue
        }
        bs = s; bi = i
      }
    }
    if (bi < 0) return false
    const l: Lab = [lab[bi * 3], lab[bi * 3 + 1], lab[bi * 3 + 2]]
    cs.push({ lab: l, hex: '', locked: false })
    for (let i = 0; i < n; i++) near[i] = Math.min(near[i], d2(lab, i, l))
    return true
  }
  const lloyd = (rounds: number) => {
    for (let r = 0; r < rounds; r++) {
      const s = new Float64Array(cs.length * 4)
      for (let i = 0; i < n; i++) {
        let b = 0, bd = Infinity
        for (let k = 0; k < cs.length; k++) { const d = d2(lab, i, cs[k].lab); if (d < bd) { bd = d; b = k } }
        s[b * 4] += w[i]
        for (let c = 0; c < 3; c++) s[b * 4 + 1 + c] += w[i] * lab[i * 3 + c]
      }
      let moved = 0
      cs.forEach((c, k) => {
        const t = s[k * 4]
        if (c.locked || !t) return
        const l: Lab = [s[k * 4 + 1] / t, s[k * 4 + 2] / t, s[k * 4 + 3] / t]
        moved = Math.max(moved, Math.abs(l[0] - c.lab[0]) + Math.abs(l[1] - c.lab[1]) + Math.abs(l[2] - c.lab[2]))
        c.lab = l
      })
      weight = cs.map((_, k) => s[k * 4])
      if (moved < 0.05) break
    }
  }
  let weight: number[] = []
  /** Merge look-alike pairs, closest first. Two locked colours are left alone: the user asked for both. */
  const dedupe = (): boolean => {
    let any = false
    for (;;) {
      let bi = -1, bj = -1, bd = o.minDistance
      for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
        if (cs[i].locked && cs[j].locked) continue
        const d = deltaE(cs[i].lab, cs[j].lab)
        if (d < bd) { bd = d; bi = i; bj = j }
      }
      if (bi < 0) return any
      any = true
      const a = cs[bi], b = cs[bj], wa = weight[bi] || 1e-9, wb = weight[bj] || 1e-9
      const lab: Lab = a.locked ? a.lab : b.locked ? b.lab : [0, 1, 2].map((c) => (a.lab[c] * wa + b.lab[c] * wb) / (wa + wb)) as Lab
      cs[bi] = { lab, locked: a.locked || b.locked, hex: a.locked ? a.hex : b.hex }
      weight[bi] = wa + wb
      cs.splice(bj, 1); weight.splice(bj, 1)
    }
  }
  refreshNear()
  for (let round = 0; round < 12; round++) {
    let added = false
    while (cs.length < max && addWorst()) added = true
    if (round && !added) break
    lloyd(20)
    // Merging frees slots, which the next round offers to colours that are still missing.
    if (!dedupe()) break
    refreshNear()
  }
  dedupe()
  return cs.map((c) => (c.locked ? c : { ...c, hex: labToHex(c.lab) }))
}

/** The `max` colours of a fixed box that serve these samples best: drop the least useful until it fits. */
function best(lab: ArrayLike<number>, w: Float64Array, box: Swatch[], max: number): Swatch[] {
  let cs = [...box]
  while (cs.length > max) {
    const loss = new Float64Array(cs.length)
    for (let i = 0; i < w.length; i++) {
      let b = 0, d1 = Infinity, d2nd = Infinity
      for (let k = 0; k < cs.length; k++) {
        const d = d2(lab, i, cs[k].lab)
        if (d < d1) { d2nd = d1; d1 = d; b = k } else if (d < d2nd) d2nd = d
      }
      loss[b] += w[i] * (d2nd - d1)
    }
    let k = 0
    for (let i = 1; i < loss.length; i++) if (loss[i] < loss[k]) k = i
    cs.splice(k, 1)
  }
  return cs
}

export function nearest(cs: Swatch[], l: Lab): number {
  let b = 0, bd = Infinity
  for (let k = 0; k < cs.length; k++) { const d = cs[k].cold ? Infinity : d2(l, 0, cs[k].lab); if (d < bd) { bd = d; b = k } }
  return b
}

export interface Border { a: number; b: number; len: number }

/**
 * Clustering looks at colours alone, so it can give a face and the wall behind it the same colour and the outline
 * between them vanishes. Trade the least useful colour for one that keeps such a border, whenever that is a net gain.
 */
export function protectBorders(cs: Swatch[], lab: ArrayLike<number>, area: ArrayLike<number>, borders: Border[], o: PaletteOptions): Swatch[] {
  const n = area.length, p = 1 - 0.65 * (o.distinctive / 100)
  const w = Float64Array.from({ length: n }, (_, i) => area[i] ** p)
  const at = (i: number): Lab => [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]
  const real = borders.filter((b) => deltaE(at(b.a), at(b.b)) >= Math.max(o.minDistance, 6))
  const lost = (b: Border, of: number[]) => (of[b.a] !== of[b.b] ? 0
    : Math.min(w[b.a], w[b.b]) * d2(lab, b.a, at(b.b)) * Math.min(1, b.len / Math.sqrt(4 * Math.min(area[b.a], area[b.b]))))
  const score = (c: Swatch[]) => {
    const of = Array.from({ length: n }, (_, i) => nearest(c, at(i)))
    let s = 0
    for (let i = 0; i < n; i++) s += w[i] * d2(lab, i, c[of[i]].lab)
    for (const b of real) s += lost(b, of)
    return { s, of }
  }
  let now = score(cs)
  const max = Math.max(o.max, cs.filter((c) => c.locked).length)
  for (let round = 0; round < 6; round++) {
    const worst = real.map((b) => ({ b, l: lost(b, now.of) })).filter((x) => x.l > 0).sort((x, y) => y.l - x.l).slice(0, 4)
    let next: { cs: Swatch[]; r: typeof now } | null = null
    for (const { b } of worst) for (const i of [b.a, b.b]) {
      const add: Swatch = { lab: at(i), hex: labToHex(at(i)), locked: false }
      if (cs.some((c) => deltaE(c.lab, add.lab) < o.minDistance)) continue
      const base = [...cs, add]
      const options = base.length <= max ? [base] : cs.flatMap((c, k) => (c.locked ? [] : [base.filter((_, j) => j !== k)]))
      for (const c of options) { const r = score(c); if (r.s < (next?.r.s ?? now.s * 0.995)) next = { cs: c, r } }
    }
    if (!next) break
    cs = next.cs; now = next.r
  }
  return cs
}

/**
 * A small drift between runs must not leave two nearly equal colours, one inside a frozen part and one outside it:
 * the closest automatic colour is then printed like the frozen one.
 */
export function followFrozen(cs: Swatch[], frozen: string[], minDistance: number): Swatch[] {
  const out = cs.map((c) => ({ ...c }))
  for (const hex of frozen) {
    if (out.some((c) => c.hex === hex)) continue
    const lab = hexToLab(hex)
    let b: Swatch | null = null, bd = Math.max(minDistance, 5)
    for (const c of out) { const d = c.locked || frozen.includes(c.hex) ? Infinity : deltaE(c.lab, lab); if (d < bd) { bd = d; b = c } }
    if (b) b.hex = hex
  }
  return out
}

/** Forced means used: a locked colour that no region would get takes over the automatic colour closest to it. */
export function claimLocked(cs: Swatch[], lab: ArrayLike<number>, n: number): Swatch[] {
  const used = new Set<Swatch>()
  for (let i = 0; i < n; i++) used.add(cs[nearest(cs, [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]])])
  const idle = cs.filter((c) => c.locked && !used.has(c))
  let out = cs.filter((c) => !idle.includes(c))
  while (idle.length) {
    let best: { i: Swatch; a: Swatch; d: number } | null = null
    for (const i of idle) for (const a of out) {
      const d = a.locked ? Infinity : deltaE(i.lab, a.lab)
      if (d < (best?.d ?? Infinity)) best = { i, a, d }
    }
    if (!best) break
    const { i, a } = best
    out = out.map((c) => (c === a ? { ...i, lab: a.lab } : c))
    idle.splice(idle.indexOf(i), 1)
  }
  return out
}
