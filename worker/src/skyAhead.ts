/**
 * `/v1/sky-ahead?latitude=…&longitude=…&timezone=…`: the models' own cloud map around a place for the day ahead (plan
 * `docs/plans/sky-now.md`, B2). The app takes the spatial departures of this ring from its own centre and adds them
 * to its corrected cover at the place, so a band forecast to the north is drawn to the north.
 *
 * - Places are snapped to a 0.2° grid (about 22 by 19 km here), so everyone nearby shares one answer; the app places the
 *   ring from the grid point (`centre`) itself. The ring reaches 40 km, so a shared centre up to ~11 km off is ample.
 * - One multi-location `/v1/forecast` call asks for the grid point and a ring of 8 directions (north first, clockwise)
 *   at 15 and 40 km: 17 points. The models' own grids are ~7 km (ICON-EU) and ~25 km (IFS), so more rings add
 *   little. Hourly total, low, mid and high cover from both of the app's models, for 2 days.
 * - The answer is compact: the hour times, then per model and per layer one row a point (centre first, then the 10 km
 *   ring, the 25 and the 50 km ring, each north first and clockwise), one whole percent (or null) an hour.
 *   The two models are blended in the app, not here: the app's cloud weights depend on where the place is
 *   (`CLOUD_ICON_WEIGHT` inside the calibrated region), and keeping both lets the replay score them apart.
 *
 * Cost: Open-Meteo counts every location of a multi-location call, and a location as one call per 10 variables
 * (4 covers × 2 models = 8) and per 14 days (2). So one refresh is 17 calls. The models run every 3 h (ICON) and 6 h
 * (IFS), so a copy stays fresh for 3 h: at most 8 refreshes, 136 calls a day per grid cell in use.
 * The whole route also keeps to a daily budget (`DAILY_BUDGET` calls, counted per UTC day in the shared cache): past
 * it, no refresh goes upstream, a stale copy is served while there is one (12 h), else a 429, and the app falls back
 * to its own cover. The budget protects the app's own forecast, which draws on the same free 10 000 calls a day.
 */
import { proxy, cacheKey, type ProxyDeps } from './proxy'
import type { Route } from './routes'
import { boxAt } from './sky'
import { plain } from './plain'
import { canonicalQuery } from './validate'

export const SKY_AHEAD_PATH = '/v1/sky-ahead'
/** The shared grid places are snapped to (degrees). */
export const GRID_DEG = 0.2
/** The rings' distances (km) from the grid point; 8 directions each, north first, clockwise. */
export const RING_KM = [15, 40] as const
export const DIRECTIONS = 8
export const LAYERS = ['total', 'low', 'mid', 'high'] as const
const COLUMN = { total: 'cloud_cover', low: 'cloud_cover_low', mid: 'cloud_cover_mid', high: 'cloud_cover_high' } as const
const MODELS = { icon: 'icon_seamless', ecmwf: 'ecmwf_ifs025' } as const

const HOUR = 3_600_000
/** Km a degree of latitude, and of longitude at the equator (a sphere is ample at 50 km). */
const KM_PER_DEG = 111.195

export interface RingPoint { lat: number; lon: number; east: number; north: number }

type Rows = (number | null)[][]
export interface SkyAhead {
  centre: { lat: number; lon: number }
  ringKm: readonly number[]
  directions: number
  /** Local wall-clock hours in the asked time zone, as the app's forecast has them. */
  times: string[]
  /** Per model, per layer: one row a point, one value (%) an hour. */
  icon: Record<(typeof LAYERS)[number], Rows>
  ecmwf: Record<(typeof LAYERS)[number], Rows>
}

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places

/** The grid point a place shares its answer with. */
export function gridCentre(lat: number, lon: number): { lat: number; lon: number } {
  const steps = Math.round(1 / GRID_DEG)
  return { lat: Math.round(lat * steps) / steps, lon: Math.round(lon * steps) / steps }
}

/** The 17 points: the grid point, then each ring north first and clockwise. */
export function ringPoints(centre: { lat: number; lon: number }): RingPoint[] {
  const points: RingPoint[] = [{ ...centre, east: 0, north: 0 }]
  const cos = Math.cos((centre.lat * Math.PI) / 180)
  for (const km of RING_KM) {
    for (let d = 0; d < DIRECTIONS; d++) {
      const bearing = (2 * Math.PI * d) / DIRECTIONS
      const east = km * Math.sin(bearing), north = km * Math.cos(bearing)
      points.push({ lat: round(centre.lat + north / KM_PER_DEG, 4), lon: round(centre.lon + east / (KM_PER_DEG * cos), 4),
        east: round(east, 3), north: round(north, 3) })
    }
  }
  return points
}

/** The upstream query for a canonical `latitude=…&longitude=…&timezone=…` of a grid point. */
export function upstreamQuery(canonical: string): string {
  const query = new URLSearchParams(canonical)
  const points = ringPoints({ lat: Number(query.get('latitude')), lon: Number(query.get('longitude')) })
  const out = new URLSearchParams({
    latitude: points.map((p) => p.lat).join(','),
    longitude: points.map((p) => p.lon).join(','),
    hourly: LAYERS.map((l) => COLUMN[l]).join(','),
    models: Object.values(MODELS).join(','),
    forecast_days: '2',
    timezone: query.get('timezone') ?? 'GMT',
  })
  return out.toString()
}

const cell = (v: unknown): number | null => {
  if (v === null || v === undefined) return null
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Invalid value')
  return Math.round(Math.min(100, Math.max(0, v)))
}

/** Open-Meteo's multi-location answer (an array of 25 locations) as the compact answer; throws on any other shape. */
export function compact(body: string, centre: { lat: number; lon: number }): string {
  const raw = JSON.parse(body) as unknown
  const count = 1 + RING_KM.length * DIRECTIONS
  if (!Array.isArray(raw) || raw.length !== count) throw new Error('Expected one answer a point')
  let times: string[] | null = null
  const empty = () => ({ total: [], low: [], mid: [], high: [] }) as Record<(typeof LAYERS)[number], Rows>
  const out = { icon: empty(), ecmwf: empty() }
  for (const location of raw as { hourly?: Record<string, unknown> }[]) {
    const hourly = location?.hourly
    const time = hourly?.time
    if (!hourly || !Array.isArray(time) || !time.every((t) => typeof t === 'string')) throw new Error('Missing hours')
    if (times === null) times = time as string[]
    else if (time.length !== times.length || time.some((t, i) => t !== times![i])) throw new Error('Hours differ')
    for (const model of ['icon', 'ecmwf'] as const) {
      for (const layer of LAYERS) {
        const column = hourly[`${COLUMN[layer]}_${MODELS[model]}`]
        // A model that does not cover a point answers nulls; one missing altogether is nulls too.
        const values = Array.isArray(column) ? column : []
        if (Array.isArray(column) && column.length !== time.length) throw new Error('Column length')
        out[model][layer].push(time.map((_, i) => cell(values[i])))
      }
    }
  }
  const answer: SkyAhead = { centre, ringKm: RING_KM, directions: DIRECTIONS, times: times ?? [], ...out }
  return JSON.stringify(answer)
}

const QUERY_ROUTE: Route = {
  name: 'sky-ahead',
  upstream: 'https://api.open-meteo.com/v1/forecast',
  params: { latitude: { kind: 'coord', axis: 'lat' }, longitude: { kind: 'coord', axis: 'lon' }, timezone: { kind: 'timezone' } },
  required: ['latitude', 'longitude'],
  freshMs: 3 * HOUR,
  staleMs: 12 * HOUR,
}

/** Upstream calls (as Open-Meteo counts them) this route may spend in a UTC day, all grid cells together. */
export const DAILY_BUDGET = 3000
/** Calls one refresh costs: one per point (8 variables and 2 days each fit in one call). */
export const REFRESH_CALLS = 1 + RING_KM.length * DIRECTIONS
const budgetKey = (now: number) => `https://budget.shamayim/sky-ahead/${new Date(now).toISOString().slice(0, 10)}`

/**
 * `fetch` that first spends `REFRESH_CALLS` from the day's budget, or answers a 429 without asking upstream (the proxy
 * then serves a stale copy if it has one). The count lives in the shared cache, so it is per data centre and a little
 * loose under races: a guard, not an exact meter. It is deliberately not KV, whose free writes are few.
 */
export function budgeted(deps: ProxyDeps): ProxyDeps {
  return {
    ...deps,
    fetch: async (input, init) => {
      const key = budgetKey(deps.now())
      const spent = Number(await (await deps.cache.match(key))?.text()) || 0
      if (spent + REFRESH_CALLS > DAILY_BUDGET) {
        return new Response(JSON.stringify({ error: true, reason: 'Daily budget of the models’ map spent' }),
          { status: 429, headers: { 'Content-Type': 'application/json' } })
      }
      await deps.cache.put(key, new Response(String(spent + REFRESH_CALLS), { headers: { 'Cache-Control': 'max-age=172800' } }))
      return deps.fetch(input, init)
    },
  }
}

/** The route for one grid point: the ring asked upstream, the answer compacted (`proxy` caches and coalesces it). */
export function skyAheadRoute(centre: { lat: number; lon: number }): Route {
  return { ...QUERY_ROUTE, upstreamQuery, transform: (body) => compact(body, centre) }
}

/**
 * The canonical query of a request: the grid point and the time zone (default GMT), or why it is refused. Only places
 * the observed map covers (`boxAt`) are served: the ring is for handing over from it, and it bounds the quota.
 */
export function skyAheadQuery(params: URLSearchParams): { ok: true; query: string; centre: { lat: number; lon: number } }
  | { ok: false; reason: string } {
  const checked = canonicalQuery(QUERY_ROUTE, params)
  if (!checked.ok) return checked
  const given = new URLSearchParams(checked.query)
  const lat = Number(given.get('latitude')), lon = Number(given.get('longitude'))
  if (!boxAt(lat, lon)) return { ok: false, reason: 'The models’ map covers Israel and the area around it only' }
  const centre = gridCentre(lat, lon)
  const query = new URLSearchParams({ latitude: String(centre.lat), longitude: String(centre.lon),
    timezone: given.get('timezone') ?? 'GMT' })
  return { ok: true, query: query.toString(), centre }
}

/** `/v1/sky-ahead`: 400 for a bad or outside place, else the shared, cached answer of its grid point. */
export async function skyAhead(url: URL, deps: ProxyDeps): Promise<Response> {
  const checked = skyAheadQuery(url.searchParams)
  if (!checked.ok) return plain(400, checked.reason)
  return proxy(skyAheadRoute(checked.centre), checked.query, cacheKey(url.origin, SKY_AHEAD_PATH, checked.query), budgeted(deps))
}
