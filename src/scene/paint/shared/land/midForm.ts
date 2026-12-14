import { spanDeg } from '../../../../domain/camera'
import type { Box, PlaneMetres } from '../../../model/types'
import { bandNoise, bandTable } from './midNoise'
import { metresAt } from './planeMetres'

/*
 * The ground's middle-scale form, for both hands: what a landscape painter states between the land's broad shapes (the
 * terrain's ~130 m cells, its cover's patches) and its grain, so a hillside reads sharp and not out of focus. Three kinds,
 * each where the ground holds it and as large as it is at its distance (the plane's `metres`):
 *
 * - folds: the small spurs and rills of a slope, long down its fall line, their creases sharp; deepest on steep ground
 *   that faces the eye (the plane's own foreshortening, read from its `metres`), shallow on a plain;
 * - ledges: rock breaking out of the slope in benches along its contour, a riser under each; where the ground is stony,
 *   most where it is dry and steep (a desert's strata);
 * - clumps: the scrub gathered into bushes and thickets, each with its own lobed outline; where the ground is scrub.
 *
 * Each is a band of noise (`midNoise.ts`) whose sizes follow the ground's true scale: larger and more worked near, finer
 * and fainter far, and gone where the screen can no longer hold it. The noise has no period and is turned and warped, so
 * no hillside repeats another; how much of the ground each kind takes is the cover's (`cover`), never the noise's.
 *
 * The fields are kept on a grid of css px: heights (css px of relief) for the folds, and for ledges and clumps a signed
 * distance (css px) to their edge, so a hand can cut them crisp at the screen's own px. Pure: a function of the inputs.
 */

/** The grid's step (css px). */
export const MID_STEP = 1

/** What a hand gives the form: the plane, its texel columns' crest and foot, its true scale and its ground. */
export interface MidSpec {
  plane: 'back' | 'far' | 'near'
  bounds: Box
  crestY: Float32Array; footY: Float32Array; texel: number
  metres?: PlaneMetres
  seed: number
  /** How much of a desert the land is (0 … 1). */
  arid: number
  /**
   * The ground at a css px (inside the plane): `out` takes its rock, scrub, green (0 … 1 each), how open it is (1 − what a
   * town, a field or water clears) and whether it is a field's (its rows are its form: 1).
   */
  cover(x: number, y: number, out: Float32Array): void
  /**
   * The ground under the plane's foot, where a hand goes on down to the eye's feet (the near plane's strip): from `top` to
   * `bottom` (css px), its true scale (m a css px across) and how face-on it lies (0 … 1) at a css px.
   */
  below?: { top: number; bottom: number; metres(x: number, y: number): number; steep(x: number, y: number): number }
}

export interface MidField {
  x0: number; y0: number; cols: number; rows: number; step: number
  /** Whether a node lies on the plane's ground. */
  inside: Uint8Array
  /** The folds' height (css px), and how much of a crease's bed each node lies in (0 … 1). */
  fold: Float32Array; crease: Float32Array
  /** Signed distance (css px) to a ledge's edge (> 0 on the rock), and the ledge's height there (css px). */
  ledge: Float32Array; ledgeH: Float32Array
  /** Signed distance (css px) to a clump's edge (> 0 in it), its height there (css px), and its green (0 … 1). */
  clump: Float32Array; clumpH: Float32Array; green: Float32Array
  /** How face-on the ground lies (0 a plain seen at a graze … 1 a slope square to the eye). */
  steep: Float32Array
}

/** Metres a css px spans on a plane that carries no true scale. */
const FALLBACK_M = { back: 120, far: 45, near: 12 } as const
/** Each kind's size on the ground (m): a fold's (across it; the bands reach larger), a ledge's (down the slope), a clump's. */
const FOLD_M = 42, LEDGE_M = 14, CLUMP_M = 6.5
/** How much longer each runs one way: a rill down the fall line, a ledge along the contour, a clump across (as the slant shows it). */
const FOLD_LONG = 2.1, LEDGE_LONG = 3.8, CLUMP_WIDE = 1.35
/** Each kind's relief (css px of height, a css px of its size): a fold's, a ledge's riser, a clump's crown. */
const FOLD_HIGH = 0.45, LEDGE_HIGH = 0.4, CLUMP_HIGH = 0.55
/** The share of the fold's noise about its mean that is its crease's bed. */
const CREASE = 0.16
/** The warp that bends every form (of the fold's size), so none lies straight. */
const WARP = 0.7
/** How the contours follow the crest above them (as `groundForm` lays them), eased over this many px. */
const FOLLOW = 0.7, EASED = 30
/** How face-on ground reads where the plane's scale holds no depth (under its face's last measured point). */
const HELD = 0.3
/** The face-on share under which ground reads as a plain: steepness is mapped from it to whole. */
const PLAIN = [0.12, 0.55] as const
/** The planes' share of each kind: a far ridge's clumps are too small to hold; its folds and ledges read larger. */
const PLANES = { back: { fold: 0.7, ledge: 0.5, clump: 0 }, far: { fold: 0.9, ledge: 0.85, clump: 0.6 }, near: { fold: 1, ledge: 1, clump: 1 } } as const
/**
 * The sizes a painter states on each plane (of the near plane's): on a far ridge the forms that hold the eye are its
 * ravines and cliff bands, larger than a near slope's rills and ledges (those are under its px there).
 */
const STATED = { back: { fold: 3.6, ledge: 3 }, far: { fold: 2.1, ledge: 1.8 }, near: { fold: 1, ledge: 1 } } as const

const foldBand = bandTable(1, 1.6), ledgeBand = bandTable(1.5, 1.4), clumpBand = bandTable(1.7, 1.8), warpBand = bandTable(2, 1.2)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth01 = (lo: number, hi: number, v: number) => { const k = clamp01((v - lo) / (hi - lo)); return k * k * (3 - 2 * k) }
/**
 * The largest each kind is drawn (css px): nearer, a fold, a ledge or a clump is larger than the screen's middle scale,
 * and the ground's own marks and swells (the strip's) carry it.
 */
const BIG = { fold: 70, ledge: 36, clump: 16 } as const

/** The value under which a share `p` of a field of spread `sd` lies (a normal's quantile, Acklam's approximation). */
function quantile(p: number, sd: number): number {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p))
  if (q < 0.02425 || q > 1 - 0.02425) {
    const r = Math.sqrt(-2 * Math.log(q < 0.5 ? q : 1 - q))
    const z = (((((-7.784894002430293e-3 * r - 0.3223964580411365) * r - 2.400758277161838) * r - 2.549732539343734) * r + 4.374664141464968) * r + 2.938163982698783)
      / ((((7.784695709041462e-3 * r + 0.3224671290700398) * r + 2.445134137142996) * r + 3.754408661907416) * r + 1)
    return sd * (q < 0.5 ? z : -z)
  }
  const r = q - 0.5, s = r * r
  return sd * r * (((((-39.69683028665376 * s + 220.9460984245205) * s - 275.9285104469687) * s + 138.357751867269) * s - 30.66479806614716) * s + 2.506628274631)
    / (((((-54.47609879822406 * s + 161.5858368580409) * s - 155.6989798598866) * s + 66.8013108737630) * s - 13.28068155213057) * s + 1)
}

/** The crest's line about its own mean, its steps eased over `over` px (the contours under it follow it). */
function easedCrest(spec: MidSpec, xs: (i: number) => number, cols: number): Float32Array {
  const { crestY, texel, bounds } = spec, n = crestY.length
  const at = (x: number) => crestY[Math.min(n - 1, Math.max(0, Math.floor((x - bounds.x) / texel)))]
  const line = new Float32Array(cols)
  let mean = 0
  for (let i = 0; i < n; i++) mean += crestY[i]
  mean /= Math.max(1, n)
  for (let i = 0; i < cols; i++) {
    let sum = 0
    for (let k = -EASED; k <= EASED; k += 3) sum += at(xs(i) + k)
    line[i] = sum / (2 * Math.floor(EASED / 3) + 1) - mean
  }
  return line
}

/** The lattice (css px) the warp is reckoned on. */
const WARP_EVERY = 4

/** A smooth pair of fields on every `WARP_EVERY`th node (by `of`), read at any node bilinear; each lattice node once. */
function warpOf(cols: number, rows: number, of: (i: number, j: number, out: Float32Array) => void) {
  const gc = Math.ceil((cols - 1) / WARP_EVERY) + 1, gr = Math.ceil((rows - 1) / WARP_EVERY) + 1
  const got = new Uint8Array(gc * gr), xy = new Float32Array(2 * gc * gr), out = new Float32Array(2)
  const node = (a: number, b: number) => {
    const n = b * gc + a
    if (!got[n]) { of(a * WARP_EVERY, b * WARP_EVERY, out); xy[2 * n] = out[0]; xy[2 * n + 1] = out[1]; got[n] = 1 }
    return 2 * n
  }
  return {
    at(i: number, j: number, c: 0 | 1): number {
      const a = Math.floor(i / WARP_EVERY), b = Math.floor(j / WARP_EVERY), tx = i / WARP_EVERY - a, ty = j / WARP_EVERY - b
      const a1 = Math.min(gc - 1, a + 1), b1 = Math.min(gr - 1, b + 1)
      const p = xy[node(a, b) + c], q = xy[node(a1, b) + c], r = xy[node(a, b1) + c], u = xy[node(a1, b1) + c]
      return (p + (q - p) * tx) * (1 - ty) + (r + (u - r) * tx) * ty
    },
  }
}

/** The middle-scale form of a plane's ground. */
export function midFormOf(spec: MidSpec): MidField {
  const { bounds, crestY, footY, texel, plane, seed, arid, below } = spec, step = MID_STEP, share = PLANES[plane]
  const x0 = bounds.x, y0 = bounds.y, cols = Math.ceil(bounds.w / step) + 1, rows = Math.ceil(((below?.bottom ?? bounds.y + bounds.h) - y0) / step) + 1, N = cols * rows
  const inside = new Uint8Array(N), fold = new Float32Array(N), crease = new Float32Array(N), ledge = new Float32Array(N).fill(-9), ledgeH = new Float32Array(N)
  const clump = new Float32Array(N).fill(-9), clumpH = new Float32Array(N), green = new Float32Array(N), steep = new Float32Array(N)
  const nL = new Float32Array(N), nC = new Float32Array(N), wantL = new Float32Array(N), wantC = new Float32Array(N)
  const rad = spanDeg() * Math.PI / 180 / Math.max(1, bounds.w), fallback = FALLBACK_M[plane], cover = new Float32Array(5)
  const line = easedCrest(spec, (i) => x0 + i * step, cols), last = crestY.length - 1
  // The warp (a band twice the folds') on a coarser lattice, between its nodes bilinear: it moves smoothly.
  const warp = warpOf(cols, rows, (i, j, out) => {
    const x = x0 + i * step, y = y0 + j * step, k = Math.min(last, Math.max(0, Math.floor((x - bounds.x) / texel)))
    const v = clamp01((y - crestY[k]) / Math.max(1, footY[k] - crestY[k]))
    const m = below && y > below.top ? below.metres(x, Math.min(below.bottom, y)) : metresAt(spec.metres, bounds, x, v, fallback)
    const cF = STATED[plane].fold * FOLD_M / m, wb = warpBand(2 * cF), d = y - FOLLOW * (1 - v) * line[Math.min(cols - 1, i)]
    out[0] = WARP * cF * bandNoise(seed + 11, x, d, wb); out[1] = WARP * cF * bandNoise(seed + 13, x, d, wb)
  })
  for (let i = 0; i < cols; i++) {
    const x = x0 + i * step, k = Math.min(last, Math.max(0, Math.floor((x - bounds.x) / texel))), crest = crestY[k], foot = footY[k], tall = Math.max(1, foot - crest)
    // How face-on the ground is down this column: the ground's distance grows slowly up a slope square to the eye, fast
    // over a plain seen at a graze (`m` is the distance times the angle of a px; its change down the column is the depth's).
    for (let j = 0; j < rows; j++) {
      const y = y0 + j * step
      const under = below && y > below.top
      if (y < crest - 2 || (y > foot + 2 && !under)) continue
      const n = j * cols + i
      inside[n] = 1
      const v = clamp01((y - crest) / tall), m = under ? below.metres(x, y) : metresAt(spec.metres, bounds, x, v, fallback)
      let face = 0.6
      if (under) face = PLAIN[0] + (PLAIN[1] - PLAIN[0]) * below.steep(x, y)
      else if (spec.metres && plane !== 'back') {
        const dv = 0.08, a = metresAt(spec.metres, bounds, x, Math.max(0, v - dv), fallback), b = metresAt(spec.metres, bounds, x, Math.min(1, v + dv), fallback)
        const fall = Math.abs(a - b) / Math.max(1e-3, (Math.min(1, v + dv) - Math.max(0, v - dv)) * tall)
        // Under the face's last measured point the model holds its distance (`faceAtY`): no depth to read, so a middling slope.
        face = Math.abs(a - b) < 1e-4 * m ? HELD : Math.min(1, m * rad / fall)
      }
      const st = clamp01((face - PLAIN[0]) / (PLAIN[1] - PLAIN[0]))
      steep[n] = st
      spec.cover(x, y, cover)
      const rock = cover[0], scrub = cover[1], g = cover[2], open = cover[3] * (1 - cover[4])
      green[n] = g
      // The contour runs with the crest above it; the forms are laid along it and across it.
      const d = y - FOLLOW * (1 - v) * line[i]
      const cF = STATED[plane].fold * FOLD_M / m, cL = STATED[plane].ledge * LEDGE_M / m, cC = CLUMP_M / m
      const X = x + warp.at(i, j, 0), Y = d + warp.at(i, j, 1)
      // The folds: creases where the noise crosses its mean (|n| is a V there), rounded between; long down the fall line.
      const fb = foldBand(cF), nf = bandNoise(seed + 17, X, Y, fb, 1, FOLD_LONG)
      const amp = share.fold * fb.held * smooth01(BIG.fold, BIG.fold / 2, cF) * (0.25 + 0.75 * st) * (0.35 + 0.65 * open), an = Math.abs(nf)
      fold[n] = FOLD_HIGH * cF * amp * (an ** 0.7 - 0.6)
      crease[n] = amp * Math.max(0, 1 - an / CREASE)
      // The ledges where rock breaks out: more where the land is dry and steep, none in a field or a cleared yard.
      const wl = share.ledge * clamp01(0.02 + 0.45 * rock + 0.18 * arid * st) * (0.15 + 0.85 * st) * open * (1 - cover[4])
      if (wl > 0.004) {
        const lb = ledgeBand(cL)
        const held = lb.held * smooth01(BIG.ledge, BIG.ledge / 2, cL)
        if (held > 0.05) { nL[n] = bandNoise(seed + 23, X, Y, lb, LEDGE_LONG, 1); wantL[n] = wl; ledgeH[n] = LEDGE_HIGH * cL * held }
      }
      // The clumps of scrub, greener and fuller where the land is green.
      const wc = share.clump * clamp01(0.42 * scrub * (0.35 + 0.65 * g) + 0.02 * g) * (1 - 0.8 * arid) * open * (1 - cover[4])
      if (wc > 0.004) {
        const cb = clumpBand(cC)
        const held = cb.held * smooth01(BIG.clump, BIG.clump / 2, cC)
        if (held > 0.05) { nC[n] = bandNoise(seed + 29, X, Y, cb, CLUMP_WIDE, 1); wantC[n] = wc * Math.min(1, 2 * held); clumpH[n] = CLUMP_HIGH * cC * held }
      }
    }
  }
  signed(nL, wantL, ledge, inside, cols, rows, step)
  signed(nC, wantC, clump, inside, cols, rows, step)
  return { x0, y0, cols, rows, step, inside, fold, crease, ledge, ledgeH, clump, clumpH, green, steep }
}

/**
 * A field cut at the level that leaves the share `want` of the ground over it (by its own spread), as a signed distance
 * (css px) to that edge: the field's excess over its gradient.
 */
function signed(nf: Float32Array, want: Float32Array, out: Float32Array, inside: Uint8Array, cols: number, rows: number, step: number) {
  let sum = 0, count = 0
  for (let n = 0; n < nf.length; n++) if (want[n] > 0) { sum += nf[n] * nf[n]; count++ }
  if (!count) return
  const sd = Math.sqrt(sum / count)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const n = j * cols + i
    if (!inside[n] || want[n] <= 0) continue
    const l = i ? n - 1 : n, r = i < cols - 1 ? n + 1 : n, u = j ? n - cols : n, d = j < rows - 1 ? n + cols : n
    const gx = (nf[r] - nf[l]) / ((r - l) * step || 1), gy = (nf[d] - nf[u]) / (((d - u) / cols) * step || 1)
    const grad = Math.max(0.02 * sd, Math.hypot(gx, gy))
    out[n] = (nf[n] - quantile(1 - want[n], sd)) / grad
  }
}
