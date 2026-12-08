/**
 * MET Norway Locationforecast 2.0 (`complete`) turned into the Open-Meteo forecast answer the app reads
 * (`src/data/openMeteo/request.ts`, `mapForecast`), for when Open-Meteo is down (docs/plans/forecast-fallback.md step 1).
 *
 * MET runs ECMWF (about 9 km outside the Nordics), so only the `_ecmwf_ifs025` columns are filled and the app's blend
 * uses ECMWF alone; the `_icon_seamless` columns are left out. MET has no rain chance or gusts here: those come from
 * the nearest IMS city when one qualifies (imsCityPortal.ts), else they are left out (the app reads them as unknown).
 * Also left out, as MET does not give them: visibility, snow depth, the winds aloft, the 250 hPa air, CAPE, the
 * freezing level and `minutely_15` (the app's scene and nowcast already do without them).
 *
 * Times follow Open-Meteo: local wall clock in the asked zone, and an hour's rain and weather code are those of the hour
 * that ends at it. MET's first step is the current hour, so there is no past day and today starts now.
 */
import { localStamp, nextDate, offsetName, offsetSeconds, utcOf } from './localTime'
import { isDaylight, sunTimes } from './sun'

const HOUR = 3600_000
const SUFFIX = '_ecmwf_ifs025'

/** WMO weather code of a MET symbol (without `_day`/`_night`/`_polartwilight`); null for one not in the table. */
const SYMBOL_CODES: Record<string, number> = {
  clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45,
  lightrain: 61, rain: 63, heavyrain: 65,
  lightrainshowers: 80, rainshowers: 81, heavyrainshowers: 82,
  // WMO has no sleet: 66/67 (freezing rain) read as rain in the app; sleet showers as rain showers.
  lightsleet: 66, sleet: 67, heavysleet: 67,
  lightsleetshowers: 80, sleetshowers: 81, heavysleetshowers: 82,
  lightsnow: 71, snow: 73, heavysnow: 75,
  lightsnowshowers: 85, snowshowers: 85, heavysnowshowers: 86,
}

export function symbolCode(symbol: string | null | undefined): number | null {
  if (!symbol) return null
  const base = symbol.replace(/_(day|night|polartwilight)$/, '')
  // Every "...andthunder" symbol (rain, sleet or snow, showers or not): a thunderstorm, as Open-Meteo's 95.
  if (base.endsWith('andthunder')) return 95
  return SYMBOL_CODES[base] ?? null
}

/** The IMS city's hourly rain chance (%), gust and mean wind (km/h), by the UTC instant of the hour. */
export interface ImsHours {
  city: { id: string; name: string; km: number }
  hours: ReadonlyMap<number, { chance: number | null; gust: number | null; wind?: number | null }>
}

export interface AdaptOptions {
  now: number
  timeZone: string
  /** Today and the days after it (the request's `forecast_days`, 1–7). */
  forecastDays: number
  ims?: ImsHours | null
}

interface Step {
  t: number
  d: Record<string, number | undefined>
  n1: { symbol: string | null; precip: number | null } | null
  n6: { symbol: string | null; precip: number | null; max: number | null; min: number | null } | null
}

const numOr = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
const round = (v: number | null, digits = 1) => v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits
const kmh = (ms: number | null) => ms === null ? null : ms * 3.6

function parseSteps(met: unknown): { steps: Step[]; lat: number; lon: number; altitude: number | null; updatedAt: number } {
  const root = met as { geometry?: { coordinates?: unknown[] }; properties?: { meta?: { updated_at?: unknown }; timeseries?: unknown[] } }
  const series = root?.properties?.timeseries
  if (!Array.isArray(series) || series.length < 2) throw new Error('MET: no timeseries')
  const coords = root.geometry?.coordinates ?? []
  const lon = numOr(coords[0]), lat = numOr(coords[1])
  if (lat === null || lon === null) throw new Error('MET: no coordinates')
  const updatedAt = Date.parse(String(root.properties?.meta?.updated_at ?? ''))
  const steps = series.map((raw): Step => {
    const s = raw as { time?: string; data?: Record<string, { summary?: { symbol_code?: string }; details?: Record<string, unknown> }> }
    const t = Date.parse(String(s.time))
    const details = s.data?.instant?.details
    if (!Number.isFinite(t) || !details || numOr(details.air_temperature) === null) throw new Error('MET: bad step')
    const d = Object.fromEntries(Object.entries(details).map(([k, v]) => [k, numOr(v) ?? undefined]))
    const p1 = s.data?.next_1_hours, p6 = s.data?.next_6_hours
    return {
      t, d,
      n1: p1 ? { symbol: p1.summary?.symbol_code ?? null, precip: numOr(p1.details?.precipitation_amount) } : null,
      n6: p6 ? {
        symbol: p6.summary?.symbol_code ?? null, precip: numOr(p6.details?.precipitation_amount),
        max: numOr(p6.details?.air_temperature_max), min: numOr(p6.details?.air_temperature_min),
      } : null,
    }
  })
  for (let i = 1; i < steps.length; i++) if (steps[i].t <= steps[i - 1].t) throw new Error('MET: steps out of order')
  return { steps, lat, lon, altitude: numOr(coords[2]), updatedAt: Number.isFinite(updatedAt) ? updatedAt : steps[0].t }
}

/** An instant field at any time between two steps: linear in time (directions along the shorter arc). */
function instantAt(steps: Step[], at: number, key: string, circular = false): number | null {
  let i = 0
  while (i < steps.length - 1 && steps[i + 1].t <= at) i++
  const a = steps[i], b = steps[i + 1]
  const va = a.d[key] ?? null
  if (!b || at <= a.t) return at < a.t ? null : va
  const vb = b.d[key] ?? null
  if (va === null || vb === null) return va ?? vb
  const f = (at - a.t) / (b.t - a.t)
  if (!circular) return va + (vb - va) * f
  const delta = ((vb - va + 540) % 360) - 180
  return (va + delta * f + 360) % 360
}

/**
 * The MET period that ends at `stamp`: the hour from a step at stamp−1 h, else MET's 6-hour period that holds it (its
 * amount spread evenly over its 6 hours, its symbol repeated). Null before MET's first step.
 */
function periodEnding(steps: Step[], byTime: Map<number, Step>, stamp: number): { symbol: string | null; precip: number | null } | null {
  const hourly = byTime.get(stamp - HOUR)?.n1
  if (hourly) return hourly
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i]
    if (s.t > stamp - HOUR) continue
    if (s.n6 && stamp <= s.t + 6 * HOUR) return { symbol: s.n6.symbol, precip: s.n6.precip === null ? null : s.n6.precip / 6 }
    return null
  }
  return null
}

const maxOf = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null)
  return known.length ? Math.max(...known) : null
}
const minOf = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null)
  return known.length ? Math.min(...known) : null
}

/** Cover-based dry code, Open-Meteo's thresholds as the app reads them (`skyCodeForCover`). */
const skyCode = (cover: number) => cover < 20 ? 0 : cover < 30 ? 1 : cover < 80 ? 2 : 3

/** Apparent temperature (Australian BoM, Steadman 1994, no sun), for when MET does not give its own. */
export function apparentTemperature(t: number, rh: number, windMs: number): number {
  const e = rh / 100 * 6.105 * Math.exp(17.27 * t / (237.7 + t))
  return t + 0.33 * e - 0.70 * windMs - 4.00
}

/** The Open-Meteo-shaped forecast; throws when MET's answer is not usable. */
export function adaptMet(met: unknown, { now, timeZone, forecastDays, ims }: AdaptOptions) {
  const { steps, lat, lon, altitude, updatedAt } = parseSteps(met)
  const byTime = new Map(steps.map((s) => [s.t, s]))
  const today = localStamp(now, timeZone).slice(0, 10)
  const dates = Array.from({ length: forecastDays }, (_, i) => nextDate(today, i))
  const end = Math.min(utcOf(nextDate(today, forecastDays), timeZone), steps[steps.length - 1].t + HOUR)
  const first = Math.floor(steps[0].t / HOUR) * HOUR
  const stamps: number[] = []
  for (let t = first; t < end; t += HOUR) stamps.push(t)
  if (!stamps.length) throw new Error('MET: no hours in range')

  const at = (key: string, circular = false) => stamps.map((t) => instantAt(steps, t, key, circular))
  const periods = stamps.map((t) => periodEnding(steps, byTime, t))
  const temperature = at('air_temperature')
  const precip = periods.map((p) => p?.precip ?? null)
  const codes = periods.map((p) => symbolCode(p?.symbol))
  const imsAt = (t: number) => ims?.hours.get(t) ?? null
  const chance = stamps.map((t) => imsAt(t)?.chance ?? null)
  // The mean wind: the IMS city's where it has one. Scored in the 2–7 Dec 2026 storm (source_ranking.md), MET's wind ran
  // 4.5–5.3 km/h too strong at the stations, while the IMS hourly wind tied the app's.
  const windKmh = at('wind_speed').map((v, i) => imsAt(stamps[i])?.wind ?? round(kmh(v)))
  // The IMS city's gust, never below the mean wind at the place (two sources: a gust is at least the mean wind).
  const gusts = stamps.map((t, i) => {
    const gust = imsAt(t)?.gust ?? null
    return gust === null ? null : Math.max(gust, windKmh[i] ?? 0)
  })
  const times = stamps.map((t) => localStamp(t, timeZone))

  const hourly: Record<string, unknown[]> = {
    time: times,
    [`temperature_2m${SUFFIX}`]: temperature.map((v) => round(v)),
    [`precipitation${SUFFIX}`]: precip.map((v) => round(v, 2)),
    [`weather_code${SUFFIX}`]: codes,
    [`cloud_cover${SUFFIX}`]: at('cloud_area_fraction').map((v) => round(v, 0)),
    [`cloud_cover_low${SUFFIX}`]: at('cloud_area_fraction_low').map((v) => round(v, 0)),
    [`cloud_cover_mid${SUFFIX}`]: at('cloud_area_fraction_medium').map((v) => round(v, 0)),
    [`cloud_cover_high${SUFFIX}`]: at('cloud_area_fraction_high').map((v) => round(v, 0)),
    [`wind_speed_10m${SUFFIX}`]: windKmh,
    [`wind_direction_10m${SUFFIX}`]: at('wind_from_direction', true).map((v) => round(v, 0)),
    [`relative_humidity_2m${SUFFIX}`]: at('relative_humidity').map((v) => round(v, 0)),
  }
  const hourlyUnits: Record<string, string> = {
    time: 'iso8601', [`temperature_2m${SUFFIX}`]: '°C', [`precipitation${SUFFIX}`]: 'mm',
    [`weather_code${SUFFIX}`]: 'wmo code', [`cloud_cover${SUFFIX}`]: '%', [`cloud_cover_low${SUFFIX}`]: '%',
    [`cloud_cover_mid${SUFFIX}`]: '%', [`cloud_cover_high${SUFFIX}`]: '%', [`wind_speed_10m${SUFFIX}`]: 'km/h',
    [`wind_direction_10m${SUFFIX}`]: '°', [`relative_humidity_2m${SUFFIX}`]: '%',
  }
  if (ims) {
    hourly[`precipitation_probability${SUFFIX}`] = chance
    hourly[`wind_gusts_10m${SUFFIX}`] = gusts
    hourlyUnits[`precipitation_probability${SUFFIX}`] = '%'
    hourlyUnits[`wind_gusts_10m${SUFFIX}`] = 'km/h'
  }

  // Each day from its own hours; the max and min also take MET's 6-hour extremes that lie wholly inside the day.
  const days = dates.map((date) => {
    const from = utcOf(date, timeZone), to = utcOf(nextDate(date), timeZone)
    const idx = stamps.flatMap((_, i) => times[i].startsWith(date) ? [i] : [])
    const extremes = steps.filter((s) => s.n6 && s.t >= from && s.t + 6 * HOUR <= to && s.t >= stamps[0])
    const sun = sunTimes(date, lat, lon)
    const sunStamp = (ms: number | null) => ms === null ? null : localStamp(Math.round(ms / 60_000) * 60_000, timeZone)
    const rain = idx.map((i) => precip[i]).filter((v): v is number => v !== null)
    return {
      date,
      code: maxOf(idx.map((i) => codes[i])),
      max: round(maxOf([...idx.map((i) => temperature[i]), ...extremes.map((s) => s.n6!.max)])),
      min: round(minOf([...idx.map((i) => temperature[i]), ...extremes.map((s) => s.n6!.min)])),
      sum: rain.length ? round(rain.reduce((a, b) => a + b, 0)) : null,
      chance: maxOf(idx.map((i) => chance[i])),
      gust: maxOf(idx.map((i) => gusts[i])),
      sunrise: sunStamp(sun.rise),
      sunset: sunStamp(sun.set),
    }
  })
  const daily: Record<string, unknown[]> = {
    time: dates,
    [`weather_code${SUFFIX}`]: days.map((d) => d.code),
    [`temperature_2m_max${SUFFIX}`]: days.map((d) => d.max),
    [`temperature_2m_min${SUFFIX}`]: days.map((d) => d.min),
    [`precipitation_sum${SUFFIX}`]: days.map((d) => d.sum),
    [`sunrise${SUFFIX}`]: days.map((d) => d.sunrise),
    [`sunset${SUFFIX}`]: days.map((d) => d.sunset),
  }
  const dailyUnits: Record<string, string> = {
    time: 'iso8601', [`weather_code${SUFFIX}`]: 'wmo code', [`temperature_2m_max${SUFFIX}`]: '°C',
    [`temperature_2m_min${SUFFIX}`]: '°C', [`precipitation_sum${SUFFIX}`]: 'mm', [`sunrise${SUFFIX}`]: 'iso8601',
    [`sunset${SUFFIX}`]: 'iso8601',
  }
  if (ims) {
    daily[`precipitation_probability_max${SUFFIX}`] = days.map((d) => d.chance)
    daily[`wind_gusts_10m_max${SUFFIX}`] = days.map((d) => d.gust)
    dailyUnits[`precipitation_probability_max${SUFFIX}`] = '%'
    dailyUnits[`wind_gusts_10m_max${SUFFIX}`] = 'km/h'
  }

  // "Now": the instant fields at this moment; the weather of the hour under way (the period ending at the next stamp).
  const nowStamp = Math.floor(now / 900_000) * 900_000
  const hourAhead = Math.ceil(now / HOUR) * HOUR
  const iNow = Math.max(0, stamps.indexOf(hourAhead))
  const value = (key: string, circular = false) => instantAt(steps, Math.max(nowStamp, steps[0].t), key, circular)
  const t = value('air_temperature')!
  const rh = value('relative_humidity')
  const windMs = value('wind_speed')
  const cover = value('cloud_area_fraction')
  const windNow = imsAt(stamps[iNow])?.wind ?? round(kmh(windMs)) ?? 0
  const apparent = numOr(byTime.get(Math.floor(Math.max(now, steps[0].t) / HOUR) * HOUR)?.d.apparent_air_temperature)
    ?? (rh !== null && windMs !== null ? apparentTemperature(t, rh, windMs) : t)
  const current = {
    time: localStamp(nowStamp, timeZone),
    interval: 900,
    temperature_2m: round(t),
    apparent_temperature: round(apparent),
    is_day: isDaylight(now, lat, lon) ? 1 : 0,
    // The code is required: an unknown symbol gives the dry code of the cover.
    weather_code: codes[iNow] ?? skyCode(cover ?? 0),
    cloud_cover: round(cover ?? 0, 0),
    cloud_cover_low: round(value('cloud_area_fraction_low'), 0),
    cloud_cover_mid: round(value('cloud_area_fraction_medium'), 0),
    cloud_cover_high: round(value('cloud_area_fraction_high'), 0),
    wind_speed_10m: windNow,
    // The app requires a gust "now". MET has none: the IMS city's gust for this hour when there is one, else the mean
    // wind itself as a stand-in (a gust is at least the mean wind; nothing is made up above it).
    wind_gusts_10m: Math.max(gusts[iNow] ?? 0, windNow),
    wind_direction_10m: round(value('wind_from_direction', true), 0),
    // Open-Meteo's current precipitation is the last 15 minutes: a quarter of the hour's amount.
    precipitation: round(precip[iNow] === null ? 0 : precip[iNow]! / 4, 2),
    relative_humidity_2m: round(rh, 0),
  }
  const currentUnits = {
    time: 'iso8601', interval: 'seconds', temperature_2m: '°C', apparent_temperature: '°C', is_day: '',
    weather_code: 'wmo code', cloud_cover: '%', cloud_cover_low: '%', cloud_cover_mid: '%', cloud_cover_high: '%',
    wind_speed_10m: 'km/h', wind_gusts_10m: 'km/h', wind_direction_10m: '°', precipitation: 'mm',
    relative_humidity_2m: '%',
  }

  const offset = offsetSeconds(now, timeZone)
  return {
    body: {
      latitude: lat,
      longitude: lon,
      generationtime_ms: 0,
      utc_offset_seconds: offset,
      timezone: timeZone,
      timezone_abbreviation: offsetName(offset),
      // MET's model height for the point; 0 only if MET gives none (the app warns of an unexpected height, no more).
      elevation: altitude ?? 0,
      source: 'met-norway',
      ...(ims ? { sourceIms: ims.city } : {}),
      current_units: currentUnits,
      current,
      hourly_units: hourlyUnits,
      hourly,
      daily_units: dailyUnits,
      daily,
    },
    updatedAt,
  }
}

/** MET's point and height, for choosing an IMS city before adapting. */
export function metPoint(met: unknown): { lat: number; lon: number; altitude: number | null } {
  const { lat, lon, altitude } = parseSteps(met)
  return { lat, lon, altitude }
}
