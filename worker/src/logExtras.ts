/**
 * Two more sources for the forecast log (forecastLog.ts), at the IMS cities that stand within 3 km of an IMS station,
 * where the scorecard can verify them (research/verification/scorecard_log.py, its 3 km match):
 *  - the IMS site's hourly city forecast (`full_forecast_data/<lid>`): the only hourly IMS chance of rain and gusts.
 *    It changes twice a day (08 and 20 local), so it is logged on the 06 and 18 UTC issues only.
 *  - MET Norway (ECMWF ~9 km, the Worker's fallback source, metno.ts): logged on the 00 and 12 UTC issues, after
 *    ECMWF's main runs.
 * Each issue then makes at most 3 + 39 requests: the free plan allows 50 subrequests per invocation.
 * Plan: docs/plans/forecast-fallback.md step 2. Added 1 Dec 2026, so that the 2–7 Dec storm is in the log.
 */
import { IMS_CITIES } from './imsCities'
import { IMS_UA } from './imsCityPortal'
import { MET_UA, metUrl } from './metno'

/** IMS city ids (`c<id>` in the log) within 3 km of an IMS station (stations.csv), 1 Dec 2026. */
export const LOG_CITY_IDS = [
  702, 84, 221, 217, 8, 31, 711, 213, 703, 705, 76, 48, 204, 275, 219, 1, 223, 244, 207, 227, 44, 78, 50, 203, 245,
  33, 37, 243, 64, 54, 718, 40, 60, 202, 236, 27, 273, 15, 224,
] as const

/** Hours ahead kept per source: the scorecard's three days. */
const HOURS = 72
const CONCURRENCY = 6

/** The sources an issue at this UTC hour logs (the cron runs at 00:40, 06:40, 12:40 and 18:40 UTC). */
export function extrasAt(utcHour: number): { ims: boolean; met: boolean } {
  const near = (h: number) => Math.min((utcHour - h + 24) % 24, (h - utcHour + 24) % 24) <= 1 // within an hour of h
  return { ims: near(6) || near(18), met: near(0) || near(12) }
}

async function mapLimited<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await run(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker))
  return out
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * One IMS city's hours from now on: [local time "YYYY-MM-DD HH:MM", rain chance %, gust km/h, temperature °C,
 * humidity %, wind km/h, rain mm, IMS weather code, created]. `created` is kept: rows for later days can be days old.
 */
export function imsCityRows(json: unknown, fromLocal: string): (string | number | null)[][] {
  const data = (json as { data?: Record<string, { hourly?: Record<string, Record<string, unknown>> }> & { forecast_data?: unknown } })?.data
  const days = (data?.forecast_data ?? data) as Record<string, { hourly?: Record<string, Record<string, unknown>> }> | undefined
  if (!days || typeof days !== 'object') throw new Error('IMS: no forecast days')
  const rows: (string | number | null)[][] = []
  for (const day of Object.values(days)) {
    for (const h of Object.values(day?.hourly ?? {})) {
      const time = String(h?.forecast_time ?? '').slice(0, 16)
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(time) || time < fromLocal) continue
      rows.push([time, num(h.rain_chance), num(h.gust_speed), num(h.precise_temperature ?? h.temperature),
        num(h.relative_humidity), num(h.wind_speed), num(h.rain), num(h.weather_code), String(h.created ?? '') || null])
    }
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  return rows.slice(0, HOURS)
}

/** Israel local "YYYY-MM-DD HH:00" of an instant (the IMS files' clock). */
function israelHour(ms: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  }).formatToParts(ms).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:00`
}

export async function imsCitiesLog(f: typeof fetch, now: number, errors: string[]): Promise<Record<string, unknown>> {
  const from = israelHour(now)
  const out: Record<string, unknown> = {}
  await mapLimited(LOG_CITY_IDS, async (id) => {
    try {
      const res = await f(`https://ims.gov.il/he/full_forecast_data/${id}`, {
        headers: { Accept: 'application/json', 'User-Agent': IMS_UA }, signal: AbortSignal.timeout(20_000),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      out[`c${id}`] = imsCityRows(await res.json(), from)
    } catch (err) { errors.push(`imsCity c${id}: ${String(err)}`) }
  })
  return out
}

/**
 * One MET answer as hourly columns from its first step: time0 (UTC ISO), temperature °C, rain mm in the hour ending
 * at the step's end (MET's next_1_hours), cloud total/low/mid/high %, humidity %, wind km/h. Hourly steps only
 * (MET's first ~65 h), at most HOURS.
 */
export function metColumns(json: unknown): Record<string, unknown> {
  const steps = ((json as { properties?: { timeseries?: unknown[] } })?.properties?.timeseries ?? []) as {
    time: string; data: { instant?: { details?: Record<string, number> }; next_1_hours?: { details?: Record<string, number> } }
  }[]
  const hourly = steps.filter((s) => s.data?.next_1_hours).slice(0, HOURS)
  if (!hourly.length) throw new Error('MET: no hourly steps')
  const col = (read: (s: (typeof hourly)[number]) => number | undefined) => hourly.map((s) => {
    const v = read(s)
    return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null
  })
  const d = (k: string) => col((s) => s.data.instant?.details?.[k])
  return {
    time0: hourly[0].time,
    temperature: d('air_temperature'),
    precipitation: col((s) => s.data.next_1_hours?.details?.precipitation_amount),
    cloud: d('cloud_area_fraction'), cloudLow: d('cloud_area_fraction_low'),
    cloudMid: d('cloud_area_fraction_medium'), cloudHigh: d('cloud_area_fraction_high'),
    humidity: d('relative_humidity'),
    wind: col((s) => { const v = s.data.instant?.details?.wind_speed; return v === undefined ? undefined : v * 3.6 }),
  }
}

export async function metLog(f: typeof fetch, errors: string[]): Promise<Record<string, unknown>> {
  const byId = new Map(IMS_CITIES.map(([lid, , lat, lon]) => [lid, { lat, lon }]))
  const out: Record<string, unknown> = {}
  await mapLimited(LOG_CITY_IDS, async (id) => {
    const at = byId.get(id)
    if (!at) return
    try {
      const res = await f(metUrl(at.lat, at.lon), {
        headers: { Accept: 'application/json', 'User-Agent': MET_UA }, signal: AbortSignal.timeout(20_000),
      })
      if (!res.ok) throw new Error(`${res.status}`)
      out[`c${id}`] = metColumns(await res.json())
    } catch (err) { errors.push(`met c${id}: ${String(err)}`) }
  })
  return out
}
