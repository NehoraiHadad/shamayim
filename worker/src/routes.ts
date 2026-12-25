/**
 * The Open-Meteo endpoints the app uses, and exactly which query parameters each may carry.
 * Anything outside this table is refused, so the Worker is not an open proxy.
 */

import { fetchNormalsYears, normalsQuery, reduceNormals } from './normals'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How one query parameter is checked; the order of `params` is the order in the cache key and upstream URL. */
export type ParamSpec =
  | { kind: 'coord'; axis: 'lat' | 'lon' }
  | { kind: 'coordList'; axis: 'lat' | 'lon' }
  | { kind: 'int'; min: number; max: number }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'list'; values: readonly string[] }
  | { kind: 'timezone' }
  | { kind: 'elevation' }

export interface Route {
  name: 'forecast' | 'land-weather' | 'air-quality' | 'elevation' | 'normals' | 'sky-ahead'
  upstream: string
  upstreamQuery?: (canonical: string) => string
  transform?: (body: string) => string
  params: Record<string, ParamSpec>
  required: readonly string[]
  /** Served from the shared cache without asking Open-Meteo while younger than this. */
  freshMs: number
  /** On an upstream failure, a cached copy up to this age is served instead (stale-if-error). */
  staleMs: number
  /** Upstream timeout for this route, ms (default: the Worker's). */
  timeoutMs?: number
  /** After a timeout, ask once more in the background with a longer one, so the next request finds a fresh copy. */
  retrySlow?: boolean
  /** Asks upstream itself (several requests merged into one answer) instead of one fetch of `upstream?query`. */
  upstreamFetch?: (url: string, get: (url: string) => Promise<Response>) => Promise<Response>
  /**
   * After an upstream failure with no copy to serve, the refusal is remembered this long and answered without asking
   * upstream again (a negative cache), so a place's every open does not spend the quota on a request bound to fail.
   */
  failureMs?: number
  /**
   * Also keep a durable copy (backup.ts, R2) and serve it up to this age when the Cache API has nothing usable left.
   * Only where the app cannot work without the answer.
   */
  backupMs?: number
  /**
   * On a failure, a copy older than this gives way to the last resort, and is served only if that fails too. Measured
   * (research/verification/results/source_ranking.md, storm re-score 8 Dec 2026): a 24 h old app forecast still beat
   * fresh MET Norway on temperature and wind, a 48 h old one no longer did, and MET was better on rain throughout.
   */
  preferCopyMs?: number
  /**
   * When upstream fails and no copy is left, answer from another source in the same shape (metno.ts: MET Norway, for
   * the forecast) before passing the refusal through.
   */
  lastResort?: 'metno'
}

const FORECAST_MODELS = ['icon_seamless', 'ecmwf_ifs025']
const CURRENT = [
  'temperature_2m', 'apparent_temperature', 'is_day', 'weather_code',
  'cloud_cover', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m',
  'precipitation', 'snowfall', 'visibility', 'relative_humidity_2m',
  // Cloud by layer: the moon shines through thin high cloud but not through low and mid cloud.
  'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high',
]
const HOURLY = [
  'temperature_2m', 'precipitation_probability', 'precipitation', 'weather_code',
  'cloud_cover', 'wind_speed_10m', 'wind_gusts_10m', 'relative_humidity_2m', 'snow_depth',
  'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high',
  // The canvas scene's world state: each hour's wind direction and visibility (app: `SCENE_HOURLY`).
  'wind_direction_10m', 'visibility',
  // Wind at the clouds' heights (cloud drift): 850, 700 and 300 hPa.
  'wind_speed_850hPa', 'wind_direction_850hPa', 'wind_speed_700hPa', 'wind_direction_700hPa',
  'wind_speed_300hPa', 'wind_direction_300hPa',
  // C10: the air at airliners' cruise (250 hPa, ~10.4 km): contrails by the Schmidt–Appleman criterion.
  'temperature_250hPa', 'relative_humidity_250hPa',
  // The storm's fuel and the height rain turns to snow at: how convective an hour's cloud is (CAPE, J/kg), and the
  // freezing level (m) the towers' tops glaciate above.
  'cape', 'freezing_level_height',
]
const DAILY = [
  'weather_code', 'temperature_2m_max', 'temperature_2m_min',
  'precipitation_probability_max', 'precipitation_sum', 'wind_gusts_10m_max',
  'sunrise', 'sunset',
]
const LAND_CURRENT = [
  'soil_moisture_0_to_1cm', 'soil_moisture_1_to_3cm', 'soil_moisture_3_to_9cm', 'soil_moisture_9_to_27cm',
]
const LAND_DAILY = ['rain_sum', 'showers_sum', 'snowfall_sum', 'precipitation_sum']
const AIR_HOURLY = ['pm10', 'dust', 'uv_index']

/** The app sends 41 points per elevation call; a little headroom, no more. */
export const MAX_ELEVATION_POINTS = 50
const LAT: ParamSpec = { kind: 'coord', axis: 'lat' }, LON: ParamSpec = { kind: 'coord', axis: 'lon' }
const ELEVATION: ParamSpec = { kind: 'elevation' }

export const ROUTES: Record<string, Route> = {
  '/v1/normals': {
    name: 'normals',
    upstream: 'https://archive-api.open-meteo.com/v1/archive',
    params: { latitude: LAT, longitude: LON },
    required: ['latitude', 'longitude'],
    freshMs: 365 * DAY,
    staleMs: Number.POSITIVE_INFINITY,
    upstreamQuery: normalsQuery,
    upstreamFetch: fetchNormalsYears,
    // Ten one-year requests two at a time (~0.6 s each): longer than the app waits (3 s), so the proxy finishes the
    // fetch and its writes under waitUntil and the next open finds the table.
    timeoutMs: 20_000,
    transform: reduceNormals,
    // A climate table never expires: the durable copy (R2) answers whenever the Cache API has lost it.
    backupMs: Number.POSITIVE_INFINITY,
    // Open-Meteo's archive refuses past 600 calls a minute (one table is ~261): ask again after 10 minutes, not at once.
    failureMs: 10 * MINUTE,
  },
  '/v1/forecast': {
    name: 'forecast',
    upstream: 'https://api.open-meteo.com/v1/forecast',
    params: {
      latitude: LAT,
      longitude: LON,
      // A GPS place asks at a point snapped to 0.01° with its own ground height, which Open-Meteo downscales the
      // temperature to (src/data/requestPoint.ts). Optional: installed apps from before it send none.
      elevation: ELEVATION,
      timezone: { kind: 'timezone' },
      models: { kind: 'list', values: FORECAST_MODELS },
      forecast_days: { kind: 'int', min: 1, max: 7 },
      past_days: { kind: 'int', min: 0, max: 1 },
      wind_speed_unit: { kind: 'enum', values: ['kmh'] },
      current: { kind: 'list', values: CURRENT },
      hourly: { kind: 'list', values: HOURLY },
      daily: { kind: 'list', values: DAILY },
      minutely_15: { kind: 'list', values: ['precipitation'] },
      forecast_minutely_15: { kind: 'int', min: 1, max: 16 },
    },
    required: ['latitude', 'longitude'],
    freshMs: 15 * MINUTE,
    staleMs: 12 * HOUR,
    // The app waits 8 s in all: 4 s here leaves time for the R2 copy and MET Norway (3 s) after a timeout. Open-Meteo
    // answers this query in well under a second when it answers at all (1 Dec 2026).
    timeoutMs: 4_000,
    retrySlow: true,
    // Open-Meteo answered mostly 503 for over a day (2026-11-30 to 12-01); the app says how old the data is.
    backupMs: 48 * HOUR,
    preferCopyMs: 24 * HOUR,
    // Then MET Norway in Open-Meteo's shape (docs/plans/forecast-fallback.md step 1).
    lastResort: 'metno',
  },
  /** Narrow living-land route: past 60d daily precip + current soil moisture only (never hourly). */
  '/v1/land-weather': {
    name: 'land-weather',
    upstream: 'https://api.open-meteo.com/v1/forecast',
    params: {
      latitude: LAT,
      longitude: LON,
      timezone: { kind: 'timezone' },
      models: { kind: 'list', values: FORECAST_MODELS },
      forecast_days: { kind: 'int', min: 1, max: 1 },
      past_days: { kind: 'int', min: 0, max: 60 },
      current: { kind: 'list', values: LAND_CURRENT },
      daily: { kind: 'list', values: LAND_DAILY },
    },
    required: ['latitude', 'longitude', 'forecast_days'],
    freshMs: 6 * HOUR,
    staleMs: 24 * HOUR,
  },
  '/v1/air-quality': {
    name: 'air-quality',
    upstream: 'https://air-quality-api.open-meteo.com/v1/air-quality',
    params: {
      latitude: LAT,
      longitude: LON,
      timezone: { kind: 'timezone' },
      forecast_days: { kind: 'int', min: 1, max: 2 },
      hourly: { kind: 'list', values: AIR_HOURLY },
    },
    required: ['latitude', 'longitude'],
    freshMs: 60 * MINUTE,
    staleMs: 12 * HOUR,
  },
  '/v1/elevation': {
    name: 'elevation',
    upstream: 'https://api.open-meteo.com/v1/elevation',
    params: {
      latitude: { kind: 'coordList', axis: 'lat' },
      longitude: { kind: 'coordList', axis: 'lon' },
    },
    required: ['latitude', 'longitude'],
    freshMs: 30 * DAY,
    // Terrain does not change: any cached copy beats an error.
    staleMs: Number.POSITIVE_INFINITY,
  },
}

export function routeFor(pathname: string): Route | null {
  return Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : null
}
