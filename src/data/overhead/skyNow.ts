import { SAMPLE_KM, SAMPLE_PX, type MaskReading } from './cloudMask'

/**
 * The Worker's observed cloud map (`/v1/sky-now`, `worker/src/skyNow.ts`): a 160 km box around the place, 64 cells of
 * 2.5 km a side, for the newest Meteosat slot and the two before it, with cloud by layer and the measured motion.
 * Not used by the app yet: the replay (plan `docs/plans/sky-now.md`, E) decides what takes it, and how.
 */

/** One character a cell, as the Worker sends it. */
export const SKY_CELL = { clear: '.', low: 'l', mid: 'm', high: 'h', cloud: 'c', unknown: '?' } as const

/** km/h towards the east and the north, from the three slots; measured only, never applied by the Worker. */
export interface SkyMotion {
  vx: number
  vy: number
  /** Cloudy cells it rests on. */
  cells: number
  /** 15-minute pairs it comes from (1 or 2). */
  pairs: number
  /** How far apart the two pairs' vectors are, km/h; null with one pair. */
  agreeKmh: number | null
}

/** Cloud by layer of one slot's box (row-major, north row first). `unknown`: cloud whose top was not read. */
export interface SkyLayers {
  low: boolean[]
  mid: boolean[]
  high: boolean[]
  unknown: boolean[]
}

export interface SkyNowSlot {
  /** UTC epoch milliseconds. */
  time: number
  /** The cells as sent; null when the Worker could not read this slot (unknown, never clear). */
  cells: string | null
  /** The slot's cloud-top heights were read: without them every cloud is in `unknown`. */
  tops: boolean
  /** The same reading the app takes from its own 60 km image today: the middle 30 km cover and a 24×24 mask. */
  reading: MaskReading | null
  layers: SkyLayers | null
}

export interface SkyNowReading {
  /** The newest slot, UTC epoch milliseconds. */
  slot: number
  size: number
  kmPerCell: number
  /** Km east and north from the box centre to the place. */
  offsetKm: { east: number; north: number }
  /** Newest first. */
  slots: SkyNowSlot[]
  motion: SkyMotion | null
}

/** The middle 30 km cover: 12×12 cells of 2.5 km, the pixels the persistence correction was verified on. */
const COVER_CELLS = 12

const CLOUD = new Set<string>([SKY_CELL.low, SKY_CELL.mid, SKY_CELL.high, SKY_CELL.cloud])

/** The middle `inner`×`inner` cells of a square box of `size`, row-major. */
function middle(cells: string, size: number, inner: number): string {
  const from = (size - inner) / 2
  let out = ''
  for (let j = from; j < from + inner; j++) out += cells.slice(j * size + from, j * size + from + inner)
  return out
}

/**
 * The box as the app's `MaskReading`: the cloudy share of the middle 30 km, and the middle 60 km (24×24 cells of
 * 2.5 km, as `SAMPLE_PX` and `SAMPLE_KM`) as cloud yes or no for the single sightings. Null when nothing in the
 * middle was seen.
 */
export function readingOf(cells: string, size: number): MaskReading | null {
  const centre = middle(cells, size, COVER_CELLS)
  let seen = 0, cloudy = 0
  for (const c of centre) {
    if (c === SKY_CELL.unknown) continue
    seen++
    if (CLOUD.has(c)) cloudy++
  }
  if (!seen) return null
  return { cover: (100 * cloudy) / seen, mask: [...middle(cells, size, SAMPLE_PX)].map((c) => CLOUD.has(c)) }
}

export function layersOf(cells: string): SkyLayers {
  const is = (code: string) => [...cells].map((c) => c === code)
  return { low: is(SKY_CELL.low), mid: is(SKY_CELL.mid), high: is(SKY_CELL.high), unknown: is(SKY_CELL.cloud) }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function motionOf(raw: unknown): SkyMotion | null {
  const m = raw as Partial<Record<keyof SkyMotion, unknown>> | null
  if (!m || !isNumber(m.vx) || !isNumber(m.vy) || !isNumber(m.cells) || !isNumber(m.pairs)) return null
  return { vx: m.vx, vy: m.vy, cells: m.cells, pairs: m.pairs, agreeKmh: isNumber(m.agreeKmh) ? m.agreeKmh : null }
}

/** Parses `/v1/sky-now`'s answer; null for any other shape. */
export function parseSkyNow(json: unknown): SkyNowReading | null {
  const data = json as {
    slot?: unknown; size?: unknown; kmPerCell?: unknown; offsetKm?: { east?: unknown; north?: unknown }
    slots?: { time?: unknown; cells?: unknown; tops?: unknown }[]; motion?: unknown
  } | null
  const slot = typeof data?.slot === 'string' ? Date.parse(data.slot) : NaN
  const size = data?.size
  if (!data || !Number.isFinite(slot) || !isNumber(size) || size < SAMPLE_PX || size % 2 || !isNumber(data.kmPerCell)
    || !Array.isArray(data.slots)) return null
  // The app's readings are made of 2.5 km cells; another size would need them rescaled.
  if (data.kmPerCell !== SAMPLE_KM / SAMPLE_PX) return null
  const slots: SkyNowSlot[] = []
  for (const raw of data.slots) {
    const time = typeof raw?.time === 'string' ? Date.parse(raw.time) : NaN
    if (!Number.isFinite(time)) return null
    const cells = typeof raw.cells === 'string' && raw.cells.length === size * size && /^[.lmhc?]*$/.test(raw.cells) ? raw.cells : null
    if (raw.cells !== null && cells === null) return null
    slots.push({ time, cells, tops: raw.tops === true, reading: cells === null ? null : readingOf(cells, size),
      layers: cells === null ? null : layersOf(cells) })
  }
  const east = data.offsetKm?.east, north = data.offsetKm?.north
  return {
    slot, size, kmPerCell: data.kmPerCell, slots, motion: motionOf(data.motion),
    offsetKm: { east: isNumber(east) ? east : 0, north: isNumber(north) ? north : 0 },
  }
}
