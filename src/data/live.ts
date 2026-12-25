import type { Place } from '../config/place'
import type { LiveAnomaly } from '../domain/correction/live'
import { earlyFetch } from './earlyRequests'
import type { MeasuredLow } from '../domain/correction/measuredLow'
import { liveUrl } from './weatherApi'

const MAX_AGE_MS = 3 * 3600_000

export interface Live {
  /** Null far from every station, or when the stations' reading is old. */
  anomaly: LiveAnomaly | null
  /** Today's low so far at the station the place stands on; null where there is none, or from an older Worker. */
  low: MeasuredLow | null
}

const NONE: Live = { anomaly: null, low: null }
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function anomalyOf({ anomaly, observedAt }: Record<string, unknown>, now: number): LiveAnomaly | null {
  if (!finite(anomaly) || !finite(observedAt)) return null
  return now - observedAt > MAX_AGE_MS || Math.abs(anomaly) > 6 ? null : { anomaly, observedAt }
}

function lowOf(raw: unknown): MeasuredLow | null {
  const { date, temperature, until, height, town } = (raw ?? {}) as Record<string, unknown>
  if (typeof date !== 'string' || !finite(temperature) || !finite(until) || !finite(height) || typeof town !== 'boolean') return null
  return { date, temperature, until, height, town }
}

/**
 * The IMS stations' current forecast anomaly around the place, and the low measured at it today, from the Worker.
 * Never throws: the forecast stands without them.
 * With the place's height (m) the Worker weighs stations far above or below it less (worker/src/live.ts).
 */
export async function fetchLive(
  place: Place, signal?: AbortSignal, now = Date.now(), elevation: number | null | undefined = place.elevation,
): Promise<Live> {
  const query = new URLSearchParams({ latitude: String(place.lat), longitude: String(place.lon) })
  if (typeof elevation === 'number' && Number.isFinite(elevation)) query.set('elevation', String(Math.round(elevation)))
  const url = liveUrl(query)
  if (!url) return NONE
  try {
    const timeout = AbortSignal.timeout(5000)
    const res = await earlyFetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    if (!res.ok) return NONE
    const body = await res.json() as Record<string, unknown>
    return { anomaly: anomalyOf(body, now), low: lowOf(body.low) }
  } catch {
    return NONE
  }
}
