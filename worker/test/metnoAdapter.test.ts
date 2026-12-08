import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { IMS_MAX_HEIGHT_M, nearestImsCity, parseCityPortal } from '../src/imsCityPortal'
import { localStamp, utcOf } from '../src/localTime'
import { adaptMet, apparentTemperature, symbolCode } from '../src/metnoAdapter'
import { sunTimes } from '../src/sun'
import { jsonFixture } from './fixtures'
import { adapted, imsFor, RECORDED_AT } from './metnoCases'

type Columns = Record<string, (number | string | null)[]>
const SUFFIX = '_ecmwf_ifs025'

function columns(name: 'shadmot-mehola' | 'eilat', withIms = true) {
  const { body, updatedAt } = adapted(name, { withIms })
  return { body, updatedAt, hourly: body.hourly as Columns, daily: body.daily as Columns }
}

describe('MET symbol → WMO code', () => {
  it.each([
    ['clearsky_day', 0], ['clearsky_night', 0], ['fair_polartwilight', 1], ['partlycloudy_night', 2], ['cloudy', 3],
    ['fog', 45], ['lightrain', 61], ['rain', 63], ['heavyrain', 65],
    ['lightrainshowers_day', 80], ['rainshowers_night', 81], ['heavyrainshowers_day', 82],
    ['lightsleet', 66], ['sleet', 67], ['heavysleet', 67], ['sleetshowers_day', 81],
    ['lightsnow', 71], ['snow', 73], ['heavysnow', 75], ['lightsnowshowers_day', 85], ['heavysnowshowers_night', 86],
    ['rainandthunder', 95], ['heavyrainshowersandthunder_day', 95], ['lightsleetshowersandthunder_night', 95],
    ['snowandthunder', 95],
  ] as const)('%s → %i', (symbol, code) => {
    expect(symbolCode(symbol)).toBe(code)
  })

  it('an unknown or missing symbol gives no code', () => {
    expect(symbolCode('volcanicash')).toBeNull()
    expect(symbolCode(null)).toBeNull()
  })
})

describe('the adapted answer has the shape the app reads', () => {
  it.each(['shadmot-mehola', 'eilat'] as const)('%s', (name) => {
    const { body, hourly, daily } = columns(name)
    const text = JSON.stringify(body)
    expect(text).not.toContain('icon_seamless')
    expect(body).not.toHaveProperty('minutely_15')
    expect(body.source).toBe('met-norway')
    expect(body.timezone).toBe('Asia/Jerusalem')
    expect(body.utc_offset_seconds).toBe(7200)
    expect(typeof body.elevation).toBe('number')
    for (const [key, values] of Object.entries(hourly)) {
      expect(values, key).toHaveLength(hourly.time.length)
      expect((body.hourly_units as Record<string, string>)[key], key).toBeDefined()
      if (key !== 'time') expect(key.endsWith(SUFFIX), key).toBe(true)
    }
    for (const [key, values] of Object.entries(daily)) {
      expect(values, key).toHaveLength(7)
      expect((body.daily_units as Record<string, string>)[key], key).toBeDefined()
    }
    expect(body.current_units.temperature_2m).toBe('°C')
    expect(body.hourly_units[`wind_speed_10m${SUFFIX}`]).toBe('km/h')
    // mapCurrent requires these as numbers.
    for (const key of ['temperature_2m', 'apparent_temperature', 'is_day', 'weather_code', 'wind_speed_10m',
      'wind_gusts_10m', 'cloud_cover'] as const) {
      expect(Number.isFinite(body.current[key]), key).toBe(true)
    }
    expect(body.current.time).toBe('2026-12-01T15:45')
    expect(body.current.wind_gusts_10m).toBeGreaterThanOrEqual(body.current.wind_speed_10m)
    expect(daily.time).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'])
  })

  it('X-Fetched-At is MET\'s own update time', () => {
    expect(columns('shadmot-mehola').updatedAt).toBe(Date.parse('2026-12-01T13:19:27Z'))
  })
})

describe('the hours', () => {
  const { hourly, daily } = columns('shadmot-mehola')
  const at = (stamp: string) => hourly.time.indexOf(stamp)

  it('start at MET\'s first step (no past day) and run hourly to the end of the 7th day', () => {
    expect(hourly.time[0]).toBe('2026-12-01T15:00')
    expect(hourly.time.at(-1)).toBe('2026-12-07T23:00')
    const perDay = daily.time.map((d) => hourly.time.filter((t) => String(t).startsWith(String(d))).length)
    expect(perDay).toEqual([9, 24, 24, 24, 24, 24, 24])
    hourly.time.slice(1).forEach((t, i) =>
      expect(utcOf(String(t), 'Asia/Jerusalem') - utcOf(String(hourly.time[i]), 'Asia/Jerusalem')).toBe(3600_000))
  })

  it('give an hour the rain and weather of the hour ending at it, as Open-Meteo does', () => {
    // MET's step at 06 UTC on 2 Dec (08:00 local): 0.6 mm, rain showers, in the hour that follows.
    expect(hourly[`precipitation${SUFFIX}`][at('2026-12-02T09:00')]).toBe(0.6)
    expect(hourly[`weather_code${SUFFIX}`][at('2026-12-02T09:00')]).toBe(81)
    // The first hour has no MET period ending at it: left unknown (the app fills it from the next hour).
    expect(hourly[`precipitation${SUFFIX}`][0]).toBeNull()
    expect(hourly[`weather_code${SUFFIX}`][0]).toBeNull()
  })

  it('expand MET\'s 6-hourly tail: the amount spread evenly, the symbol repeated, instants linear in time', () => {
    // Step 4 Dec 06 UTC: 6.3 mm in rain showers; 12 UTC: 4.2 mm of rain. Local 09:00–14:00, then 15:00–20:00.
    for (const h of ['09', '10', '11', '12', '13', '14']) {
      expect(hourly[`precipitation${SUFFIX}`][at(`2026-12-04T${h}:00`)]).toBe(1.05)
      expect(hourly[`weather_code${SUFFIX}`][at(`2026-12-04T${h}:00`)]).toBe(81)
    }
    for (const h of ['15', '16', '17', '18', '19', '20']) {
      expect(hourly[`precipitation${SUFFIX}`][at(`2026-12-04T${h}:00`)]).toBe(0.7)
      expect(hourly[`weather_code${SUFFIX}`][at(`2026-12-04T${h}:00`)]).toBe(63)
    }
    // 14.3 °C at 06 UTC, 15.7 at 12 UTC: 15.0 at 09 UTC (11:00 local).
    expect(hourly[`temperature_2m${SUFFIX}`][at('2026-12-04T11:00')]).toBe(15)
  })

  it('make each day from its hours', () => {
    daily.time.forEach((date, d) => {
      const idx = hourly.time.flatMap((t, i) => String(t).startsWith(String(date)) ? [i] : [])
      const temps = idx.map((i) => hourly[`temperature_2m${SUFFIX}`][i] as number)
      expect(daily[`temperature_2m_max${SUFFIX}`][d]).toBeGreaterThanOrEqual(Math.max(...temps))
      expect(daily[`temperature_2m_min${SUFFIX}`][d]).toBeLessThanOrEqual(Math.min(...temps))
      const rain = idx.reduce((sum, i) => sum + ((hourly[`precipitation${SUFFIX}`][i] as number | null) ?? 0), 0)
      expect(daily[`precipitation_sum${SUFFIX}`][d]).toBeCloseTo(rain, 0)
      const codes = idx.map((i) => hourly[`weather_code${SUFFIX}`][i] as number | null).filter((c) => c !== null)
      expect(daily[`weather_code${SUFFIX}`][d]).toBe(Math.max(...codes))
    })
  })

  it('answer in the asked zone', () => {
    const met = jsonFixture('metno-shadmot-mehola.json')
    const { body } = adaptMet(met, { now: RECORDED_AT, timeZone: 'GMT', forecastDays: 2 })
    expect((body.hourly as Columns).time[0]).toBe('2026-12-01T13:00')
    expect((body.hourly as Columns).time.at(-1)).toBe('2026-12-02T23:00')
    expect(body.utc_offset_seconds).toBe(0)
    expect(body.timezone_abbreviation).toBe('GMT')
  })

  it('refuses an answer it cannot read', () => {
    expect(() => adaptMet({ properties: { timeseries: [] } }, { now: RECORDED_AT, timeZone: 'GMT', forecastDays: 7 })).toThrow()
    expect(() => adaptMet({ error: true }, { now: RECORDED_AT, timeZone: 'GMT', forecastDays: 7 })).toThrow()
  })
})

describe('rain chance and gusts from the nearest IMS city', () => {
  it('Shadmot Mehola takes Bet Shean (17 km, 84 m lower); Eilat takes Eilat', () => {
    expect(imsFor('shadmot-mehola')?.city).toEqual({ id: '75', name: 'בית שאן', km: 17.1 })
    expect(imsFor('eilat')?.city).toMatchObject({ id: '31', name: 'אילת' })
  })

  it('only within 20 km and 300 m of height, and only in Israel', () => {
    expect(nearestImsCity(32.3465, 35.5325, -130 + IMS_MAX_HEIGHT_M + 1)?.id).not.toBe('75')
    expect(nearestImsCity(32.3465, 35.5325, null)).toBeNull()
    expect(nearestImsCity(32.20, 35.75, 300)).toBeNull() // east of the Jordan: no IMS city within 20 km
    expect(nearestImsCity(59.91, 10.75, 20)).toBeNull() // Oslo
    expect(nearestImsCity(29.5577, 34.9519, 19)?.km).toBeLessThan(1)
  })

  it('reads full_forecast_data (what the Worker fetches) the same as city_portal', () => {
    const portal = jsonFixture('ims-city-portal-75.json') as { data: { forecast_data: unknown } }
    const full = { data: portal.data.forecast_data }
    expect(parseCityPortal(full)).toEqual(parseCityPortal(portal))
    expect(parseCityPortal(full).length).toBeGreaterThan(100)
  })

  it('takes the mean wind from the IMS city where it has one (MET\'s ran ~5 km/h too strong in the Dec storm)', () => {
    const { hourly } = columns('shadmot-mehola')
    const rows = parseCityPortal(jsonFixture('ims-city-portal-75.json'))
    const [t, , , wind] = rows.find(([time]) => localStamp(time, 'Asia/Jerusalem') === '2026-12-02T12:00')!
    expect(wind).not.toBeNull()
    expect(hourly[`wind_speed_10m${SUFFIX}`][hourly.time.indexOf(localStamp(t, 'Asia/Jerusalem'))]).toBe(wind)
  })

  it('fills the hourly and daily chance and gusts from the city\'s hours', () => {
    const { hourly, daily, body } = columns('shadmot-mehola')
    const rows = parseCityPortal(jsonFixture('ims-city-portal-75.json'))
    const [t, chance, gust] = rows.find(([time]) => localStamp(time, 'Asia/Jerusalem') === '2026-12-02T12:00')!
    const i = hourly.time.indexOf(localStamp(t, 'Asia/Jerusalem'))
    expect(hourly[`precipitation_probability${SUFFIX}`][i]).toBe(chance)
    expect(hourly[`wind_gusts_10m${SUFFIX}`][i]).toBe(Math.max(gust!, hourly[`wind_speed_10m${SUFFIX}`][i] as number))
    hourly[`wind_gusts_10m${SUFFIX}`].forEach((g, k) => {
      if (g !== null) expect(g).toBeGreaterThanOrEqual(hourly[`wind_speed_10m${SUFFIX}`][k] as number)
    })
    expect(daily[`precipitation_probability_max${SUFFIX}`][1]).toBe(95)
    expect(body.sourceIms).toEqual({ id: '75', name: 'בית שאן', km: 17.1 })
  })

  it('without a city, leaves them out and gives "now" the mean wind as its gust', () => {
    const { hourly, daily, body } = columns('shadmot-mehola', false)
    expect(hourly).not.toHaveProperty(`precipitation_probability${SUFFIX}`)
    expect(hourly).not.toHaveProperty(`wind_gusts_10m${SUFFIX}`)
    expect(daily).not.toHaveProperty(`precipitation_probability_max${SUFFIX}`)
    expect(daily).not.toHaveProperty(`wind_gusts_10m_max${SUFFIX}`)
    expect(body).not.toHaveProperty('sourceIms')
    expect(body.current.wind_gusts_10m).toBe(body.current.wind_speed_10m)
  })

  it('reads IMS local times (winter, UTC+2)', () => {
    const rows = parseCityPortal(jsonFixture('ims-city-portal-75.json'))
    expect(rows[0][0]).toBe(Date.UTC(2026, 11, 1, 14))
    expect(rows).toHaveLength(8 + 6 * 24)
    expect(() => parseCityPortal({ data: {} })).toThrow()
  })
})

describe('sunrise and sunset (NOAA) against Open-Meteo', () => {
  const cases = [
    'forecast-shadmot-mehola-2026-11-29.json', 'forecast-multi-2026-11-17.json', 'forecast-haifa-2026-03-15.json',
  ]
  it.each(cases)('%s: every day within 2 minutes', (file) => {
    const om = JSON.parse(new TextDecoder().decode(readFileSync(new URL(`../../src/test/fixtures/${file}`, import.meta.url))))
    const daily = om.daily as Columns
    daily.time.forEach((date, i) => {
      const sun = sunTimes(String(date), om.latitude, om.longitude)
      const rise = utcOf(String(daily.sunrise_ecmwf_ifs025[i]), om.timezone)
      const set = utcOf(String(daily.sunset_ecmwf_ifs025[i]), om.timezone)
      expect(Math.abs(sun.rise! - rise), `${date} sunrise`).toBeLessThanOrEqual(2 * 60_000)
      expect(Math.abs(sun.set! - set), `${date} sunset`).toBeLessThanOrEqual(2 * 60_000)
    })
  })

  it('no sunrise in polar night', () => {
    expect(sunTimes('2026-12-21', 78.2, 15.6)).toEqual({ rise: null, set: null })
  })
})

it('apparent temperature (BoM) when MET gives none', () => {
  expect(apparentTemperature(20, 50, 0)).toBeCloseTo(19.85, 1)
  expect(apparentTemperature(10, 80, 10)).toBeLessThan(4)
})
