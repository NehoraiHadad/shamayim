import { describe, expect, it } from 'vitest'
import { ROUTES, routeFor } from '../src/routes'
import { canonicalQuery } from '../src/validate'

const forecast = ROUTES['/v1/forecast']
const landWeather = ROUTES['/v1/land-weather']
const air = ROUTES['/v1/air-quality']
const elevation = ROUTES['/v1/elevation']

/** The exact query the app builds in src/data/openMeteo/request.ts. */
const APP_FORECAST = new URLSearchParams({
  latitude: '32.348', longitude: '35.5', timezone: 'Asia/Jerusalem',
  models: 'icon_seamless,ecmwf_ifs025', forecast_days: '7', past_days: '1', wind_speed_unit: 'kmh',
  current: 'temperature_2m,apparent_temperature,is_day,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,'
    + 'wind_direction_10m,precipitation,snowfall,visibility,relative_humidity_2m',
  hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,cloud_cover,wind_speed_10m,'
    + 'wind_gusts_10m,relative_humidity_2m,snow_depth',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,'
    + 'wind_gusts_10m_max,sunrise,sunset',
  minutely_15: 'precipitation', forecast_minutely_15: '12',
})

const query = (route = forecast, params: Record<string, string> | URLSearchParams = APP_FORECAST) =>
  canonicalQuery(route, new URLSearchParams(params))

function points(n: number, value: string): string {
  return Array(n).fill(value).join(',')
}

describe('routes', () => {
  it('knows the five endpoints and nothing else', () => {
    expect(Object.keys(ROUTES)).toHaveLength(5)
    expect(routeFor('/v1/normals')?.name).toBe('normals')
    expect(routeFor('/v1/forecast')?.name).toBe('forecast')
    expect(routeFor('/v1/land-weather')?.name).toBe('land-weather')
    expect(routeFor('/v1/air-quality')?.name).toBe('air-quality')
    expect(routeFor('/v1/elevation')?.name).toBe('elevation')
    expect(routeFor('/v1/geocoding')).toBeNull()
    expect(routeFor('/toString')).toBeNull()
  })
})

describe('canonicalQuery', () => {
  it('canonicalizes normals coordinates and refuses extra or missing parameters', () => {
    const normals = ROUTES['/v1/normals']
    expect(query(normals, { longitude: '35.50001', latitude: '32.348123' }))
      .toEqual({ ok: true, query: 'latitude=32.3481&longitude=35.5' })
    expect(query(normals, { latitude: '32', longitude: '35', daily: 'temperature_2m_max' }).ok).toBe(false)
    expect(query(normals, { latitude: '32' }).ok).toBe(false)
    expect(normals.freshMs).toBe(365 * 24 * 3600_000)
    expect(normals.staleMs).toBe(Infinity)
  })
  it('accepts the app forecast query unchanged', () => {
    const result = query()
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.query).toBe(APP_FORECAST.toString())
  })

  it('accepts the cloud layers as well as the query without them (old and new app both pass)', () => {
    const layered = new URLSearchParams(APP_FORECAST)
    layered.set('hourly', `${APP_FORECAST.get('hourly')},cloud_cover_low,cloud_cover_mid,cloud_cover_high`)
    layered.set('current', `${APP_FORECAST.get('current')},cloud_cover_low,cloud_cover_mid,cloud_cover_high`)
    expect(query(forecast, layered).ok).toBe(true)
    expect(query().ok).toBe(true)
  })

  it('accepts the scene hours (wind direction, visibility, wind aloft) as well as the query without them', () => {
    const scene = new URLSearchParams(APP_FORECAST)
    scene.set('hourly', `${APP_FORECAST.get('hourly')},cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_direction_10m,visibility,wind_speed_850hPa,wind_direction_850hPa,wind_speed_300hPa,wind_direction_300hPa`)
    expect(query(forecast, scene).ok).toBe(true)
    expect(query().ok).toBe(true)
  })

  it('keeps /v1/forecast capped at past_days<=1 and admits 60d only on narrow /v1/land-weather', () => {
    // Reject expanded 60-day hourly forecast payload on /v1/forecast
    const expanded = new URLSearchParams(APP_FORECAST)
    expanded.set('past_days', '60')
    expect(query(forecast, expanded)).toEqual({ ok: false, reason: 'Invalid value for past_days' })
    const withSoil = new URLSearchParams(APP_FORECAST)
    withSoil.set('current', 'soil_moisture_0_to_1cm')
    expect(query(forecast, withSoil)).toEqual({ ok: false, reason: 'Invalid value for current' })

    // Narrow /v1/land-weather route accepts 60d daily precip + current soil moisture, rejects hourly & forecast_days>1
    const land = new URLSearchParams({
      latitude: '32.3465', longitude: '35.5325', timezone: 'Asia/Jerusalem',
      models: 'icon_seamless,ecmwf_ifs025', forecast_days: '1', past_days: '60',
      current: 'soil_moisture_0_to_1cm,soil_moisture_1_to_3cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm',
      daily: 'rain_sum,showers_sum,snowfall_sum,precipitation_sum',
    })
    expect(query(landWeather, land).ok).toBe(true)
    const badHourly = new URLSearchParams(land)
    badHourly.set('hourly', 'temperature_2m')
    expect(query(landWeather, badHourly)).toEqual({ ok: false, reason: 'Parameter not allowed: hourly' })
    const badDays = new URLSearchParams(land)
    badDays.set('forecast_days', '2')
    expect(query(landWeather, badDays)).toEqual({ ok: false, reason: 'Invalid value for forecast_days' })
    const noDays = new URLSearchParams(land)
    noDays.delete('forecast_days')
    expect(query(landWeather, noDays)).toEqual({ ok: false, reason: 'Missing parameter: forecast_days' })
    land.set('past_days', '61')
    expect(query(landWeather, land)).toEqual({ ok: false, reason: 'Invalid value for past_days' })
  })

  it('accepts the storm hours (CAPE, freezing level) as well as the query without them', () => {
    const storm = new URLSearchParams(APP_FORECAST)
    storm.set('hourly', `${APP_FORECAST.get('hourly')},cape,freezing_level_height`)
    expect(query(forecast, storm).ok).toBe(true)
    expect(query().ok).toBe(true)
  })

  it('accepts both ends of the 15-minute forecast range', () => {
    for (const n of [1, 16]) {
      const p = new URLSearchParams(APP_FORECAST)
      p.set('forecast_minutely_15', String(n))
      expect(query(forecast, p).ok).toBe(true)
    }
  })

  it('builds the same key whatever the parameter order', () => {
    const reversed = new URLSearchParams([...APP_FORECAST].reverse())
    expect(query(forecast, reversed)).toEqual(query())
  })

  it('accepts the app air-quality query', () => {
    expect(query(air, { latitude: '32.348', longitude: '35.5', timezone: 'Asia/Jerusalem', forecast_days: '2', hourly: 'pm10,dust,uv_index' }))
      .toEqual({ ok: true, query: 'latitude=32.348&longitude=35.5&timezone=Asia%2FJerusalem&forecast_days=2&hourly=pm10%2Cdust%2Cuv_index' })
  })

  it('rounds coordinates to 4 decimals', () => {
    const result = query(air, { latitude: '32.34812345', longitude: '1e-7' })
    expect(result).toEqual({ ok: true, query: 'latitude=32.3481&longitude=0' })
  })

  it.each([
    [{ apikey: 'x' }, 'Parameter not allowed: apikey'],
    [{ hourly: 'temperature_2m,soil_moisture_0_1cm' }, 'Invalid value for hourly'],
    [{ hourly: 'temperature_2m,temperature_2m' }, 'Invalid value for hourly'],
    [{ models: 'gfs_seamless' }, 'Invalid value for models'],
    [{ forecast_days: '16' }, 'Invalid value for forecast_days'],
    [{ forecast_minutely_15: '0' }, 'Invalid value for forecast_minutely_15'],
    [{ forecast_minutely_15: '17' }, 'Invalid value for forecast_minutely_15'],
    [{ minutely_15: 'temperature_2m' }, 'Invalid value for minutely_15'],
    [{ wind_speed_unit: 'mph' }, 'Invalid value for wind_speed_unit'],
    [{ timezone: '../etc' }, 'Invalid value for timezone'],
    [{ latitude: '91' }, 'Invalid value for latitude'],
    [{ longitude: '-180.5' }, 'Invalid value for longitude'],
    [{ latitude: 'abc' }, 'Invalid value for latitude'],
    [{ latitude: '' }, 'Invalid value for latitude'],
  ])('rejects %o', (change, reason) => {
    const params = new URLSearchParams(APP_FORECAST)
    for (const [name, value] of Object.entries(change)) params.set(name, value)
    expect(query(forecast, params)).toEqual({ ok: false, reason })
  })

  it('rejects a repeated or missing parameter', () => {
    expect(query(forecast, new URLSearchParams('latitude=1&latitude=2&longitude=3'))).toEqual({ ok: false, reason: 'Parameter repeated: latitude' })
    expect(query(forecast, { latitude: '1' })).toEqual({ ok: false, reason: 'Missing parameter: longitude' })
  })

  it('accepts 41 elevation points and caps the count', () => {
    expect(query(elevation, { latitude: points(41, '32.3'), longitude: points(41, '35.5') }).ok).toBe(true)
    expect(query(elevation, { latitude: points(51, '32.3'), longitude: points(51, '35.5') }))
      .toEqual({ ok: false, reason: 'Invalid value for latitude' })
  })

  it('rejects elevation lists of different length or with a bad point', () => {
    expect(query(elevation, { latitude: points(3, '32.3'), longitude: points(2, '35.5') }).ok).toBe(false)
    expect(query(elevation, { latitude: '32.3,95', longitude: '35.5,35.6' }))
      .toEqual({ ok: false, reason: 'Invalid value for latitude' })
  })
})

describe('a GPS place\'s ground height on the forecast', () => {
  it('is optional: an installed app without it keeps its cache key', () => {
    const before = query()
    expect(before.ok && before.query.includes('elevation')).toBe(false)
  })

  it('goes right after the coordinates, in whole metres from -500 to 9000', () => {
    const params = new URLSearchParams(APP_FORECAST)
    params.set('latitude', '31.39'); params.set('longitude', '35.11'); params.set('elevation', '-390')
    const ok = query(forecast, params)
    expect(ok.ok && ok.query.startsWith('latitude=31.39&longitude=35.11&elevation=-390&timezone=')).toBe(true)
    for (const bad of ['12.5', '9001', '-501', 'abc', '', '1e3']) {
      params.set('elevation', bad)
      expect(query(forecast, params).ok, bad).toBe(false)
    }
  })

  it('is refused where Open-Meteo would not downscale with it', () => {
    expect(query(air, { latitude: '31.39', longitude: '35.11', elevation: '580' }).ok).toBe(false)
    expect(query(landWeather, { latitude: '31.39', longitude: '35.11', forecast_days: '1', elevation: '580' }).ok).toBe(false)
  })
})
