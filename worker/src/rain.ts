import type { RainReport, RainStatus, CabriRain, Measurement } from '../../src/domain/rainfall'
import { GROUND_KM, GROUND_MAX_AGE_MS, kmBetween } from './ground'
import { inIsraelBox } from './imsCityPortal'
import { localStamp, nextDate } from './localTime'
import { imsRain } from './rainIms'
import { mm } from './rainValue'
import { readStored, writeStored, type SharedCache } from './store'

export interface RainDeps {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  now: () => number
  cache: SharedCache
  origin: string
  waitUntil: (p: Promise<unknown>) => void
}

export type { RainReport, RainStatus, ImsRain, CabriRain, Measurement } from '../../src/domain/rainfall'

export type Gauge<T> = { lat: number; lon: number; data: Omit<T, 'distanceKm'> }

const CABRI = 'https://rain.cabri.org.il'
// A Worker sends no User-Agent of its own; a site's bot shield can refuse such a request (the משקעים read worked from
// elsewhere and failed only from the Worker, 2026-12-18).
const AGENT = { 'User-Agent': 'shamayim-weather/1 (+https://shamayim.nehoraihadad.com)', Accept: 'application/json, text/javascript, */*' }
type Location = { id: number; lat: number; lng: number; active: boolean; name: string; slug: string }
type Row = { id: number; day: unknown; monthCum: unknown; seasonCum: unknown; trace: boolean }

/**
 * Read only the two public queries used by the national summary at /Cabri/Summary.
 * Get the site's publishable key from its current config (no user session, no eval).
 * Never follow arbitrary URLs from config or store the key with the readings.
 */
async function cabriRain(deps: RainDeps): Promise<Gauge<CabriRain>[]> {
  const signal = AbortSignal.timeout(7500)
  const config = await deps.fetch(CABRI + '/config.js', { signal, headers: AGENT })
  if (!config.ok) throw new Error('Cabri config.js: ' + config.status)
  const source = await config.text()
  const base = /\bsupabaseUrl\s*:\s*['"](https:\/\/[a-z0-9]+\.supabase\.co)['"]/.exec(source)?.[1]
  const key = /\bsupabaseKey\s*:\s*['"](sb_publishable_[\w-]+)['"]/.exec(source)?.[1]
  if (!base || !key) throw new Error('Cabri: missing public configuration')
  async function query<T>(name: string, body: string, apikey: string) {
    const res = await deps.fetch(base + '/rest/v1/rpc/' + name, {
      // Never follow a redirect: 'manual' hands it back as a 3xx, not ok, so it fails below. ('error' throws on every
      // request in the Workers runtime without the fetch_redirect_error compatibility flag.)
      signal, method: 'POST', body, redirect: 'manual',
      headers: { ...AGENT, apikey, 'Content-Type': 'application/json' },
    })
    if (!res.ok) throw new Error('Cabri ' + name + ': ' + res.status)
    return res.json<T>()
  }
  const [locations, summary] = await Promise.all([
    query<Location[]>('get_locations', '{}', key),
    query<{ date: string; rows: Row[] }>('get_summary', '{"p_date":null}', key),
  ])
  const date = summary.date
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || nextDate(date, 0) !== date) throw new Error('Cabri: invalid date')
  const sites = new Map(locations.filter(s => s?.active === true).map(s => [s.id, s]))
  const day = date.split('-').reverse().join('/')
  const gauges: Gauge<CabriRain>[] = []
  for (const row of summary.rows) {
    const site = sites.get(row?.id)
    if (!site || typeof site.slug !== 'string' || typeof site.name !== 'string' || !site.name.trim() || !/^[\w-]+$/.test(site.slug)) continue
    if (!Number.isFinite(site.lat) || !Number.isFinite(site.lng) || !inIsraelBox(site.lat, site.lng)) continue
    const dayMm = mm(row.day), monthMm = mm(row.monthCum), seasonMm = mm(row.seasonCum)
    const trace = row.trace === true && !dayMm
    if (dayMm == null && monthMm == null && seasonMm == null && !trace) continue
    gauges.push({ lat: site.lat, lon: site.lng, data: {
      station: site.name, date, dayMm, trace, monthMm, seasonMm, url: CABRI + '/' + site.slug + '/Date/' + day,
    } })
  }
  return gauges
}

// The whole network shares one small cache entry per provider, independent of the
// requested coordinates. Collapse concurrent misses, including on workers.dev.
const pending = new Map<string, Promise<string>>()

async function network<T extends Measurement>(
  deps: RainDeps, source: string, seconds: number, get: (deps: RainDeps) => Promise<Gauge<T>[]>,
): Promise<Gauge<T>[]> {
  const key = deps.origin + '/__rain/v1/' + source
  const keep = seconds * 1000
  const fresh = (s: { fetchedAt: number }) => deps.now() - s.fetchedAt < keep
  const hit = await readStored(deps.cache, key, fresh).catch(() => null)
  if (hit && fresh(hit)) return JSON.parse(hit.body)
  let promise = pending.get(key)
  if (!promise) {
    promise = get(deps).then(rows => {
      if (!rows.length) throw new Error(source + ': no measurements')
      const body = JSON.stringify(rows)
      const stored = { status: 200, body, contentType: 'application/json', fetchedAt: deps.now() }
      deps.waitUntil(writeStored(deps.cache, key, stored, keep).catch(() => undefined))
      return body
    }).finally(() => pending.delete(key))
    pending.set(key, promise)
  }
  return JSON.parse(await promise)
}

function nearest<T extends Measurement>(
  rows: Gauge<T>[], lat: number, lon: number, valid: (row: Omit<T, 'distanceKm'>) => boolean,
): [T | null, RainStatus] {
  let best: Gauge<T> | undefined, distance = Infinity
  let available = false
  for (const row of rows) {
    if (!valid(row.data)) continue
    available = true
    const km = kmBetween(row.lat, row.lon, lat, lon)
    if (km <= GROUND_KM && km < distance) { best = row; distance = km }
  }
  if (!best) return [null, available ? 'no-coverage' : 'unavailable']
  return [{ ...best.data, distanceKm: Math.round(distance * 10) / 10 } as T, 'ok']
}

/** A network that failed reports no gauges, and says why in the Worker's log (it used to fail without a word). */
const failed = (source: string) => (error: unknown) => {
  console.warn(`rain: ${source} failed: ${error instanceof Error ? error.message : String(error)}`)
  return []
}

export async function rainAt(lat: number, lon: number, deps: RainDeps): Promise<RainReport> {
  if (!inIsraelBox(lat, lon)) {
    return { ims: null, cabri: null, status: { ims: 'no-coverage', cabri: 'no-coverage' } }
  }
  const [rolling, daily] = await Promise.all([
    network(deps, 'ims', 600, imsRain).catch(failed('ims')),
    network(deps, 'cabri', 1800, cabriRain).catch(failed('cabri')),
  ])
  const now = deps.now(), today = localStamp(now, 'Asia/Jerusalem').slice(0, 10)
  const oldest = nextDate(today, -2)
  const [ims, imsStatus] = nearest(rolling, lat, lon, row => {
    const age = now - Date.parse(row.observedAt)
    return age >= 0 && age <= GROUND_MAX_AGE_MS
  })
  const [cabri, cabriStatus] = nearest(daily, lat, lon, row => row.date >= oldest && row.date <= today)
  return { ims, cabri, status: { ims: imsStatus, cabri: cabriStatus } }
}
