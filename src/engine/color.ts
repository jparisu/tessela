export type Lab = [number, number, number]

const linear = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  linear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const f = (t: number) => (t > 0.008856451679 ? Math.cbrt(t) : 7.787037037 * t + 16 / 116)
const finv = (t: number) => (t > 0.2068965517 ? t * t * t : (t - 16 / 116) / 7.787037037)

export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = linear[r], G = linear[g], B = linear[b]
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047)
  const y = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B)
  const z = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export function labToRgb([L, a, b]: Lab): [number, number, number] {
  const fy = (L + 16) / 116
  const x = finv(fy + a / 500) * 0.95047
  const y = finv(fy)
  const z = finv(fy - b / 200) * 1.08883
  const g = (c: number) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055
    return Math.round(Math.min(1, Math.max(0, v)) * 255)
  }
  return [
    g(3.2404542 * x - 1.5371385 * y - 0.4985314 * z),
    g(-0.969266 * x + 1.8760108 * y + 0.041556 * z),
    g(0.0556434 * x - 0.2040259 * y + 1.0572252 * z),
  ]
}

export const parseHex = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const toHex = (rgb: [number, number, number]) =>
  '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
export const hexToLab = (h: string): Lab => rgbToLab(...parseHex(h))
export const labToHex = (l: Lab) => toHex(labToRgb(l))

/** Accepts "#abc", "abc", "#aabbcc", "aabbcc"; returns null for anything else. */
export function normaliseHex(s: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return '#' + h.toLowerCase()
}

/** CIEDE2000: how different two colours look to a person. About 2 is just noticeable. */
export function deltaE(p: Lab, q: Lab): number {
  const rad = Math.PI / 180
  const [L1, a1, b1] = p
  const [L2, a2, b2] = q
  const C = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const G = 0.5 * (1 - Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)))
  const A1 = a1 * (1 + G), A2 = a2 * (1 + G)
  const C1 = Math.hypot(A1, b1), C2 = Math.hypot(A2, b2)
  const hue = (b: number, a: number) => (a || b ? (Math.atan2(b, a) / rad + 360) % 360 : 0)
  const h1 = hue(b1, A1), h2 = hue(b2, A2)
  let dh = h2 - h1
  if (C1 * C2 === 0) dh = 0
  else if (dh > 180) dh -= 360
  else if (dh < -180) dh += 360
  const dL = L2 - L1, dC = C2 - C1
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad)
  const Lm = (L1 + L2) / 2, Cm = (C1 + C2) / 2
  let hm = h1 + h2
  if (C1 * C2 !== 0) {
    if (Math.abs(h1 - h2) <= 180) hm /= 2
    else hm = hm < 360 ? (hm + 360) / 2 : (hm - 360) / 2
  }
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad)
    + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad)
  const SL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2)
  const SC = 1 + 0.045 * Cm
  const SH = 1 + 0.015 * Cm * T
  const RT = -2 * Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad)
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH))
}

/** WCAG relative luminance, 0..1 */
export const luminance = (hex: string) => {
  const [r, g, b] = parseHex(hex)
  return 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b]
}
export const contrast = (a: string, b: string) => {
  const x = luminance(a), y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
/** Mix a colour towards white; amount 0 = white, 1 = the colour itself. */
export const tintHex = (hex: string, amount: number) =>
  toHex(parseHex(hex).map((c) => Math.round(255 - (255 - c) * amount)) as [number, number, number])
