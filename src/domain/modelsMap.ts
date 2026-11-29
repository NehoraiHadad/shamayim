import { blendNumber, CLOUD_ICON_WEIGHT } from './blend'
import { bracketAt } from './bracket'
import { domeCover, DOME_HEIGHT_KM, type SkyAt, type SkyCoversTotal } from './observedSky'
import type { LocalTime } from './types'

/*
 * The day ahead by place (plan `docs/plans/sky-now.md`, B2): the models' own layer covers on a ring of points round
 * the place (`/v1/sky-ahead`), as departures from the place. The app's corrected cover at the place stands; the ring
 * only says where there is more or less cloud than there:
 *
 *   cover(x, y) = clamp(appCover + w · (ring(x, y) − ring(place)))
 *
 * `ring` is the models blended as the app blends cloud (`CLOUD_ICON_WEIGHT`), between hours linearly, between points
 * bilinearly in polar coordinates round the ring's centre, held at the 50 km ring beyond it. So the near-term fit, the
 * IMS blend and the rest stay valid at the place, and the map adds only where the cloud is. Pure.
 */

export type AheadLayer = 'total' | 'low' | 'mid' | 'high'
export const AHEAD_LAYERS: readonly AheadLayer[] = ['total', 'low', 'mid', 'high']
type Rows = readonly (readonly (number | null)[])[]

/** `/v1/sky-ahead` as the app holds it. */
export interface SkyAhead {
  /** The grid point the ring is centred on. */
  centre: { lat: number; lon: number }
  /** Km east and north from the ring's centre to the place. */
  offsetKm: { east: number; north: number }
  /** The rings' distances (km), each with `directions` points, north first and clockwise. */
  ringKm: readonly number[]
  directions: number
  /** The place's wall-clock hours. */
  times: readonly LocalTime[]
  /** Per model and layer, a row a point (centre first, then ring by ring), a value (%) an hour. */
  icon: Record<AheadLayer, Rows>
  ecmwf: Record<AheadLayer, Rows>
  /** Says which answer this is (a hash of its content), for the cloud field's caches. */
  id: string
}

/** How much of the ring's departure is added: all of it, until the replay says otherwise. */
export const DEPARTURE_WEIGHT = 1
/** The cloud blend the app uses inside the calibrated region (the route serves only there). */
const ICON_WEIGHT = CLOUD_ICON_WEIGHT

/** The models' map at a minute, on the same nodes as the observed map: grids of cover (0–1) and the cover beyond. */
export interface ModelsBase {
  n: number
  stepKm: number
  low: Float32Array
  mid: Float32Array
  high: Float32Array
  total: Float32Array
  /** Beyond the grid: the place's cover moved by the 50 km ring's mean departure. */
  outside: SkyCoversTotal
  /** The grids as seen from the place (`domeCover`). */
  dome: SkyCoversTotal
  key: string
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** The ring's points, km east and north of its centre: the centre, then each ring north first and clockwise. */
export function ringOffsets(ahead: Pick<SkyAhead, 'ringKm' | 'directions'>): [number, number][] {
  const out: [number, number][] = [[0, 0]]
  for (const km of ahead.ringKm) for (let d = 0; d < ahead.directions; d++) {
    const bearing = (2 * Math.PI * d) / ahead.directions
    out.push([km * Math.sin(bearing), km * Math.cos(bearing)])
  }
  return out
}

/** Up to four points and their weights for a point (x, y) km from the ring's centre, bilinear in (radius, bearing). */
export function polarWeights(ahead: Pick<SkyAhead, 'ringKm' | 'directions'>, x: number, y: number): [number, number][] {
  const { ringKm, directions } = ahead
  const r = Math.hypot(x, y)
  const sector = (2 * Math.PI) / directions
  const bearing = ((Math.atan2(x, y) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
  const d0 = Math.floor(bearing / sector) % directions, d1 = (d0 + 1) % directions
  const s = bearing / sector - Math.floor(bearing / sector)
  const at = (ring: number, d: number) => 1 + ring * directions + d
  const around = (ring: number, w: number): [number, number][] => [[at(ring, d0), w * (1 - s)], [at(ring, d1), w * s]]
  if (r >= ringKm[ringKm.length - 1]) return around(ringKm.length - 1, 1)
  if (r < ringKm[0]) {
    const t = r / ringKm[0]
    return [[0, 1 - t], ...around(0, t)]
  }
  let ring = 0
  while (r >= ringKm[ring + 1]) ring++
  const t = (r - ringKm[ring]) / (ringKm[ring + 1] - ringKm[ring])
  return [...around(ring, 1 - t), ...around(ring + 1, t)]
}

/** Per node, four (point, weight) pairs, for a grid centred on the place; kept per geometry. */
interface NodeWeights { index: Uint8Array; weight: Float32Array; place: [number, number][] }
const nodeWeights = new Map<string, NodeWeights>()

function weightsFor(ahead: SkyAhead, n: number, step: number): NodeWeights {
  const key = `${ahead.ringKm.join(',')}:${ahead.directions}:${ahead.offsetKm.east},${ahead.offsetKm.north}:${n}:${step}`
  let found = nodeWeights.get(key)
  if (!found) {
    const index = new Uint8Array(n * n * 4), weight = new Float32Array(n * n * 4)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      // The node, east and north of the place (as `skyAt` lays them), from the ring's centre.
      const x = (i + 0.5 - n / 2) * step + ahead.offsetKm.east, y = (n / 2 - j - 0.5) * step + ahead.offsetKm.north
      polarWeights(ahead, x, y).forEach(([p, w], slot) => {
        index[(j * n + i) * 4 + slot] = p
        weight[(j * n + i) * 4 + slot] = w
      })
    }
    found = { index, weight, place: polarWeights(ahead, ahead.offsetKm.east, ahead.offsetKm.north) }
    if (nodeWeights.size > 16) nodeWeights.delete(nodeWeights.keys().next().value!)
    nodeWeights.set(key, found)
  }
  return found
}

/**
 * Each point's blended cover (0–1) of a layer at a minute: the two hours around it, each model's own, then blended.
 * A point with neither model takes the centre's value (no departure); null when the centre has none.
 */
function pointsAt(ahead: SkyAhead, layer: AheadLayer, i0: number, i1: number, f: number): Float64Array | null {
  const count = ahead.icon[layer].length
  const out = new Float64Array(count)
  const read = (rows: Rows, p: number) => {
    const a = rows[p]?.[i0] ?? null, b = rows[p]?.[i1] ?? null
    return a === null ? b : b === null ? a : a + (b - a) * f
  }
  for (let p = 0; p < count; p++) {
    const v = blendNumber({ icon: read(ahead.icon[layer], p), ecmwf: read(ahead.ecmwf[layer], p) }, ICON_WEIGHT)
    if (v === null && p === 0) return null
    out[p] = v === null ? out[0] : v / 100
  }
  return out
}

/** The ring's departures (0–1) from the place at a minute, on an n × n grid `step` km apart; null outside its hours. */
export function departuresAt(ahead: SkyAhead, at: LocalTime, n: number, step: number):
  (Record<AheadLayer, Float32Array> & { outside: Record<AheadLayer, number> }) | null {
  const times = ahead.times
  if (!times.length || at < times[0] || at > times[times.length - 1]) return null
  const { before, after, fraction } = bracketAt(times.map((time, index) => ({ time, index })), at)
  if (!before) return null
  const i0 = before.index, i1 = after?.index ?? i0
  const { index, weight, place } = weightsFor(ahead, n, step)
  const outerFrom = 1 + (ahead.ringKm.length - 1) * ahead.directions
  const out = {} as Record<AheadLayer, Float32Array> & { outside: Record<AheadLayer, number> }
  out.outside = {} as Record<AheadLayer, number>
  for (const layer of AHEAD_LAYERS) {
    const points = pointsAt(ahead, layer, i0, i1, fraction)
    if (!points) return null
    let here = 0
    for (const [p, w] of place) here += w * points[p]
    const grid = new Float32Array(n * n)
    for (let k = 0; k < n * n; k++) {
      const s = k * 4
      grid[k] = weight[s] * points[index[s]] + weight[s + 1] * points[index[s + 1]] + weight[s + 2] * points[index[s + 2]]
        + weight[s + 3] * points[index[s + 3]] - here
    }
    let outer = 0
    for (let d = 0; d < ahead.directions; d++) outer += points[outerFrom + d]
    out[layer] = grid
    out.outside[layer] = outer / ahead.directions - here
  }
  return out
}

/**
 * The models' map at a minute: the app's covers at the place (`model`, 0–1) moved by the ring's departures, on the
 * observed map's nodes (`n` a side, `step` km). Null outside the ring's hours.
 */
export function modelsBaseAt(ahead: SkyAhead, at: LocalTime, model: SkyCoversTotal, n: number, step: number,
  w = DEPARTURE_WEIGHT): ModelsBase | null {
  // The card asks for the same hours every minute: those are kept (about 2 days of them, 64 kB each).
  let kept = memo.get(ahead)
  if (!kept) memo.set(ahead, kept = new Map())
  const key = `${at}|${n}|${step}|${w}|${model.low}|${model.mid}|${model.high}|${model.total}`
  if (kept.has(key)) return kept.get(key)!
  const base = computeBase(ahead, at, model, n, step, w)
  if (kept.size >= MEMO_SIZE) kept.delete(kept.keys().next().value!)
  kept.set(key, base)
  return base
}

const MEMO_SIZE = 56
const memo = new WeakMap<SkyAhead, Map<string, ModelsBase | null>>()

function computeBase(ahead: SkyAhead, at: LocalTime, model: SkyCoversTotal, n: number, step: number, w: number): ModelsBase | null {
  const departures = departuresAt(ahead, at, n, step)
  if (!departures) return null
  const grids = {} as Record<AheadLayer, Float32Array>
  const outside = {} as SkyCoversTotal
  for (const layer of AHEAD_LAYERS) {
    const d = departures[layer], m = model[layer]
    const grid = new Float32Array(n * n)
    for (let k = 0; k < n * n; k++) grid[k] = clamp01(m + w * d[k])
    grids[layer] = grid
    outside[layer] = clamp01(m + w * departures.outside[layer])
  }
  const dome = {
    low: domeCover(grids.low, n, step, DOME_HEIGHT_KM.low, outside.low),
    mid: domeCover(grids.mid, n, step, DOME_HEIGHT_KM.mid, outside.mid),
    high: domeCover(grids.high, n, step, DOME_HEIGHT_KM.high, outside.high),
    total: domeCover(grids.total, n, step, DOME_HEIGHT_KM.total, outside.total),
  }
  const round = (v: number) => Math.round(v * 1e4) / 1e4
  return { n, stepKm: step, ...grids, outside, dome,
    key: `ahead:${ahead.id}:${at}:${w}:${[model.low, model.mid, model.high, model.total].map(round).join(',')}` }
}

/** The sky from the models' map alone (no observation, or one faded out): trusted not at all, still. */
export function modelsSky(base: ModelsBase): SkyAt {
  return { n: base.n, stepKm: base.stepKm, low: base.low, mid: base.mid, high: base.high, total: base.total,
    model: base.outside, dome: base.dome, trust: 0, ageMin: 0, shiftKm: [0, 0], key: base.key }
}
