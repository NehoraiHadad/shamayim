/**
 * How the cloud in a place's box moved over the last half hour, measured on the mask (the shift that makes cloud and
 * clear agree best). Measured only; the Worker never moves the map: the app scales and fades it by the replay.
 */
import { BOX_CELLS, KM_PER_CELL } from './sky'

/** Cloud moving faster than this is not looked for (25 km in a 15-minute step: 10 cells). */
const MAX_KMH = 100
/** A box this nearly all clear (or all cloudy) has too few edges to see a shift (the replay's 3 %). */
const MIN_SHARE = 0.03
/** A shift is scored only where at least half the box still overlaps. */
const MIN_OVERLAP = 0.5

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
  /** Cloudy cells it rests on: the fewer of the two slots compared. */
  cells: number
  /** The time between the two slots compared: 30 minutes, or 15 when a slot in between is missing. */
  minutes: number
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

/** The cells that were read at all ('?' is no data), as bit rows like `cloudRows`. */
function knownRows(box: string, n: number): { rows: Uint32Array; count: number } {
  const rows = new Uint32Array(2 * n)
  let count = 0
  for (let k = 0; k < n * n; k++) {
    if (box[k] === '?') continue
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

/** A box's bit rows shifted `dx` cells east (|dx| < 32), one row's two words at a time. */
function shifted(w0: number, w1: number, dx: number): [number, number] {
  if (dx > 0) return [w0 << dx, (w1 << dx) | (w0 >>> (32 - dx))]
  if (dx < 0) return [(w0 >>> -dx) | (w1 << (32 + dx)), w1 >>> -dx]
  return [w0, w1]
}

/**
 * The shift between two boxes `minutes` apart that makes the most cells agree, cloud and clear alike, where both are
 * known and overlap (`research/verification/verify_sky_map.py` `agreement_motion`). Matching cloud alone
 * (`motionBetween`) is held still by big decks that barely change; counting clear cells too follows their edges. The
 * replay of 35 dates kept this, at three quarters of its speed, by day (README: "Observed cloud map by direction").
 * Whole cells only, as replayed. Null when the boxes are nearly all clear or all cloudy.
 */
export function agreementMotion(older: string, newer: string, minutes: number, n = BOX_CELLS): PairMotion | null {
  if (n > 64) throw new Error('A box is at most 64 cells a side')
  const a = cloudRows(older, n), b = cloudRows(newer, n)
  const av = knownRows(older, n), bv = knownRows(newer, n)
  const share = (a.count / Math.max(1, av.count) + b.count / Math.max(1, bv.count)) / 2
  if (minutes <= 0 || share < MIN_SHARE || share > 1 - MIN_SHARE) return null
  const reach = Math.min(31, Math.ceil((MAX_KMH * minutes) / 60 / KM_PER_CELL))
  // Reuse horizontal shifts for every vertical displacement. Keep dy first
  // when scoring so the chosen direction on exact ties remains unchanged.
  const stride = 2 * n
  const clouds = new Uint32Array((2 * reach + 1) * stride)
  const valid = new Uint32Array(clouds.length)
  for (let dx = -reach; dx <= reach; dx++) {
    for (let row = 0; row < stride; row += 2) {
      const i = (dx + reach) * stride + row
      const [c0, c1] = shifted(a.rows[row], a.rows[row + 1], dx)
      const [v0, v1] = shifted(av.rows[row], av.rows[row + 1], dx)
      clouds[i] = c0
      clouds[i + 1] = c1
      valid[i] = v0
      valid[i + 1] = v1
    }
  }
  let best = { miss: 2, dx: 0, dy: 0 }
  for (let dy = -reach; dy <= reach; dy++) {
    const start = 2 * Math.max(0, -dy), end = 2 * Math.min(n, n - dy)
    for (let dx = -reach; dx <= reach; dx++) {
      if ((n - Math.abs(dx)) * (n - Math.abs(dy)) < MIN_OVERLAP * n * n) continue
      const offset = (dx + reach) * stride
      let seen = 0, differ = 0
      for (let row = start; row < end; row++) {
        const t = row + 2 * dy
        const known = valid[offset + row] & bv.rows[t]
        seen += bits(known)
        differ += bits((clouds[offset + row] ^ b.rows[t]) & known)
      }
      if (seen < MIN_OVERLAP * n * n) continue
      const miss = differ / seen
      const closer = dx * dx + dy * dy < best.dx * best.dx + best.dy * best.dy
      if (miss < best.miss - 1e-9 || (Math.abs(miss - best.miss) <= 1e-9 && closer)) best = { miss, dx, dy }
    }
  }
  if (best.miss > 1) return null
  return { dx: best.dx / minutes, dy: best.dy / minutes, cells: Math.min(a.count, b.count) }
}

const kmh = (cellsPerMinute: number) => cellsPerMinute * KM_PER_CELL * 60
const round1 = (v: number) => Math.round(v * 10) / 10 + 0

/**
 * The cloud's motion from three boxes 15 minutes apart, newest first (null for a slot that could not be read): the
 * agreement shift from the oldest box read to the newest, over 30 minutes when all three were read (as replayed), else
 * over the one 15-minute pair there is. Null when it cannot be measured. Measured speed: the app scales and fades it.
 */
export function skyMotion(boxes: readonly (string | null)[], stepMinutes = 15): SkyMotion | null {
  const newest = boxes[0]
  if (!newest) return null
  const k = boxes[2] ? 2 : boxes[1] ? 1 : 0
  if (!k) return null
  const pair = agreementMotion(boxes[k]!, newest, k * stepMinutes)
  if (!pair) return null
  return { vx: round1(kmh(pair.dx)), vy: round1(-kmh(pair.dy)), cells: pair.cells, minutes: k * stepMinutes }
}
