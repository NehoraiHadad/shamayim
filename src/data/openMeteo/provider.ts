import type { Place } from '../../config/place'
import type { Forecast } from '../../domain/types'
import { beginEarly, earlyFetch } from '../earlyRequests'
import { HttpError } from '../fetchFailure'
import { applyImsBlend } from '../../domain/correction/imsBlend'
import { clampTodayToNow, followNow } from '../../domain/correction/follow'
import { applyLive } from '../../domain/correction/live'
import { applyMeasuredLow, lowSpeaksFor } from '../../domain/correction/measuredLow'
import { zoneOffsets } from '../../domain/time'
import { fetchIms } from '../imsForecast'
import { fetchLive } from '../live'
import { asksSkyAhead, fetchSkyAhead } from '../skyAhead'
import { fetchNormals, normalsFor } from '../normals'
import { isInIsrael } from '../region/israelRegion'
import type { WeatherProvider } from '../WeatherProvider'
import { fetchedAtOf } from '../weatherApi'
import { mapAir } from './mapAir'
import { mapFallback } from './mapFallback'
import { mapForecast } from './mapForecast'
import { airUrl, forecastSnapped, forecastUrl } from './request'

const TIMEOUT_MS = 8000

interface Fetched {
  body: unknown
  /** When the data left Open-Meteo (the Worker's shared copy may be older than this request). */
  fetchedAt: number
}

/** The host a request went to; a same-origin `/v1/...` URL resolves against the page. */
const hostOf = (url: string) => new URL(url, globalThis.location?.href ?? 'http://localhost').host

async function getJson(url: string, signal?: AbortSignal): Promise<Fetched> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const res = await earlyFetch(url, { signal: combined })
  if (!res.ok) throw new HttpError(res.status, hostOf(url), await reasonOf(res))
  return { body: await res.json(), fetchedAt: fetchedAtOf(res.headers) }
}

/** Open-Meteo explains a refusal as `{ "error": true, "reason": "…" }`; anything else gives no reason. */
async function reasonOf(res: Response): Promise<string> {
  try {
    const body = await res.json() as { reason?: unknown }
    return typeof body.reason === 'string' ? body.reason : ''
  } catch {
    return ''
  }
}

/** One retry with jitter for transient network failures (not for a 429). */
async function getJsonRetry(url: string, signal?: AbortSignal): Promise<Fetched> {
  try {
    return await getJson(url, signal)
  } catch (err) {
    // A refused request (429) only spends more of the quota if it is sent again straight away.
    if (signal?.aborted || (err instanceof HttpError && err.status === 429)) throw err
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 600))
    return getJson(url, signal)
  }
}

export const openMeteoIcon: WeatherProvider = {
  id: 'open-meteo-icon',
  async getForecast(place: Place, signal?: AbortSignal): Promise<Forecast> {
    beginEarly()
    const inIsrael = isInIsrael(place.lat, place.lon)
    const snapped = forecastSnapped(place)
    const [forecastRes, airRes, normalsRes, liveRes, imsRes, aheadRes] = await Promise.allSettled([
      getJsonRetry(forecastUrl(place), signal).catch((err: unknown) =>
        // A Worker that does not know `elevation` yet (an older version mid-deploy) refuses it: ask as before.
        snapped && err instanceof HttpError && err.status === 400 && !signal?.aborted
          ? getJsonRetry(forecastUrl(place, { exact: true }), signal) : Promise.reject(err)),
      getJson(airUrl(place), signal),
      fetchNormals(place, signal),
      fetchLive(place, signal),
      inIsrael ? fetchIms(place, signal) : Promise.resolve(null),
      // The models' map round the place (B2), behind its flag; the Worker serves it only in the satellite's area.
      inIsrael && asksSkyAhead() ? fetchSkyAhead(place, signal) : Promise.resolve(null),
    ])
    if (forecastRes.status === 'rejected') throw forecastRes.reason
    // The Worker's backup source when Open-Meteo is down: MET Norway, ECMWF alone, in the same shape.
    const fallback = mapFallback(forecastRes.value.body)
    // A fallback's chance is the IMS city forecast's own: shown as given, not through Open-Meteo's calibration.
    const { utcOffsetSeconds, ...mappedBase } = mapForecast(forecastRes.value.body,
      { calibrateClouds: inIsrael, calibrateRain: !fallback, place: inIsrael && !fallback ? place : null })
    // Asked at a snapped point, the answer's height is the one sent (to 10 m): the place's own is the one to show.
    const base = snapped && typeof place.elevation === 'number' ? { ...mappedBase, elevation: place.elevation } : mappedBase
    // Each hour's own UTC offset (a daylight-saving change may fall within the week).
    const offsetOf = zoneOffsets(place.timezone, utcOffsetSeconds)
    // The IMS stations' current anomaly around the place, on the next hours (domain/correction/live).
    const { anomaly: live, low } = liveRes.status === 'fulfilled' ? liveRes.value : { anomaly: null, low: null }
    const corrected = applyLive(base.hours, base.days, live, offsetOf)
    // Then the IMS city forecasts and INCA near the place, today to the day after (domain/correction/imsBlend).
    const ims = applyImsBlend(corrected.hours, corrected.days, imsRes.status === 'fulfilled' ? imsRes.value : null, {
      now: base.current.time, utcOffsetSeconds: offsetOf, elevation: Number.isFinite(base.elevation) ? base.elevation : null,
    })
    // "Now" follows the hours by as much as the two corrections moved them at its minute: each reaches it once.
    const current = followNow(base.current, base.hours, ims.hours)
    // Today's low as the station at the place measured it, with the hours still ahead (domain/correction/measuredLow).
    const elevation = Number.isFinite(base.elevation) ? base.elevation : null
    const days = low && lowSpeaksFor(low, place, elevation)
      ? applyMeasuredLow(ims.days, ims.hours, low, base.current.time.slice(0, 10), offsetOf) : ims.days
    const mapped = { ...base, current, hours: ims.hours, days: clampTodayToNow(days, current) }
    const skyAhead = aheadRes.status === 'fulfilled' ? aheadRes.value : null
    let air = null
    if (airRes.status === 'fulfilled') {
      try {
        air = mapAir(airRes.value.body)
      } catch (err) {
        console.warn('[shamayim] air data ignored', err)
      }
    }
    return {
      placeId: place.id,
      ...mapped,
      air,
      normals: normalsRes.status === 'fulfilled' && normalsRes.value
        ? normalsFor(normalsRes.value, mapped.days.map((d) => d.date)) : null,
      fetchedAt: forecastRes.value.fetchedAt,
      ...(fallback
        ? { source: 'MET Norway · ECMWF', models: ['ecmwf_ifs025'], fallback }
        : { source: 'Open-Meteo · DWD ICON + ECMWF', models: ['icon_seamless', 'ecmwf_ifs025'] }),
      ...(ims.used ? { imsBlend: true } : {}),
      ...(live || days !== ims.days ? { imsLive: true } : {}),
      ...(skyAhead ? { skyAhead } : {}),
    }
  },
}
