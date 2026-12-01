/**
 * The last layer of `/v1/forecast` (docs/plans/forecast-fallback.md step 1): when Open-Meteo fails and neither the
 * Cache API nor the R2 backup has a copy, answer from MET Norway Locationforecast 2.0, in Open-Meteo's shape
 * (metnoAdapter.ts), with rain chance and gusts from the nearest IMS city in Israel (imsCityPortal.ts).
 *
 * MET's terms (https://api.met.no/doc/TermsOfService): an identifying User-Agent, at most 4 decimals in coordinates,
 * honour `Expires` and revalidate with `If-Modified-Since`, under 20 requests a second; credit "Data from MET Norway"
 * (CC BY 4.0; the app shows it). Each point's raw answer is kept in the Cache API until its `Expires` (at least 10 min),
 * so a busy outage sends at most one MET request per place per window, and up to KEEP_MS to revalidate and to serve
 * when MET itself fails.
 *
 * The answer is marked (`"source":"met-norway"`, `X-Source`, `X-Cache: FALLBACK`) and is never written to the
 * forecast's Cache API key or to the R2 backup.
 */
import { imsHours, inIsraelBox, nearestImsCity, type ImsDeps } from './imsCityPortal'
import { adaptMet, metPoint } from './metnoAdapter'
import { isTimeZone } from './localTime'

export const MET_UA = 'shamayim-weather/1.0 github.com/NehoraiHadad/shamayim'
const MIN_FRESH_MS = 10 * 60_000
/** How long a MET answer is kept past its `Expires`: to revalidate cheaply, and to serve if MET is down too. */
const KEEP_MS = 6 * 3600_000
/** The browser may keep the fallback answer this long; the next ask tries Open-Meteo again. */
const ANSWER_MAX_AGE_S = 300

export type MetDeps = ImsDeps

const inflight = new Map<string, Promise<string>>()

/** MET's terms allow at most 4 decimals; the canonical query already rounds, this makes sure. */
export const round4 = (v: number) => Math.round(v * 1e4) / 1e4

export function metUrl(lat: number, lon: number): string {
  return `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${round4(lat)}&lon=${round4(lon)}`
}

/** A point's MET answer (JSON text), from the Cache API while it has not expired, else from MET. */
async function metAnswer(lat: number, lon: number, deps: MetDeps): Promise<string> {
  const url = metUrl(lat, lon)
  const key = `${deps.origin}/__fallback/metno?lat=${round4(lat)}&lon=${round4(lon)}`
  const pending = inflight.get(key)
  if (pending) return pending
  const task = (async () => {
    const hit = await deps.cache.match(key)
    const kept = hit ? {
      body: await hit.text(),
      expiresAt: Number(hit.headers.get('X-Expires-At')),
      lastModified: hit.headers.get('X-Last-Modified'),
    } : null
    if (kept && deps.now() < kept.expiresAt) return kept.body
    let res: Response
    try {
      res = await deps.fetch(url, {
        headers: {
          Accept: 'application/json', 'User-Agent': MET_UA,
          ...(kept?.lastModified ? { 'If-Modified-Since': kept.lastModified } : {}),
        },
        signal: AbortSignal.timeout(deps.timeoutMs),
      })
    } catch (err) {
      if (kept) return kept.body
      throw err
    }
    let body: string
    if (res.status === 304 && kept) body = kept.body
    else if (res.ok) body = await res.text()
    else if (kept) return kept.body
    else throw new Error(`MET: ${res.status}`)
    const expires = Date.parse(res.headers.get('Expires') ?? '')
    const expiresAt = Math.max(Number.isFinite(expires) ? expires : 0, deps.now() + MIN_FRESH_MS)
    const lastModified = res.headers.get('Last-Modified') ?? kept?.lastModified ?? null
    deps.waitUntil(deps.cache.put(key, new Response(body, {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${Math.round((expiresAt - deps.now() + KEEP_MS) / 1000)}`,
        'X-Expires-At': String(expiresAt),
        ...(lastModified ? { 'X-Last-Modified': lastModified } : {}),
      },
    })).catch(() => undefined))
    return body
  })().finally(() => inflight.delete(key))
  inflight.set(key, task)
  return task
}

/** The parts of the canonical forecast query the fallback honours. */
function readQuery(query: string): { lat: number; lon: number; timeZone: string; days: number } | null {
  const p = new URLSearchParams(query)
  const lat = Number(p.get('latitude')), lon = Number(p.get('longitude'))
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const asked = p.get('timezone') ?? 'GMT'
  // Open-Meteo's "auto" picks the place's zone; the fallback knows only Israel's, else answers in UTC as Open-Meteo's default.
  const zone = asked === 'auto' ? (inIsraelBox(lat, lon) ? 'Asia/Jerusalem' : 'GMT') : asked
  const days = Number(p.get('forecast_days') ?? 7)
  return { lat, lon, timeZone: isTimeZone(zone) ? zone : 'GMT', days: Math.min(7, Math.max(1, days)) }
}

/** The fallback answer for a canonical `/v1/forecast` query, or null on any failure. Never throws. */
export async function metnoForecast(query: string, deps: MetDeps): Promise<Response | null> {
  try {
    const q = readQuery(query)
    if (!q) return null
    // The IMS page (~2 s uncached) is asked for at once, alongside MET, for the nearest city by distance; the height
    // test needs MET's altitude, so a farther city that passes it where the nearest does not is asked for after.
    const guess = nearestImsCity(q.lat, q.lon, 'any')
    const guessed = guess ? imsHours(guess, deps) : null
    const met: unknown = JSON.parse(await metAnswer(q.lat, q.lon, deps))
    const point = metPoint(met)
    // The place's height is MET's own (its model terrain at the point).
    const city = nearestImsCity(q.lat, q.lon, point.altitude)
    const ims = !city ? null : guessed && guess?.id === city.id ? await guessed : await imsHours(city, deps)
    const { body, updatedAt } = adaptMet(met, { now: deps.now(), timeZone: q.timeZone, forecastDays: q.days, ims })
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Source': 'met-norway',
        'X-Cache': 'FALLBACK',
        'X-Fetched-At': String(updatedAt),
        'Cache-Control': `public, max-age=${ANSWER_MAX_AGE_S}`,
      },
    })
  } catch (err) {
    console.warn('[fallback] MET Norway failed', err)
    return null
  }
}
