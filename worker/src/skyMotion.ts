/**
 * How the cloud in a place's box moved over the last half hour: the shift that best lays one slot's cloud onto the
 * next one's, as the app's radar nowcast measures rain (`src/domain/rainNowcast.ts` `motionBetween`, ported here so the
 * Worker does not import from the app). Measured only; the Worker never moves the map (the replay decides how).
 */
import { BOX_CELLS, KM_PER_CELL } from './sky'

/** Cloud moving faster than this is not looked for (25 km in a 15-minute step: 10 cells). */
const MAX_KMH = 100
/** Fewer cloudy cells than this (in either slot) give no motion: one small patch can match anywhere. */
export const MIN_CLOUD_CELLS = 40
/** Above this share of the box cloudy in both slots there are too few edges to see a shift. */
const MAX_CLOUD_SHARE = 0.9
/** The best shift must lay at least this share of the cloud onto cloud. */
const MIN_MATCH = 0.3

export interface PairMotion {
  /** Cells per minute, east and south. */
  dx: number
  dy: number
  /** Cloudy cells in the smaller of the two slots. */
  cells: number
}

export interface SkyMotion {
  /** km/h towards the east and the north. */
  vx: number
  vy: number
  /** Cloudy cells it rests on: the fewest in any slot used. */
  cells: number
  /** How many 15-minute pairs it comes from (1 or 2). */
  pairs: number
  /** The difference between the two pairs' vectors, km/h; null with one pair. */
  agreeKmh: number | null
}

const isCloud = (c: string) => c === 'l' || c === 'm' || c === 'h' || c === 'c'

/**
 * A box's cloud as bit rows: row y's cells 0–31 in word 2y, 32–63 in word 2y + 1, so one shift is counted with a few
 * word operations a row instead of one a cloudy cell (about 60 times faster on a cloudy box).
 */
function cloudRows(box: string, n: number): { rows: Uint32Array; count: number } {
  const rows = new Uint32Array(2 * n)
  let count = 0
  for (let k = 0; k < n * n; k++) {
    if (!isCloud(box[k])) continue
    const x = k % n
    rows[2 * Math.floor(k / n) + (x >> 5)] |= 1 << (x & 31)
    count++
  }
  return { rows, count }
}

function bits(v: number): number {
  v -= (v >>> 1) & 0x55555555
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

/** Cloudy cells of `a` that land on cloud in `b` when `a` moves `dx` cells east and `dy` south (|dx| < 32). */
function overlap(a: Uint32Array, b: Uint32Array, n: number, dx: number, dy: number): number {
  let sum = 0
  for (let y = Math.max(0, -dy); y < Math.min(n, n - dy); y++) {
    let w0 = a[2 * y], w1 = a[2 * y + 1]
    if (dx > 0) { w1 = (w1 << dx) | (w0 >>> (32 - dx)); w0 <<= dx }
    else if (dx < 0) { w0 = (w0 >>> -dx) | (w1 << (32 + dx)); w1 >>>= -dx }
    const t = 2 * (y + dy)
    sum += bits(w0 & b[t]) + bits(w1 & b[t + 1])
  }
  return sum
}

/** The vertex of the parabola through three scores, as an offset from the middle one (−0.5 … 0.5). */
function peak(before: number, at: number, after: number): number {
  const curve = before - 2 * at + after
  return curve < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * curve))) : 0
}

/** The shift between two boxes `minutes` apart, refined between cells by a parabola; null when it cannot be measured. */
export function pairMotion(older: string, newer: string, minutes: number, n = BOX_CELLS): PairMotion | null {
  if (n > 64) throw new Error('A box is at most 64 cells a side')
  const a = cloudRows(older, n), b = cloudRows(newer, n)
  const cells = Math.min(a.count, b.count)
  if (minutes <= 0 || cells < MIN_CLOUD_CELLS || cells > MAX_CLOUD_SHARE * n * n) return null
  const reach = Math.min(31, Math.ceil((MAX_KMH * minutes) / 60 / KM_PER_CELL))
  const side = 2 * reach + 1
  const scores = new Int32Array(side * side)
  let best = { score: -1, dx: 0, dy: 0 }
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const score = overlap(a.rows, b.rows, n, dx, dy)
      scores[(dy + reach) * side + dx + reach] = score
      const closer = dx * dx + dy * dy < best.dx * best.dx + best.dy * best.dy
      if (score > best.score || (score === best.score && closer)) best = { score, dx, dy }
    }
  if (best.score / cells < MIN_MATCH) return null
  const at = (dx: number, dy: number) =>
    Math.abs(dx) <= reach && Math.abs(dy) <= reach ? scores[(dy + reach) * side + dx + reach] : best.score
  const fx = peak(at(best.dx - 1, best.dy), best.score, at(best.dx + 1, best.dy))
  const fy = peak(at(best.dx, best.dy - 1), best.score, at(best.dx, best.dy + 1))
  return { dx: (best.dx + fx) / minutes, dy: (best.dy + fy) / minutes, cells }
}

const kmh = (cellsPerMinute: number) => cellsPerMinute * KM_PER_CELL * 60
const round1 = (v: number) => Math.round(v * 10) / 10

/**
 * The cloud's motion from three boxes 15 minutes apart, newest first (null for a slot that could not be read): the
 * mean of the two pairs' shifts, or the one pair there is. Null when no pair can be measured.
 */
export function skyMotion(boxes: readonly (string | null)[], stepMinutes = 15): SkyMotion | null {
  const pairs: PairMotion[] = []
  for (let k = 0; k + 1 < boxes.length; k++) {
    const newer = boxes[k], older = boxes[k + 1]
    if (!newer || !older) continue
    const pair = pairMotion(older, newer, stepMinutes)
    if (pair) pairs.push(pair)
  }
  if (!pairs.length) return null
  const dx = pairs.reduce((s, p) => s + p.dx, 0) / pairs.length
  const dy = pairs.reduce((s, p) => s + p.dy, 0) / pairs.length
  const agree = pairs.length > 1 ? Math.hypot(kmh(pairs[0].dx - pairs[1].dx), kmh(pairs[0].dy - pairs[1].dy)) : null
  return {
    vx: round1(kmh(dx)),
    vy: round1(-kmh(dy)),
    cells: Math.min(...pairs.map((p) => p.cells)),
    pairs: pairs.length,
    agreeKmh: agree === null ? null : round1(agree),
  }
}
