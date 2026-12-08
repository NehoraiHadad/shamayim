/**
 * Hourly rain chance and gusts from the IMS site's own city forecast (`https://ims.gov.il/he/full_forecast_data/<lid>`:
 * the days of `city_portal/<lid>` without the page around them, ~1.2 s and 70 KB against ~2 s and 180 KB), for
 * the MET Norway fallback, which has neither over Israel (docs/plans/forecast-fallback.md step 1).
 *
 * Undocumented JSON: `data.forecast_data[YYYY-MM-DD].hourly["HH:00"]` with `forecast_time` (Israel local time),
 * `rain_chance` (%) and `gust_speed`. Gusts are taken as km/h: the page marks `wind_speed` km/h, gusts run 1.5–3 times
 * it, and on 1 Dec 2026 they matched Open-Meteo's km/h gusts in size (plan, side-by-side table). The site sends no
 * caching headers and updates about twice a day, so each city's answer is kept in the Cache API for an hour.
 */
import { IMS_CITIES } from './imsCities'
import type { ImsHours } from './metnoAdapter'
import { utcOf } from './localTime'
import type { SharedCache } from './store'

/** A city further than this from the place, or this much higher or lower, does not stand for it. */
export const IMS_MAX_KM = 20
export const IMS_MAX_HEIGHT_M = 300
const CACHE_MS = 3600_000
/** An ordinary request that names the app; the site has no API terms for this page. */
export const IMS_UA = 'Mozilla/5.0 (compatible; shamayim-weather/1.0; +https://github.com/NehoraiHadad/shamayim)'

/** Roughly Israel and the West Bank, with the Golan; a city must also be within IMS_MAX_KM, so the box can be loose. */
export function inIsraelBox(lat: number, lon: number): boolean {
  return lat >= 29.4 && lat <= 33.4 && lon >= 34.2 && lon <= 35.95
}

function km(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(a))
}

/** The nearest IMS city within IMS_MAX_KM and IMS_MAX_HEIGHT_M of the place, or null (also outside Israel). */
/** The nearest IMS city within IMS_MAX_KM and IMS_MAX_HEIGHT_M of the place; `'any'` skips the height test. */
export function nearestImsCity(lat: number, lon: number, height: number | null | 'any'): ImsHours['city'] | null {
  if (height === null || !inIsraelBox(lat, lon)) return null
  let best: ImsHours['city'] | null = null
  for (const [lid, name, cLat, cLon, cHeight] of IMS_CITIES) {
    const d = km(lat, lon, cLat, cLon)
    if (d > IMS_MAX_KM || (height !== 'any' && Math.abs(cHeight - height) > IMS_MAX_HEIGHT_M) || (best && d >= best.km)) continue
    best = { id: String(lid), name, km: Math.round(d * 10) / 10 }
  }
  return best
}

const toNumber = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

type Days = Record<string, { hourly?: Record<string, Record<string, unknown>> }>

/**
 * [UTC ms of the hour, rain chance, gust km/h, wind km/h] from the IMS city forecast; throws when it has no hourly forecast.
 * Reads `full_forecast_data/<lid>` (`data` = the days, what the Worker fetches) and `city_portal/<lid>`
 * (`data.forecast_data` = the same days, with the site's page data around them).
 */
export function parseCityPortal(json: unknown): [number, number | null, number | null, number | null][] {
  const data = (json as { data?: Days & { forecast_data?: Days } })?.data
  const days = data?.forecast_data ?? data
  if (!days || typeof days !== 'object') throw new Error('IMS: no forecast_data')
  const out: [number, number | null, number | null, number | null][] = []
  for (const day of Object.values(days)) {
    for (const hour of Object.values(day?.hourly ?? {})) {
      const time = String(hour?.forecast_time ?? '')
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(time)) continue
      out.push([utcOf(time.replace(' ', 'T').slice(0, 16), 'Asia/Jerusalem'), toNumber(hour.rain_chance), toNumber(hour.gust_speed),
        toNumber(hour.wind_speed)])
    }
  }
  if (!out.length) throw new Error('IMS: no hours')
  return out
}

export interface ImsDeps {
  cache: SharedCache
  fetch: typeof fetch
  now: () => number
  waitUntil: (promise: Promise<unknown>) => void
  timeoutMs: number
  origin: string
}

/** The city's hours, from the Cache API (an hour) or the site; null on any failure (the fallback goes on without). */
export async function imsHours(city: ImsHours['city'], deps: ImsDeps): Promise<ImsHours | null> {
  const key = `${deps.origin}/__fallback/ims-city/${city.id}`
  try {
    const hit = await deps.cache.match(key)
    let rows: [number, number | null, number | null, (number | null)?][] | null = null
    if (hit && deps.now() - Number(hit.headers.get('X-Fetched-At')) < CACHE_MS) rows = await hit.json()
    if (!rows) {
      const res = await deps.fetch(`https://ims.gov.il/he/full_forecast_data/${city.id}`, {
        headers: { Accept: 'application/json', 'User-Agent': IMS_UA },
        signal: AbortSignal.timeout(deps.timeoutMs),
      })
      if (!res.ok) throw new Error(`IMS: ${res.status}`)
      rows = parseCityPortal(await res.json())
      deps.waitUntil(deps.cache.put(key, new Response(JSON.stringify(rows), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_MS / 1000}`, 'X-Fetched-At': String(deps.now()) },
      })).catch(() => undefined))
    }
    // Rows cached before 8 Dec 2026 have no wind (4th) column: it reads as null, and MET's wind is used.
    return { city, hours: new Map(rows.map(([t, chance, gust, wind]) => [t, { chance, gust, wind: wind ?? null }])) }
  } catch (err) {
    console.warn('[fallback] IMS city failed', city.id, err)
    return null
  }
}
