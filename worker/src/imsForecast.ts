/**
 * IMS forecasts for the app's blend (docs/plans/ims-blend.md; measured in research/verification/ims_blend_choices.py).
 *
 * Once an hour (the live cron) the Worker reads the two public IMS forecast files, the 6-hourly city forecasts and
 * the hourly INCA model, keeps the next 80 hours of temperature, humidity and wind at each point, and stores them in
 * KV. `/v1/ims?latitude=…&longitude=…` answers with the points within NEAR_KM of a place; the app does the blending.
 * Nothing is answered from a run older than IMS_MAX_AGE_MS: the IMS does not promise continuity, and the app then
 * shows its own blend (the terms' fallback).
 */
import { parseCities, parseInca } from './forecastLog'
import { IMS_HEIGHTS } from './imsHeights'
import type { KV } from './live'

const HOUR = 3600_000
const XML = 'https://ims.gov.il/sites/default/files/ims_data/xml_files'
/** The KV key of the latest run. */
export const IMS_KEY = 'imsForecast'
/** Points this far from a place are answered (the app's widest taper ends here). */
export const NEAR_KM = 12
/** `/v1/ims` answers nothing from a run older than this. */
export const IMS_MAX_AGE_MS = 12 * HOUR
/** Steps kept: from an hour back to this far ahead (the blend covers today to the day after). */
const AHEAD_MS = 80 * HOUR
const KMH = 3.6

/** One forecast step: UTC epoch ms, temperature °C, relative humidity %, wind km/h. */
export type ImsStep = [time: number, temperature: number | null, humidity: number | null, wind: number | null]

export interface ImsPoint {
  id: string
  source: 'city' | 'inca'
  lat: number
  lon: number
  /** Ground height, m (imsHeights.ts), or null where unknown. */
  height: number | null
  steps: ImsStep[]
}

export interface ImsRun {
  at: number
  issued: { city: string | null; inca: string | null }
  points: ImsPoint[]
}

export interface ImsAnswer {
  at: number | null
  issued: ImsRun['issued'] | null
  points: (ImsPoint & { km: number })[]
}

/**
 * One formatter, made once: building an Intl.DateTimeFormat costs far more than using one, and the city file has
 * ~5,000 steps, two offsets each — that was most of the hourly cron's CPU (0.7–0.9 s of it measured in Node, the cron
 * stopped for its CPU 14 times on 11–16 Dec 2026).
 */
let jerusalem: Intl.DateTimeFormat | null = null
/** Offsets by whole UTC hour (Israel's offset changes only on the hour); kept small. */
const offsets = new Map<number, number>()

/** Israel civil time's offset from UTC at an instant, ms. */
function jerusalemOffset(ms: number): number {
  const hour = Math.floor(ms / HOUR)
  const known = offsets.get(hour)
  if (known !== undefined) return known
  jerusalem ??= new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
  const at = hour * HOUR
  const parts = Object.fromEntries(jerusalem.formatToParts(at).map((p) => [p.type, p.value]))
  const offset = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - at
  if (offsets.size > 2000) offsets.clear()
  offsets.set(hour, offset)
  return offset
}

/** The city file's "YYYY-MM-DD HH:MM:SS", Israel civil time, as UTC epoch ms. */
export function cityTime(label: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(label)
  if (!m) return null
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  return asUtc - jerusalemOffset(asUtc - jerusalemOffset(asUtc))
}

/** INCA's "DD/MM/YYYY H:MM UTC" as epoch ms. */
export function incaTime(label: string): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})/.exec(label)
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]) : null
}

const val = (v: string | number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function keep(steps: ImsStep[], now: number): ImsStep[] {
  return steps.filter(([t]) => t >= now - HOUR && t <= now + AHEAD_MS)
}

/** The run from the two files' text (either may be missing). */
export function buildRun(cityXml: string | null, incaXml: string | null, now: number): ImsRun {
  const points: ImsPoint[] = []
  const issued: ImsRun['issued'] = { city: null, inca: null }
  if (cityXml) {
    const c = parseCities(cityXml)
    issued.city = c.issued || null
    for (const p of c.points) {
      const steps = keep(p.steps.flatMap((s) => {
        const t = cityTime(String(s[0]))
        return t === null ? [] : [[t, val(s[1]), val(s[2]), val(s[3])] as ImsStep]  // city wind is km/h
      }), now)
      if (steps.length) points.push({ id: p.id, source: 'city', lat: p.lat, lon: p.lon, height: IMS_HEIGHTS[p.id] ?? null, steps })
    }
  }
  if (incaXml) {
    const i = parseInca(incaXml)
    issued.inca = i.issued || null
    for (const p of i.points) {
      const steps = keep(p.steps.flatMap((s) => {
        const t = incaTime(String(s[0]))
        const wind = val(s[3])
        return t === null ? [] : [[t, val(s[1]), val(s[2]), wind === null ? null : Math.round(wind * KMH * 10) / 10] as ImsStep]
      }), now)
      if (steps.length) points.push({ id: p.id, source: 'inca', lat: p.lat, lon: p.lon, height: IMS_HEIGHTS[p.id] ?? null, steps })
    }
  }
  return { at: now, issued, points }
}

async function getText(f: typeof fetch, url: string, encoding: string): Promise<string> {
  const res = await f(url, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return new TextDecoder(encoding).decode(await res.arrayBuffer())
}

/**
 * Reads both files and stores the run. A file that fails keeps the other; when both fail the last good run is left
 * in place (it ages out of `/v1/ims` by itself).
 */
export async function refreshImsForecast(deps: { kv: KV; fetch: typeof fetch; now: () => number }): Promise<ImsRun | null> {
  const [city, inca] = await Promise.all([
    getText(deps.fetch, `${XML}/isr_cities_1week_6hr_forecast.xml`, 'utf-8').catch((err) => { console.warn(`[ims] ${err}`); return null }),
    getText(deps.fetch, `${XML}/IMS_001.xml`, 'iso-8859-1').catch((err) => { console.warn(`[ims] ${err}`); return null }),
  ])
  if (city === null && inca === null) return null
  const run = buildRun(city, inca, deps.now())
  if (!run.points.length) return null
  await deps.kv.put(IMS_KEY, JSON.stringify(run))
  return run
}

function km(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dy = (lat2 - lat1) * 111.2
  const dx = (lon2 - lon1) * 111.2 * Math.cos(((lat1 + lat2) / 2) * Math.PI / 180)
  return Math.hypot(dx, dy)
}

/** The points within NEAR_KM of a place, nearest first, with the steps still ahead. */
export function imsFor(run: ImsRun | null, lat: number, lon: number, now: number): ImsAnswer {
  if (!run || now - run.at > IMS_MAX_AGE_MS) return { at: null, issued: null, points: [] }
  const points = run.points
    .map((p) => ({ ...p, km: Math.round(km(lat, lon, p.lat, p.lon) * 100) / 100, steps: keep(p.steps, now) }))
    .filter((p) => p.km <= NEAR_KM && p.steps.length)
    .sort((a, b) => a.km - b.km)
  return { at: run.at, issued: run.issued, points }
}
