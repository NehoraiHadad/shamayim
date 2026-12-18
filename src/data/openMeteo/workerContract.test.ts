import { describe, expect, it } from 'vitest'
import { ROUTES } from '../../../worker/src/routes'
import { canonicalQuery } from '../../../worker/src/validate'
import { SHADMOT_MEHOLA } from '../../config/place'
import { recentWeatherUrl } from '../land/recentWeather'
import { airUrl, forecastUrl } from './request'

/** The Worker refuses any parameter it does not list; the app's real requests must pass it, or production breaks. */
describe('app requests pass the Worker allowlist', () => {
  const place = { ...SHADMOT_MEHOLA, lat: 31.4858455, lon: 35.1651529 }
  const gps = { ...SHADMOT_MEHOLA, id: 'gps:31.49,35.17', lat: 31.4858455, lon: 35.1651529, elevation: 583.7 }
  it.each([['/v1/forecast', forecastUrl(place)], ['/v1/air-quality', airUrl(place)],
    // The scene's hourly fields: the Worker in the repo knows them, so flipping ASK_SCENE_HOURLY is safe once it is deployed.
    ['/v1/forecast', forecastUrl(place, { sceneHourly: true })],
    // Living-land past precipitation (60 d) and soil moisture on its dedicated narrow route: gated behind ASK_LAND_WEATHER.
    ['/v1/land-weather', recentWeatherUrl(place)],
    // CAPE and the freezing level: listed in the repo Worker, asked once it is deployed (ASK_STORM_HOURLY).
    ['/v1/forecast', forecastUrl(place, { stormHourly: true })],
    // A GPS place with its height: snapped to 0.01° with `elevation` (requestPoint.ts).
    ['/v1/forecast', forecastUrl(gps)], ['/v1/air-quality', airUrl(gps)], ['/v1/land-weather', recentWeatherUrl(gps)]] as const)('%s', (path, url) => {
    const result = canonicalQuery(ROUTES[path], new URL(url).searchParams)
    expect(result).toMatchObject({ ok: true })
  })
})

describe('a GPS place asks at a shared point', () => {
  const gps = { ...SHADMOT_MEHOLA, id: 'gps:31.49,35.17', lat: 31.4858455, lon: 35.1651529, elevation: 583.7 }
  const params = (url: string) => new URL(url).searchParams

  it('snaps to 0.01° with its own height to 10 m, and only with a known height', () => {
    expect(Object.fromEntries([...params(forecastUrl(gps))].slice(0, 4)))
      .toEqual({ latitude: '31.49', longitude: '35.17', elevation: '580', timezone: 'Asia/Jerusalem' })
    const { elevation: _, ...noHeight } = gps
    expect(params(forecastUrl(noHeight)).get('latitude')).toBe('31.4858455')
    expect(params(forecastUrl(noHeight)).has('elevation')).toBe(false)
    expect(params(forecastUrl(gps, { exact: true })).get('latitude')).toBe('31.4858455')
    expect(params(forecastUrl(gps, { exact: true })).has('elevation')).toBe(false)
    expect(params(airUrl(gps)).get('longitude')).toBe('35.17')
  })

  it('leaves a named place where it is', () => {
    expect(params(forecastUrl(SHADMOT_MEHOLA)).get('latitude')).toBe('32.3465')
    expect(params(forecastUrl(SHADMOT_MEHOLA)).has('elevation')).toBe(false)
  })
})
