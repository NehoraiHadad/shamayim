/*
 * The noise the ground's middle-scale form is cut from (`midForm.ts`): gradient noise on an unbounded integer lattice (a
 * hash, not a 256-cell table, so a plane many km wide never meets its own pattern again), summed over half-octaves whose
 * weights are set by the size a form takes at its distance. Each octave is turned its own way and seeded apart, so no
 * two share a grid. Pure: the same seed and place give the same value on every machine.
 */

/** The directions a lattice point's gradient takes. */
const DIRS = 64
const COS = Float32Array.from({ length: DIRS }, (_, k) => Math.cos((k + 0.5) / DIRS * 2 * Math.PI))
const SIN = Float32Array.from({ length: DIRS }, (_, k) => Math.sin((k + 0.5) / DIRS * 2 * Math.PI))

/** A 32-bit hash of a lattice point under a seed. */
export function hash32(seed: number, ix: number, iy: number): number {
  let h = (seed ^ Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** The same hash as 0 … 1. */
export const hash01 = (seed: number, ix: number, iy: number) => hash32(seed, ix, iy) / 4294967296

/** Gradient noise at (x, y), lattice of 1: about −1 … 1, 0 on the lattice points. */
export function gnoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0
  // A corner's direction: one round of a multiply-xorshift on its lattice point, read from the top bits (its best mixed).
  const hx = Math.imul(x0, HX), my = Math.imul(y0, HY), hx1 = (hx + HX) | 0, hy = seed ^ my, hy1 = seed ^ ((my + HY) | 0)
  const a = dirOf(hx ^ hy), b = dirOf(hx1 ^ hy), c = dirOf(hx ^ hy1), d = dirOf(hx1 ^ hy1)
  const va = COS[a] * fx + SIN[a] * fy, vb = COS[b] * (fx - 1) + SIN[b] * fy
  const vc = COS[c] * fx + SIN[c] * (fy - 1), vd = COS[d] * (fx - 1) + SIN[d] * (fy - 1)
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const top = va + (vb - va) * sx, low = vc + (vd - vc) * sx
  return 1.42 * (top + (low - top) * sy)
}

const HX = 0x27d4eb2d, HY = 0x165667b1
const dirOf = (h: number) => {
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  return (h ^ (h >>> 12)) >>> 26
}

/** The half-octaves' wavelengths (css px): from under a px to a long reach. */
export const WAVES = Float32Array.from({ length: 16 }, (_, k) => 0.7 * 2 ** (k / 2))
const TURN = Array.from(WAVES, (_, k) => [Math.cos(0.7 + 2.39996 * k), Math.sin(0.7 + 2.39996 * k)] as const)
/** The least wavelength (css px) a form is drawn at whole, and under which it is gone (the screen cannot hold it). */
const SHARP = [1.1, 2.2] as const
/** The levels a size is tabled at (log2 of css px, from `LOG0`), and each level's step. */
const LEVELS = 96, LOG0 = -3, LOG_STEP = 1 / 8

export interface Band {
  /** Each half-octave's weight, normalised over those the screen holds. */
  w: Float32Array
  /** How much of the band the screen holds (0 … 1): a form smaller than a px or two is lost, and its contrast with it. */
  held: number
}

const smooth = (lo: number, hi: number, v: number) => { const x = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return x * x * (3 - 2 * x) }

/**
 * A band's weights for forms centred on `size` css px: a falling tail below it (`fine`, the smaller forms on them), a
 * reach above it (`coarse`, larger ones they gather into), each as a power of the wavelength's ratio.
 */
function bandOf(size: number, fine: number, coarse: number): Band {
  const w = new Float32Array(WAVES.length)
  let all = 0, kept = 0
  for (let k = 0; k < WAVES.length; k++) {
    const r = WAVES[k] / size, whole = r <= 1 ? r ** fine : r ** -coarse
    const cut = smooth(SHARP[0], SHARP[1], WAVES[k])
    all += whole * whole
    w[k] = whole * cut
    kept += w[k] * w[k]
  }
  const norm = 1 / Math.sqrt(Math.max(1e-9, kept))
  for (let k = 0; k < w.length; k++) w[k] = w[k] * norm < 0.15 ? 0 : w[k] * norm
  return { w, held: Math.sqrt(kept / Math.max(1e-9, all)) }
}

/** A table of bands by size, for one shape of band. */
export function bandTable(fine: number, coarse: number): (size: number) => Band {
  const table = Array.from({ length: LEVELS }, (_, l) => bandOf(2 ** (LOG0 + l * LOG_STEP), fine, coarse))
  return (size) => table[Math.min(LEVELS - 1, Math.max(0, Math.round((Math.log2(Math.max(1e-3, size)) - LOG0) / LOG_STEP)))]
}

/**
 * The band's noise at (x, y) css px: each half-octave turned its own way, its lattice stretched `ex` across and `ey` down
 * (a form longer one way than the other: a ledge along the contour, a rill down the fall line). About −1 … 1.
 */
export function bandNoise(seed: number, x: number, y: number, band: Band, ex = 1, ey = 1): number {
  const { w } = band
  let sum = 0
  for (let k = 0; k < w.length; k++) {
    const wk = w[k]
    if (!wk) continue
    const f = 1 / WAVES[k], u = x / ex * f, v = y / ey * f, [c, s] = TURN[k]
    sum += wk * gnoise(seed + 7919 * k, c * u - s * v, s * u + c * v)
  }
  return sum
}
