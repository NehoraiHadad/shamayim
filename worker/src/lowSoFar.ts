/**
 * The day's low so far, at a place that stands on an IMS station (docs/audits/lows-2026-12-25.md). Once the night is over
 * its low has been measured, and the app shows that instead of the forecast (src/domain/correction/measuredLow.ts).
 *
 * Lows are local: 2.7 km away on the same flat ground (Zemah and Massada) they differ by 1.5 °C on average, more than the
 * forecast's own error, so a neighbour's low is not passed on. Only a station within LOW_KM answers. The app also asks
 * that the ground be as high and of the same kind (town or open country), which this Worker does not know.
 *
 * Read from the same station answer as the rain gauges' (ground.ts), kept 10 minutes in the same cache entry.
 */
import { kmBetween, stationDay, valueOf, type Channel, type GroundDeps } from './ground'
import { imsTime } from './live'
import { localStamp, utcOf } from './localTime'
import { STATIONS } from './stations'

/** The farthest a station may stand from the place (km). */
export const LOW_KM = 2
/** Masts on breakwaters and the beach, with the sea's warm nights: they do not stand for the town behind them. */
const HARBOUR = new Set([46, 124, 178, 208, 510])
/** Stations inside a town (build_correction_region.py TOWN; 508 and 512 are the old 64 and 22). */
const TOWN = new Set([21, 23, 29, 41, 42, 43, 45, 62, 218, 379, 411, 500, 502, 508, 512])
const ZONE = 'Asia/Jerusalem'
/** With a longer hole than this in the records, the low may have fallen in it. */
const MAX_GAP_MS = 60 * 60_000
/** A sensor that repeats one value for longer than this many records (6 hours) is stuck (ims_hourly.py STUCK_STEPS). */
const STUCK_RECORDS = 36
/** How long a low is kept for when the station is slow to answer (s). */
const KEPT_TTL_S = 6 * 3600

export interface DayLow {
  /** The local date it belongs to. */
  date: string
  /** °C */
  temperature: number
  /** End of the last record of the unbroken series since midnight, UTC epoch ms. */
  until: number
}

export interface PlaceLow extends DayLow {
  station: number
  km: number
  /** Ground height at the station, m. */
  height: number
  town: boolean
}

/** The last local midnight before `now` (epoch ms). */
export const dayStart = (now: number): number => utcOf(localStamp(now, ZONE).slice(0, 10), ZONE)

/**
 * The lowest temperature in a station's 10-minute records since `midnight`; null when the records do not start there
 * or the sensor is stuck. After a hole of over an hour the series counts as ended, so the forecast covers the rest.
 */
export function lowOfDay(rows: readonly unknown[], midnight: number, now: number): DayLow | null {
  const records: [t: number, low: number][] = []
  for (const row of rows as { datetime?: unknown; channels?: unknown }[]) {
    const t = typeof row?.datetime === 'string' ? imsTime(row.datetime) : null
    // A record is stamped with the end of its ten minutes: the one at midnight is yesterday's.
    if (t === null || t <= midnight || t > now || !Array.isArray(row.channels)) continue
    const low = valueOf(row.channels as Channel[], 'TDmin') ?? valueOf(row.channels as Channel[], 'TD')
    if (low !== null) records.push([t, low])
  }
  records.sort((a, b) => a[0] - b[0])
  let until = midnight, temperature = Infinity, same = 0, last = NaN
  for (const [t, low] of records) {
    if (t - until > MAX_GAP_MS) break
    same = low === last ? same + 1 : 1
    if (same > STUCK_RECORDS) return null
    until = t
    last = low
    temperature = Math.min(temperature, low)
  }
  return until === midnight ? null : { date: localStamp(midnight, ZONE).slice(0, 10), temperature, until }
}

const keptKey = (id: number, deps: GroundDeps) => `${deps.origin}/v1/live/low/${id}`

/** The stations that may speak for the place, nearest first. */
const near = (lat: number, lon: number) => STATIONS.filter((s) => !HARBOUR.has(s.id)).map((s) => ({ s, km: kmBetween(lat, lon, s.lat, s.lon) }))
    .filter(({ km }) => km <= LOW_KM).sort((a, b) => a.km - b.km)

/** A copy cached before midnight holds yesterday's low. */
const isToday = (low: DayLow | null | undefined, deps: GroundDeps): low is DayLow =>
  low?.date === localStamp(deps.now(), ZONE).slice(0, 10)

/** The low so far at the nearest station within LOW_KM that has one for today; null where there is none. */
export async function lowFor(lat: number, lon: number, deps: GroundDeps): Promise<PlaceLow | null> {
  for (const { s, km } of near(lat, lon)) {
    const day = await stationDay(s.id, deps).catch((err: unknown) => {
      console.warn(`[low] station ${s.id} failed: ${err instanceof Error ? err.message : String(err)}`)
      return null
    })
    if (!isToday(day?.low, deps)) continue
    const low = { ...day!.low!, station: s.id, km: Math.round(km * 10) / 10, height: s.z, town: TOWN.has(s.id) }
    deps.waitUntil(deps.cache.put(keptKey(s.id, deps), new Response(JSON.stringify(low), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${KEPT_TTL_S}` },
    })))
    return low
  }
  return null
}

/**
 * The last low answered here today, for when IMS is slow: its `until` says how far it was measured, and the app gives
 * the hours after that to the forecast.
 */
export async function keptLow(lat: number, lon: number, deps: GroundDeps): Promise<PlaceLow | null> {
  for (const { s, km } of near(lat, lon)) {
    const low = await deps.cache.match(keptKey(s.id, deps)).then((hit) => hit?.json() as Promise<PlaceLow> | undefined)
    if (isToday(low, deps)) return { ...(low as PlaceLow), km: Math.round(km * 10) / 10 }
  }
  return null
}
