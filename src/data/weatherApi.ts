/**
 * Where weather data comes from. With `VITE_WEATHER_API_BASE` set at build time the app calls the Shamayim Worker
 * (`worker/`), a shared cache in front of Open-Meteo; without it, Open-Meteo directly (local dev, tests).
 * The base `/` means the app's own origin: the Worker that serves the app also answers `/v1/...` (production).
 */

export type WeatherEndpoint = 'forecast' | 'land-weather' | 'air-quality' | 'elevation'

const OPEN_METEO: Record<WeatherEndpoint, string> = {
  forecast: 'https://api.open-meteo.com/v1/forecast',
  'land-weather': 'https://api.open-meteo.com/v1/forecast',
  'air-quality': 'https://air-quality-api.open-meteo.com/v1/air-quality',
  elevation: 'https://api.open-meteo.com/v1/elevation',
}

/** The Worker's root without a trailing slash (`''` for the same origin), or null when there is no Worker. */
function rootOf(base: string | undefined): string | null {
  const trimmed = base?.trim()
  return trimmed ? trimmed.replace(/\/+$/, '') : null
}

/** The endpoint URL for `query`; `base` defaults to the build-time variable, read at call time. */
export function weatherUrl(endpoint: WeatherEndpoint, query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string {
  const root = rootOf(base)
  const path = root === null ? OPEN_METEO[endpoint] : `${root}/v1/${endpoint}`
  return `${path}?${query}`
}

/**
 * Climate normals exist only through the Worker, which reduces 30 years of archive data to a small table.
 * Without a Worker base there are none (null), and the sentence simply does not compare with normal.
 */
export function normalsUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/normals?${query}`
}

/** The IMS stations' live anomaly around a place exists only through the Worker (it holds the IMS token). */
export function liveUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/live?${query}`
}

/** Rolling IMS measurements and the nearest daily Cabri report. */
export function rainfallUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/rainfall?${query}`
}

/** The nearest IMS rain gauges' last half hour and humidity (`data/ground.ts`) exist only through the Worker (IMS token). */
export function groundUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/ground?${query}`
}

/** The IMS city forecasts and INCA near a place exist only through the Worker (it reads and keeps the IMS files). */
export function imsUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/ims?${query}`
}

/**
 * The observed cloud map around a place (`data/overhead/skyNow.ts`) exists only through the Worker: it reads one
 * Meteosat image per slot for everyone and cuts each place's box from it.
 */
export function skyNowUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/sky-now?${query}`
}

/**
 * The models' own cloud covers on a ring round a place (`data/skyAhead.ts`) exist only through the Worker: one call
 * there is 17 points, cached per 0.2° for everyone near.
 */
export function skyAheadUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/sky-ahead?${query}`
}

/**
 * The near land grid made by the Worker from Sentinel-2 (`worker/src/landNear.ts`): ~100 kB instead of the 3–14 MB of
 * imagery the app reads itself (`data/land/satellite.ts`), which stays the path without a Worker or when it fails.
 */
export function landNearUrl(query: URLSearchParams, base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/land-near?${query}`
}

/** Where a style vote goes; only the Worker keeps them. */
export function styleVoteUrl(base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/style-vote`
}

export function feedbackUrl(base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/feedback`
}

/** The morning summary's sign-up (`morning/`); only the Worker can send pushes. */
export function morningUrl(base = import.meta.env.VITE_WEATHER_API_BASE): string | null {
  const root = rootOf(base)
  return root === null ? null : `${root}/v1/morning`
}

/**
 * When the data left Open-Meteo: the Worker's `X-Fetched-At` (a shared copy may be minutes old), else now.
 * Never later than now, so a clock ahead of the device's cannot make old data look newer.
 */
export function fetchedAtOf(headers: Headers, now = Date.now()): number {
  const value = Number(headers.get('X-Fetched-At'))
  return Number.isFinite(value) && value > 0 ? Math.min(value, now) : now
}
