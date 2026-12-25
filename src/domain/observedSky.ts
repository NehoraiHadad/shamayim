import { modelsSky, type ModelsBase } from './modelsMap'
import { smoothstep } from './smoothstep'

/*
 * The observed sky by place (plan `docs/plans/sky-now.md`, B): the Meteosat cloud map round the place (`/v1/sky-now`),
 * as cover per layer over the 160 km box at any minute shown, moved and trusted by the replay of 35 dates
 * (`research/verification/README.md`, "Observed cloud map by direction"). Where the map does not speak (outside its
 * box, a cell without data, an old map) the model's own layer cover stands. Pure.
 */

/** The map as the app holds it: the newest slot of `/v1/sky-now` and its measured motion. */
export interface SkyMap {
  /** The slot, UTC epoch ms. */
  slot: number
  /** Cells a side, row-major, north row first; `kmPerCell` apart. */
  size: number
  kmPerCell: number
  /** Km east and north from the box centre to the place. */
  offsetKm: { east: number; north: number }
  /** One character a cell, as the Worker sends it: '.' clear, 'l' 'm' 'h' cloud by its top, 'c' cloud of unknown top, '?' no data. */
  cells: string
  /** km/h towards the east and the north, as measured (never scaled); null when it could not be measured. */
  motion: { vx: number; vy: number } | null
  /** The sun's altitude (degrees) at a UTC minute, at the place. */
  sunAt: (ms: number) => number
}

export interface SkyCovers { low: number; mid: number; high: number }
/** Layer covers and the total (union), 0–1. */
export interface SkyCoversTotal extends SkyCovers { total: number }

/** The map at a minute: covers by place, and as seen from the place. */
export interface SkyAt {
  /** Nodes a side of the grids, `stepKm` apart, centred on the place (row-major, north row first). */
  n: number
  stepKm: number
  /** Cover (0–1) at each node, the map blended with the model by its trust; the model beyond the map. */
  low: Float32Array
  mid: Float32Array
  high: Float32Array
  total: Float32Array
  /** The model's covers, which stand beyond the grids (with the models' map, its cover beyond the grid). */
  model: SkyCoversTotal
  /** The covers as seen from the place: the grids weighted by solid angle over the dome (`domeCover`). */
  dome: SkyCoversTotal
  /** 0–1: how much the map decides where it reaches. */
  trust: number
  /** Minutes from the slot to the minute shown. */
  ageMin: number
  /** Km east and north the map was moved by. */
  shiftKm: [number, number]
  /** Says which map, motion and minute these grids are of (for the cloud field's caches). */
  key: string
}

/** The observed map's grid as the Worker sends it (`/v1/sky-now`): the models' map takes the same nodes without one. */
export const SKY_GRID = { size: 64, kmPerCell: 2.5 } as const

/** The replay moved the map at three quarters of the measured speed. */
export const SPEED_FACTOR = 0.75
/** Under this sun (degrees, at the minute shown) the map is held still: the moved maps were worse in low sun and at night. */
export const MOVING_SUN = 14
/** Trust by the age of the newest slot (minutes): full until the first, then a straight line to none at `FADED_MIN`. */
export const FULL_TRUST_MIN = { moved: 105, stillDay: 30, stillNight: 75 } as const
export const FADED_MIN = 360
/** A minute this much before the slot already takes the map (clocks differ); earlier ones are the model's, as today. */
const BEFORE_SLOT_MIN = 15
/** The blur over the mask's 4–5 km pixels: a binomial kernel of 5 cells (σ = 1 cell, about 2 cells each side). */
const KERNEL = [1, 4, 6, 4, 1].map((w) => w / 16)
/** The map gives way to the model over its last cells, so its edge draws no line. */
const EDGE_CELLS = 3
/** The heights (km above the eye) the dome is weighted at: low, middle and high cloud, and the total (the replay's 2 km). */
export const DOME_HEIGHT_KM = { low: 1.5, mid: 4, high: 9, total: 2 } as const
/** At night a departure this big from the model (points of the dome cover) may be fog the mask misses or cold ground it
 *  takes for cloud (`observedCloud.ts` NIGHT_DOUBT): the map then says at most `NIGHT_CAP` points. */
const NIGHT_DOUBT = [70, 90] as const
const NIGHT_CAP = 40
/** A cell of unknown top as covers by layer: its clear share split by the model's own layer depths, to this union. */
const UNKNOWN_UNION = 0.98

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const line = (age: number, full: number) => clamp01((FADED_MIN - age) / (FADED_MIN - full))

/** 0–1 trust in the map by the age (minutes) of its slot at the minute shown; `moved` and `day` 0–1. */
export function mapTrust(ageMin: number, moved: number, day: number): number {
  if (ageMin < -BEFORE_SLOT_MIN) return 0
  const age = Math.max(0, ageMin)
  const still = day * line(age, FULL_TRUST_MIN.stillDay) + (1 - day) * line(age, FULL_TRUST_MIN.stillNight)
  return moved * line(age, FULL_TRUST_MIN.moved) + (1 - moved) * still
}

/** 0–1: how far the map is moved at a sun altitude (degrees at the minute shown); smoothed over 2° so a scrub never jumps. */
export const movingWeight = (sun: number) => smoothstep(MOVING_SUN - 1, MOVING_SUN + 1, sun)
/** 0–1: day for the still map's trust (the replay's day and night sets). */
const dayWeight = (sun: number) => smoothstep(-2, 2, sun)
/** The mask sees best with the sun well up (`observeCloud.ts`). */
const daylight = (sun: number) => smoothstep(7, 14, sun)

/** The covers (0–1) of a fully cloudy cell whose top was not read, from the model's layer covers. */
export function unknownSplit(model: SkyCovers): SkyCovers {
  const logs = [model.low, model.mid, model.high].map((c) => Math.log1p(-Math.min(0.999, clamp01(c))))
  const sum = logs[0] + logs[1] + logs[2]
  // No model cloud to share by: thick cloud, split evenly between low and mid (as `layerCovers` does from a cover alone).
  const shares = sum < 0 ? logs.map((l) => l / sum) : [0.5, 0.5, 0]
  const target = Math.log1p(-UNKNOWN_UNION)
  const [low, mid, high] = shares.map((s) => -Math.expm1(target * s))
  return { low, mid, high }
}

interface Blurred {
  /** Blurred shares of the known cells: low, mid, high, unknown top, any cloud. */
  low: Float32Array
  mid: Float32Array
  high: Float32Array
  unknown: Float32Array
  total: Float32Array
  /** The blurred share of cells with data (0–1). */
  known: Float32Array
}

const blurredMaps = new WeakMap<SkyMap, Blurred>()

/** The map's cells as fractions: each layer's (and any cloud's) share, blurred over about 2 cells; '?' cells weigh nothing. */
export function blurMap(map: SkyMap): Blurred {
  const cached = blurredMaps.get(map)
  if (cached) return cached
  const n = map.size
  const fields = { low: 'l', mid: 'm', high: 'h', unknown: 'c' } as const
  const known = new Float32Array(n * n)
  const raw = { low: new Float32Array(n * n), mid: new Float32Array(n * n), high: new Float32Array(n * n),
    unknown: new Float32Array(n * n), total: new Float32Array(n * n) }
  for (let k = 0; k < n * n; k++) {
    const c = map.cells[k]
    if (c === '?') continue
    known[k] = 1
    for (const name of ['low', 'mid', 'high', 'unknown'] as const) if (c === fields[name]) { raw[name][k] = 1; raw.total[k] = 1 }
  }
  const blur = (v: Float32Array) => separable(separable(v, n, 1), n, n)
  const weight = blur(known)
  const share = (v: Float32Array) => {
    // Normalised: a cell next to missing data is the share of the cells that were read.
    const b = blur(v)
    for (let k = 0; k < n * n; k++) b[k] = weight[k] > 1e-6 ? b[k] / weight[k] : 0
    return b
  }
  const result: Blurred = { low: share(raw.low), mid: share(raw.mid), high: share(raw.high), unknown: share(raw.unknown),
    total: share(raw.total), known: weight }
  blurredMaps.set(map, result)
  return result
}

/** One pass of the kernel along rows (`stride` 1) or columns (`stride` n), the field held at its edge. */
function separable(v: Float32Array, n: number, stride: number): Float32Array {
  const out = new Float32Array(n * n)
  const half = (KERNEL.length - 1) / 2
  for (let k = 0; k < n * n; k++) {
    const along = stride === 1 ? k % n : Math.floor(k / n)
    let sum = 0
    for (let t = -half; t <= half; t++) {
      const at = Math.min(n - 1, Math.max(0, along + t))
      sum += KERNEL[t + half] * v[k + (at - along) * stride]
    }
    out[k] = sum
  }
  return out
}

/** Solid angle (sr) of the plane rectangle [x1, x2] × [y1, y2] (km) at height h (km), seen from the origin. */
export function rectangleSolidAngle(x1: number, x2: number, y1: number, y2: number, h: number): number {
  const corner = (x: number, y: number) => Math.atan((x * y) / (h * Math.sqrt(h * h + x * x + y * y)))
  return corner(x2, y2) - corner(x1, y2) - corner(x2, y1) + corner(x1, y1)
}

/** Solid angle (sr) of the ring d1..d2 (km) of a layer at height h (km): 2π (h/√(h²+d1²) − h/√(h²+d2²)). */
export const ringSolidAngle = (d1: number, d2: number, h: number) =>
  2 * Math.PI * (h / Math.hypot(h, d1) - h / Math.hypot(h, d2))

const domeWeights = new Map<string, Float32Array>()

/** Each node's solid angle (sr) for a layer at `h` km: the exact rectangle of its cell. */
function weightsOf(n: number, step: number, h: number): Float32Array {
  const key = `${n}:${step}:${h}`
  let w = domeWeights.get(key)
  if (!w) {
    w = new Float32Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i - n / 2) * step, y = (n / 2 - j - 1) * step
      w[j * n + i] = rectangleSolidAngle(x, x + step, y, y + step, h)
    }
    domeWeights.set(key, w)
  }
  return w
}

/**
 * The cover (0–1) of a layer at `h` km as seen from the place: every node's cover weighted by its solid angle, the
 * rest of the dome (beyond the grid, all directions) at `beyond`.
 */
export function domeCover(values: Float32Array, n: number, step: number, h: number, beyond: number): number {
  const w = weightsOf(n, step, h)
  let sum = 0, omega = 0
  for (let k = 0; k < n * n; k++) { sum += w[k] * values[k]; omega += w[k] }
  return (sum + (2 * Math.PI - omega) * beyond) / (2 * Math.PI)
}

/** Bilinear read of a blurred field: the four cells round the point (`a` `b` above, `c` `d` below) and its shares. */
function bilinear(v: Float32Array, a: number, b: number, c: number, d: number, fu: number, fw: number): number {
  const top = v[a] + (v[b] - v[a]) * fu
  const bottom = v[c] + (v[d] - v[c]) * fu
  return top + (bottom - top) * fw
}

/** Where fractional cells `at(i)` read a field along one axis: the cell before, the one after (held at the edge), the share. */
function reads(n: number, at: (i: number) => number) {
  const pos = new Float64Array(n), before = new Int32Array(n), after = new Int32Array(n), share = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    pos[i] = at(i)
    before[i] = Math.max(0, Math.min(n - 1, Math.floor(pos[i])))
    after[i] = Math.min(n - 1, before[i] + 1)
    share[i] = clamp01(pos[i] - before[i])
  }
  return { pos, before, after, share }
}

/**
 * The observed sky at a minute (`atMs`, UTC), from the map and the model's covers at that minute. Null when the map has
 * nothing to say then: a minute well before its slot (the past is the model's), or one it has faded out by; with the
 * models' map, that map alone then.
 * - Moved by the measured motion at 0.75 of its speed, by day only; held still with the sun under 14° at the minute.
 * - Trusted by its age: moved, full until 105 min; still, by day until 30, at night until 75; none at 360.
 * - At night a departure from the model beyond 70–90 points of the dome cover is held to 40 points.
 * - With the models' map (`base`, `modelsMap.ts`, on the same nodes), the map fades into it rather than into the one
 *   model cover, and it stands alone once the map has faded out.
 */
export function skyAt(map: SkyMap, atMs: number, model: SkyCoversTotal, base?: ModelsBase | null): SkyAt | null {
  return observedAt(map, atMs, model, base, true)
}

/** The covers of `skyAt` as seen from the place alone, for the many minutes whose grids are never drawn. */
export function skyDomeAt(map: SkyMap, atMs: number, model: SkyCoversTotal, base?: ModelsBase | null): SkyCoversTotal | null {
  return observedAt(map, atMs, model, base, false)?.dome ?? null
}

/** The four grids `skyDomeAt` reads its covers from, kept between its calls. */
let scratch: { low: Float32Array; mid: Float32Array; high: Float32Array; total: Float32Array } | null = null
const grids = (cells: number) => ({ low: new Float32Array(cells), mid: new Float32Array(cells), high: new Float32Array(cells),
  total: new Float32Array(cells) })

/** `drawn`: with the grids handed over to the model by the trust; without, only the covers seen from the place stand. */
function observedAt(map: SkyMap, atMs: number, model: SkyCoversTotal, base: ModelsBase | null | undefined, drawn: boolean): SkyAt | null {
  const ageMin = (atMs - map.slot) / 60_000
  const sun = map.sunAt(atMs)
  const moved = map.motion ? movingWeight(sun) : 0
  const baseTrust = mapTrust(ageMin, moved, dayWeight(sun))
  const n = map.size, step = map.kmPerCell
  if (base && (base.n !== n || base.stepKm !== step)) base = null
  if (baseTrust <= 0) return base ? modelsSky(base) : null
  const blurred = blurMap(map)
  const hours = Math.max(0, ageMin) / 60
  const shiftKm: [number, number] = map.motion
    ? [SPEED_FACTOR * map.motion.vx * hours * moved, SPEED_FACTOR * map.motion.vy * hours * moved] : [0, 0]
  const split = unknownSplit(model)
  if (!drawn && scratch?.low.length !== n * n) scratch = grids(n * n)
  const raw = drawn ? grids(n * n) : scratch!
  // The node, east and north of the place; where its cloud was at the slot, in the box's cells: a column has one `u`, a
  // row one `w`, so each is worked out once (a day's schedule reads the map some hundred times).
  const cols = reads(n, (i) => ((i + 0.5 - n / 2) * step + map.offsetKm.east - shiftKm[0]) / step + n / 2 - 0.5)
  const rows = reads(n, (j) => n / 2 - 0.5 - ((n / 2 - j - 0.5) * step + map.offsetKm.north - shiftKm[1]) / step)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i
    const u = cols.pos[i], w = rows.pos[j], fu = cols.share[i], fw = rows.share[j]
    const above = rows.before[j] * n, below = rows.after[j] * n
    const a = above + cols.before[i], b = above + cols.after[i], c = below + cols.before[i], d = below + cols.after[i]
    const edge = Math.min(u + 0.5, n - 0.5 - u, w + 0.5, n - 0.5 - w)
    const weight = edge <= 0 ? 0 : clamp01(edge / EDGE_CELLS) * clamp01(bilinear(blurred.known, a, b, c, d, fu, fw))
    const unknown = weight ? bilinear(blurred.unknown, a, b, c, d, fu, fw) : 0
    // Layer by layer in full: a loop over their names cost as much as the reads.
    const low = weight ? Math.min(1, bilinear(blurred.low, a, b, c, d, fu, fw) + unknown * split.low) : 0
    const mid = weight ? Math.min(1, bilinear(blurred.mid, a, b, c, d, fu, fw) + unknown * split.mid) : 0
    const high = weight ? Math.min(1, bilinear(blurred.high, a, b, c, d, fu, fw) + unknown * split.high) : 0
    const mLow = base ? base.low[k] : model.low, mMid = base ? base.mid[k] : model.mid, mHigh = base ? base.high[k] : model.high
    raw.low[k] = mLow + (low - mLow) * weight
    raw.mid[k] = mMid + (mid - mMid) * weight
    raw.high[k] = mHigh + (high - mHigh) * weight
    const seenTotal = weight ? bilinear(blurred.total, a, b, c, d, fu, fw) : 0
    const m = base ? base.total[k] : model.total
    raw.total[k] = m + (seenTotal - m) * weight
  }
  // Where the map does not speak, the models' map stands (its cover beyond the grid), else the one model cover.
  const beyond = base ? base.outside : model
  const under = base ? base.dome : model
  const rawDome: SkyCoversTotal = {
    low: domeCover(raw.low, n, step, DOME_HEIGHT_KM.low, beyond.low),
    mid: domeCover(raw.mid, n, step, DOME_HEIGHT_KM.mid, beyond.mid),
    high: domeCover(raw.high, n, step, DOME_HEIGHT_KM.high, beyond.high),
    total: domeCover(raw.total, n, step, DOME_HEIGHT_KM.total, beyond.total),
  }
  // Every node is the model plus the map's departure times the trust, so the dome is too: the night cap scales it once.
  const error = 100 * Math.abs(rawDome.total - under.total)
  const doubt = (1 - daylight(map.sunAt(map.slot))) * smoothstep(...NIGHT_DOUBT, error)
  const trust = baseTrust + (Math.min(baseTrust, NIGHT_CAP / Math.max(error, 1e-9)) - baseTrust) * doubt
  // The hand-over: w · observed + (1 − w) · models' map, node by node (the one model cover without that map).
  const blend = (v: Float32Array, layer: keyof SkyCoversTotal) => {
    if (drawn && trust < 1) {
      if (base) { const b = base[layer]; for (let k = 0; k < v.length; k++) v[k] = b[k] + (v[k] - b[k]) * trust }
      else { const m = model[layer]; for (let k = 0; k < v.length; k++) v[k] = m + (v[k] - m) * trust }
    }
    return v
  }
  const dome = (name: keyof SkyCoversTotal) => clamp01(under[name] + (rawDome[name] - under[name]) * trust)
  const round = (v: number) => Math.round(v * 1e4) / 1e4
  return {
    n, stepKm: step,
    low: blend(raw.low, 'low'), mid: blend(raw.mid, 'mid'), high: blend(raw.high, 'high'),
    total: blend(raw.total, 'total'),
    model: beyond, trust, ageMin, shiftKm,
    dome: { low: dome('low'), mid: dome('mid'), high: dome('high'), total: dome('total') },
    key: `${map.slot}:${map.offsetKm.east},${map.offsetKm.north}:${map.motion ? `${map.motion.vx},${map.motion.vy}` : '-'}:${atMs}:`
      + [model.low, model.mid, model.high, model.total].map(round).join(',') + (base ? `:${base.key}` : ''),
  }
}
