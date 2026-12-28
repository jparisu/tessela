/**
 * Edge-preserving smoothing: the recursive domain transform of Gastal & Oliveira (2011).
 * Cost does not depend on the radius, which is what keeps the smoothing slider live.
 */
export function smoothImage(lab: Float32Array, W: number, H: number, sigmaS: number, sigmaR: number): Float32Array {
  const out = Float32Array.from(lab)
  if (sigmaS <= 0) return out
  const N = 3
  const dx = new Float32Array(W * H), dy = new Float32Array(W * H)
  const k = sigmaS / sigmaR
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x
    if (x) dx[i] = 1 + k * (Math.abs(lab[i * 3] - lab[i * 3 - 3]) + Math.abs(lab[i * 3 + 1] - lab[i * 3 - 2]) + Math.abs(lab[i * 3 + 2] - lab[i * 3 - 1]))
    if (y) {
      const j = i - W
      dy[i] = 1 + k * (Math.abs(lab[i * 3] - lab[j * 3]) + Math.abs(lab[i * 3 + 1] - lab[j * 3 + 1]) + Math.abs(lab[i * 3 + 2] - lab[j * 3 + 2]))
    }
  }
  for (let it = 0; it < N; it++) {
    const s = (sigmaS * Math.sqrt(3) * 2 ** (N - it - 1)) / Math.sqrt(4 ** N - 1)
    const c = -Math.SQRT2 / s
    const pass = (d: Float32Array, step: number, lines: number, lineStep: number, len: number) => {
      const w = new Float32Array(len)
      for (let l = 0; l < lines; l++) {
        const base = l * lineStep
        for (let q = 1; q < len; q++) {
          const i = base + q * step, a = (w[q] = Math.exp(c * d[i])), j = i - step
          for (let ch = 0; ch < 3; ch++) out[i * 3 + ch] += a * (out[j * 3 + ch] - out[i * 3 + ch])
        }
        for (let q = len - 2; q >= 0; q--) {
          const i = base + q * step, a = w[q + 1], j = i + step
          for (let ch = 0; ch < 3; ch++) out[i * 3 + ch] += a * (out[j * 3 + ch] - out[i * 3 + ch])
        }
      }
    }
    pass(dx, 1, H, W, W)
    pass(dy, W, W, 1, H)
  }
  return out
}

/** Mean shift filtering, run at half size and then snapped back to the full-size edges. */
export function meanShift(lab: Float32Array, W: number, H: number, radius: number, range: number): Float32Array {
  const w = Math.ceil(W / 2), h = Math.ceil(H / 2)
  const small = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x1 = Math.min(W - 1, 2 * x + 1), y1 = Math.min(H - 1, 2 * y + 1)
    for (let c = 0; c < 3; c++)
      small[(y * w + x) * 3 + c] = (lab[(2 * y * W + 2 * x) * 3 + c] + lab[(2 * y * W + x1) * 3 + c] + lab[(y1 * W + 2 * x) * 3 + c] + lab[(y1 * W + x1) * 3 + c]) / 4
  }
  const out = new Float32Array(small.length)
  const R = Math.max(1, Math.round(radius / 2)), r2 = range * range
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cx = x, cy = y
    const o = (y * w + x) * 3
    let L = small[o], a = small[o + 1], b = small[o + 2]
    for (let it = 0; it < 5; it++) {
      let n = 0, sx = 0, sy = 0, sL = 0, sa = 0, sb = 0
      const x0 = Math.max(0, cx - R), xe = Math.min(w - 1, cx + R), y0 = Math.max(0, cy - R), ye = Math.min(h - 1, cy + R)
      for (let j = y0; j <= ye; j++) for (let i = x0, q = (j * w + x0) * 3; i <= xe; i++, q += 3) {
        const dL = small[q] - L, da = small[q + 1] - a, db = small[q + 2] - b
        if (dL * dL + da * da + db * db < r2) { n++; sx += i; sy += j; sL += small[q]; sa += small[q + 1]; sb += small[q + 2] }
      }
      if (!n) break
      const nx = Math.round(sx / n), ny = Math.round(sy / n)
      const still = nx === cx && ny === cy
      cx = nx; cy = ny; L = sL / n; a = sa / n; b = sb / n
      if (still) break
    }
    out[o] = L; out[o + 1] = a; out[o + 2] = b
  }
  const full = new Float32Array(lab.length)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, hx = x >> 1, hy = y >> 1
    let best = Infinity, bi = (hy * w + hx) * 3
    for (let j = Math.max(0, hy - 1); j <= Math.min(h - 1, hy + 1); j++) for (let k = Math.max(0, hx - 1); k <= Math.min(w - 1, hx + 1); k++) {
      const q = (j * w + k) * 3
      const d = (out[q] - lab[i]) ** 2 + (out[q + 1] - lab[i + 1]) ** 2 + (out[q + 2] - lab[i + 2]) ** 2
      if (d < best) { best = d; bi = q }
    }
    full[i] = out[bi]; full[i + 1] = out[bi + 1]; full[i + 2] = out[bi + 2]
  }
  return full
}

/** Colour gradient magnitude, after a Gaussian blur of the given sigma. */
export function gradient(lab: Float32Array, W: number, H: number, sigma: number): Float32Array {
  const src = blur3(lab, W, H, sigma)
  const g = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const yu = y ? y - 1 : y, yd = y < H - 1 ? y + 1 : y
    for (let x = 0; x < W; x++) {
      const xl = x ? x - 1 : x, xr = x < W - 1 ? x + 1 : x
      let s = 0
      for (let c = 0; c < 3; c++) {
        const gx = src[(y * W + xr) * 3 + c] - src[(y * W + xl) * 3 + c]
        const gy = src[(yd * W + x) * 3 + c] - src[(yu * W + x) * 3 + c]
        s += gx * gx + gy * gy
      }
      g[y * W + x] = Math.sqrt(s) / 2
    }
  }
  return g
}

function blur3(src: Float32Array, W: number, H: number, sigma: number): Float32Array {
  if (sigma < 0.3) return src
  const r = Math.ceil(sigma * 2.5)
  const k = new Float32Array(2 * r + 1)
  let t = 0
  for (let i = -r; i <= r; i++) t += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma))
  for (let i = 0; i < k.length; i++) k[i] /= t
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, b = 0, c = 0
    for (let i = -r; i <= r; i++) {
      const xx = x + i < 0 ? 0 : x + i >= W ? W - 1 : x + i, q = (y * W + xx) * 3, w = k[i + r]
      a += src[q] * w; b += src[q + 1] * w; c += src[q + 2] * w
    }
    const o = (y * W + x) * 3
    tmp[o] = a; tmp[o + 1] = b; tmp[o + 2] = c
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, b = 0, c = 0
    for (let i = -r; i <= r; i++) {
      const yy = y + i < 0 ? 0 : y + i >= H ? H - 1 : y + i, q = (yy * W + x) * 3, w = k[i + r]
      a += tmp[q] * w; b += tmp[q + 1] * w; c += tmp[q + 2] * w
    }
    const o = (y * W + x) * 3
    out[o] = a; out[o + 1] = b; out[o + 2] = c
  }
  return out
}
