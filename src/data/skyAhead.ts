import type { Place } from '../config/place'
import { AHEAD_LAYERS, type AheadLayer, type SkyAhead } from '../domain/modelsMap'
import { forcedSkyAhead } from '../ui/devParams'
import { ASK_SKY_AHEAD } from './openMeteo/request'
import { skyAheadUrl } from './weatherApi'

/*
 * The Worker's models' map (`/v1/sky-ahead`, `worker/src/skyAhead.ts`): the models' hourly layer covers on a ring of
 * 17 points round a 0.2° grid point. The forecast carries it (`Forecast.skyAhead`); the scene and the card read it
 * through `domain/modelsMap.ts`. Asked only while `ASK_SKY_AHEAD` (or `?skyAhead=1` in a dev build).
 */

const KM_PER_DEG = 111.195
const TIMEOUT_MS = 5000

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** FNV-1a of the answer's text: which answer it is, for the cloud field's caches. */
function hashOf(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** Parses `/v1/sky-ahead`'s answer for a place; null for any other shape. */
export function parseSkyAhead(json: unknown, place: Pick<Place, 'lat' | 'lon'>): SkyAhead | null {
  const data = json as Partial<Record<string, unknown>> | null
  const centre = data?.centre as { lat?: unknown; lon?: unknown } | undefined
  const ringKm = data?.ringKm, directions = data?.directions, times = data?.times
  if (!centre || !isNumber(centre.lat) || !isNumber(centre.lon) || !Array.isArray(ringKm) || !ringKm.length
    || !ringKm.every(isNumber) || ringKm.some((km, i) => km <= (ringKm[i - 1] ?? 0)) || !isNumber(directions)
    || directions < 4 || !Array.isArray(times) || !times.every((t) => typeof t === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t))) return null
  const points = 1 + ringKm.length * directions
  if (points > 255) return null
  const rows = (model: unknown): Record<AheadLayer, (number | null)[][]> | null => {
    const out = {} as Record<AheadLayer, (number | null)[][]>
    for (const layer of AHEAD_LAYERS) {
      const value = (model as Record<string, unknown> | null)?.[layer]
      if (!Array.isArray(value) || value.length !== points) return null
      if (!value.every((row) => Array.isArray(row) && row.length === times.length && row.every((v) => v === null || isNumber(v)))) return null
      out[layer] = value as (number | null)[][]
    }
    return out
  }
  const icon = rows(data?.icon), ecmwf = rows(data?.ecmwf)
  if (!icon || !ecmwf) return null
  const offsetKm = { east: (place.lon - centre.lon) * KM_PER_DEG * Math.cos((centre.lat * Math.PI) / 180),
    north: (place.lat - centre.lat) * KM_PER_DEG }
  return { centre: { lat: centre.lat, lon: centre.lon }, offsetKm, ringKm, directions, times, icon, ecmwf,
    id: hashOf(JSON.stringify([centre, ringKm, directions, times, icon, ecmwf])) }
}

/** Whether the forecast asks for the models' map. */
export const asksSkyAhead = () => ASK_SKY_AHEAD || forcedSkyAhead()

/** The models' map round a place; null without a Worker, or when it cannot answer. Never throws. */
export async function fetchSkyAhead(place: Place, signal?: AbortSignal): Promise<SkyAhead | null> {
  const url = skyAheadUrl(new URLSearchParams({ latitude: String(place.lat), longitude: String(place.lon), timezone: place.timezone }))
  if (!url) return null
  try {
    const timeout = AbortSignal.timeout(TIMEOUT_MS)
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    return res.ok ? parseSkyAhead(await res.json(), place) : null
  } catch {
    return null
  }
}
