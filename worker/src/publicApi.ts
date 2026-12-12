import { imsFor, type ImsRun } from './imsForecast'
import { liveFor, type LiveRun } from './live'
import { rainAt, type RainReport } from './rain'
import { openApi } from './openApi'
import { plain } from './plain'
import { network } from './voteLimit'

const RAIN = '/v1/rainfall'
const WEATHER = '/v1/weather'
const SPEC = '/v1/openapi.json'
export const publicPaths = new Set([RAIN, WEATHER, SPEC])

interface Readers {
  rain: Parameters<typeof rainAt>[2]
  forecast: () => Promise<ImsRun | null>
  live: () => Promise<LiveRun | null>
  limiter?: RateLimit
}

function point(params: URLSearchParams) {
  if ([...params].length !== 2) return null
  function coordinate(key: string, limit: number) {
    const value = params.get(key)
    if (!value || !/^-?\d{1,3}(?:\.\d{1,8})?$/.test(value) || Math.abs(+value) > limit) return null
    return +Number(value).toFixed(4)
  }
  const latitude = coordinate('latitude', 90)
  const longitude = coordinate('longitude', 180)
  return latitude === null || longitude === null ? null : { latitude, longitude }
}

function json(value: unknown, ttl: number) {
  return Response.json(value, { headers: {
    'Cache-Control': `public, max-age=${ttl}`,
    'X-Content-Type-Options': 'nosniff',
  } })
}

const iso = (ms: number) => new Date(ms).toISOString()

// Keep the public wire format independent of the compact KV tuples. A missing run
// differs from a good run with no nearby station. One failed feed cannot erase another.
function forecastAt(run: ImsRun | null, lat: number, lon: number, now: number) {
  const { at, points } = imsFor(run, lat, lon, now)
  if (at === null) return null
  const series = points.flatMap(p => {
    const hours = p.steps.filter(([t]) => t >= now && t <= now + 24 * 3600_000)
    return hours.length ? [{
      id: p.id, source: p.source, distanceKm: p.km, elevationM: p.height,
      steps: hours.map(([t, temperatureC, humidityPct, windKmh]) => ({ at: iso(t), temperatureC, humidityPct, windKmh })),
    }] : []
  })
  return { fetchedAt: iso(at), points: series }
}

function anomalyAt(run: LiveRun | null, lat: number, lon: number, now: number) {
  const reading = liveFor(run, lat, lon, now)
  if (reading.observedAt === null) return null
  return { observedAt: iso(reading.observedAt), stationCount: reading.stations, anomalyC: reading.anomaly }
}

const failedRain = (): RainReport => ({
  ims: null, cabri: null, status: { ims: 'unavailable', cabri: 'unavailable' },
})

/** Read-only surface. The app's origin, mutation and secret rules remain separate. */
export async function publicRead(request: Request, url: URL, deps: Readers): Promise<Response> {
  if (url.pathname === SPEC) return url.search ? plain(400, 'Unexpected query') : json(openApi, 3600)
  const location = point(url.searchParams)
  if (!location) return plain(400, 'Expected only latitude and longitude in decimal degrees')
  const key = network(request.headers.get('CF-Connecting-IP'))
  if (key && deps.limiter) {
    try {
      if (!(await deps.limiter.limit({ key })).success) {
        const response = plain(429, 'Request limit exceeded')
        response.headers.set('Retry-After', '60')
        return response
      }
    } catch { return plain(503, 'Rate limiter unavailable') }
  }

  const { latitude: lat, longitude: lon } = location
  const now = deps.rain.now()
  const aggregate = url.pathname === WEATHER
  const [rainfall, forecast, anomaly] = await Promise.all([
    rainAt(lat, lon, deps.rain).catch(failedRain),
    aggregate ? deps.forecast().then(run => forecastAt(run, lat, lon, now)).catch(() => null) : null,
    aggregate ? deps.live().then(run => anomalyAt(run, lat, lon, now)).catch(() => null) : null,
  ])
  const failed = Object.values(rainfall.status).every(s => s === 'unavailable')
  if (failed && !forecast && !anomaly) return plain(503, 'Weather sources unavailable')
  const base = { version: '1', location, generatedAt: iso(now), rainfall }
  const partial = Object.values(rainfall.status).includes('unavailable')
  return json(aggregate ? { ...base, forecast, anomaly } : base, partial ? 60 : 300)
}
