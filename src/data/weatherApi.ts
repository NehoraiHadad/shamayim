/**
 * Where weather data comes from. With `VITE_WEATHER_API_BASE` set at build time the app calls the Shamayim Worker
 * (`worker/`), a shared cache in front of Open-Meteo; without it, Open-Meteo directly (local dev, tests).
 */

export type WeatherEndpoint = 'forecast' | 'land-weather' | 'air-quality' | 'elevation'

const OPEN_METEO: Record<WeatherEndpoint, string> = {
  forecast: 'https://api.open-meteo.com/v1/forecast',
  'land-weather': 'https://api.open-meteo.com/v1/forecast',
  'air-quality': 'https://air-quality-api.open-meteo.com/v1/air-quality',
  elevation: 'https://api.open-meteo.com/v1/elevation',
}

const rootOf = (base: string | undefined) => base?.trim().replace(/\/+$/, '')

/** The endpoint URL for `query`; `base` defaults to the build-time variable, read at call time. */
export function weatherUrl(endpoint: WeatherEndpoint, query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string {
  const root = rootOf(base)
  const path = root ? `${root}/v1/${endpoint}` : OPEN_METEO[endpoint]
  return `${path}?${query}`
}

/**
 * Climate normals exist only through the Worker, which reduces 30 years of archive data to a small table.
 * Without a Worker base there are none (null), and the sentence simply does not compare with normal.
 */
export function normalsUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root ? `${root}/v1/normals?${query}` : null
}

/** The IMS stations' live anomaly around a place exists only through the Worker (it holds the IMS token). */
export function liveUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root ? `${root}/v1/live?${query}` : null
}

/** The IMS city forecasts and INCA near a place exist only through the Worker (it reads and keeps the IMS files). */
export function imsUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root ? `${root}/v1/ims?${query}` : null
}

/** Where a style vote goes; only the Worker keeps them. */
export function styleVoteUrl(base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root ? `${root}/v1/style-vote` : null
}

/**
 * When the data left Open-Meteo: the Worker's `X-Fetched-At` (a shared copy may be minutes old), else now.
 * Never later than now, so a clock ahead of the device's cannot make old data look newer.
 */
export function fetchedAtOf(headers: Headers, now = Date.now()): number {
  const value = Number(headers.get('X-Fetched-At'))
  return Number.isFinite(value) && value > 0 ? Math.min(value, now) : now
}
