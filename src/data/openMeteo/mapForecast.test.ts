import { describe, expect, it } from 'vitest'
import { airInput } from '../../atmo/airInput'
import { SHADMOT_MEHOLA } from '../../config/place'
import live from '../../test/fixtures/forecast-multi-2026-11-17.json'
import { DataError } from './guards'
import { mapForecast } from './mapForecast'

function lowCloudDisagreement(time: string) {
  const series = (value: number) => live.hourly.time.map(() => value)
  return {
    ...live,
    utc_offset_seconds: 7200,
    current: { ...live.current, time, weather_code: 2, cloud_cover: 53,
      cloud_cover_low: 53, cloud_cover_mid: 0, cloud_cover_high: 0 },
    hourly: { ...live.hourly,
      cloud_cover_icon_seamless: series(53), cloud_cover_ecmwf_ifs025: series(0),
      cloud_cover_low_icon_seamless: series(53), cloud_cover_low_ecmwf_ifs025: series(0),
      cloud_cover_mid_icon_seamless: series(0), cloud_cover_mid_ecmwf_ifs025: series(0),
      cloud_cover_high_icon_seamless: series(0), cloud_cover_high_ecmwf_ifs025: series(0),
      precipitation_icon_seamless: series(0), precipitation_ecmwf_ifs025: series(0),
      weather_code_icon_seamless: series(2), weather_code_ecmwf_ifs025: series(0),
    },
  }
}

describe('mapForecast', () => {
  it('applies the region corrections only for a place it is given', () => {
    const plain = mapForecast(live)
    const village = mapForecast(live, { place: SHADMOT_MEHOLA })
    // Jordan Valley village: the lows of days whose night is in the answer come down; the hours stay.
    expect(village.hours.map((h) => h.windSpeed)).toEqual(plain.hours.map((h) => h.windSpeed))
    const lowered = village.days.filter((d, i) => d.tempMin < plain.days[i].tempMin)
    expect(lowered.length).toBeGreaterThan(3)
    village.days.forEach((d, i) => expect(d.tempMin).toBeLessThanOrEqual(plain.days[i].tempMin))
    // A town at the same spot keeps its lows.
    const town = mapForecast(live, { place: { ...SHADMOT_MEHOLA, settlementType: 'town', population: 20000 } })
    expect(town.days.map((d) => d.tempMin)).toEqual(plain.days.map((d) => d.tempMin))
    // The Dead Sea shore (the answer's height, -175 m, is below the shore limit) gets more wind.
    const shore = mapForecast(live, { place: { lat: 31.2, lon: 35.36 } })
    const more = shore.hours.filter((h, i) => h.windSpeed > plain.hours[i].windSpeed)
    expect(more.length).toBeGreaterThan(plain.hours.length / 2)
  })

  it('maps and blends a recorded multi-model response', () => {
    const f = mapForecast(live)
    expect(f.elevation).toBe(-175)
    expect(f.current.time).toBe('2026-11-17T04:30')
    expect(f.days).toHaveLength(8)
    expect(f.days[0]).toMatchObject({ date: '2026-11-16', confidence: 'medium',
      spread: { tempMax: 1.1, tempMin: 1.8, precipProb: 25 } })
    // Today: ICON 25.5, ECMWF 26.3 blended 0.8/0.2 (temperature weights) = 25.66, plus the national daily-max
    // correction for today (+0.65) = 26.3 (domain/correction/temperature).
    expect(f.days[1].tempMax).toBe(26.3)
    expect(f.days[1].sunrise).toBe('2026-11-17T06:08')
    expect(f.hours).toHaveLength(192)
  })
  it('shows the gauge-calibrated hourly chance of rain in Israel and keeps the blended chance for window decisions', () => {
    const series = (value: number) => live.hourly.time.map(() => value)
    const raw = { ...live, hourly: { ...live.hourly,
      precipitation_probability_icon_seamless: series(90), precipitation_probability_ecmwf_ifs025: series(90) } }
    const inIsrael = mapForecast(raw).hours[30]
    expect(inIsrael.precipProb).toBe(90)
    expect(inIsrael.rainChance).toBeLessThan(90)
    const elsewhere = mapForecast(raw, { calibrateClouds: false }).hours[30]
    expect(elsewhere.rainChance).toBeUndefined()
  })

  it('rejects mismatched columns', () => {
    const broken = structuredClone(live) as { daily: { temperature_2m_max_icon_seamless: number[] } }
    broken.daily.temperature_2m_max_icon_seamless.pop()
    expect(() => mapForecast(broken)).toThrow(DataError)
  })

  it('blends the current ICON cloud reading with the hourly IFS values at the same time', () => {
    const raw = structuredClone(live)
    const hour = raw.hourly.time.indexOf('2026-11-17T04:00')
    raw.current.cloud_cover = 55
    raw.current.weather_code = 2
    raw.hourly.cloud_cover_ecmwf_ifs025[hour] = 0
    raw.hourly.cloud_cover_ecmwf_ifs025[hour + 1] = 20
    raw.hourly.cloud_cover_icon_seamless[hour + 1] = 46
    raw.hourly.weather_code_icon_seamless[hour + 1] = 2
    const forecast = mapForecast(raw)
    expect(forecast.current).toMatchObject({ cloudCover: 28, weatherCode: 1 })
    const next = forecast.hours.find((point) => point.time === '2026-11-17T05:00')
    expect(next).toMatchObject({ weatherCode: 2 })
    expect(next?.cloudCover).toBeCloseTo(30.4)
  })

  it('keeps fog and rain codes and falls back to ICON when IFS has no cloud reading', () => {
    const raw = {
      ...structuredClone(live),
      current: { ...live.current, cloud_cover: 53, weather_code: 45 },
    }
    const hour = raw.hourly.time.indexOf('2026-11-17T05:00')
    raw.hourly.cloud_cover_icon_seamless[hour] = 10
    raw.hourly.weather_code_icon_seamless[hour] = 61
    // Real rain (not a trace under a thin sky, blend.ts `supportedCode`): the cover does not re-code it.
    raw.hourly.precipitation_icon_seamless[hour] = 1
    const forecast = mapForecast({ ...raw, hourly: {
      ...raw.hourly, cloud_cover_ecmwf_ifs025: raw.hourly.time.map(() => null),
    } })
    expect(forecast.current).toMatchObject({ cloudCover: 53, weatherCode: 45 })
    expect(forecast.hours.find((point) => point.time === '2026-11-17T05:00'))
      .toMatchObject({ cloudCover: 10, weatherCode: 61 })
  })

  it('uses the ground-trained cover and low layer for current and near hours, then fades into the base blend', () => {
    const today = '2026-11-17'
    const forecast = mapForecast(lowCloudDisagreement(`${today}T17:00`))
    const at = (time: string) => forecast.hours.find((row) => row.time === time)!
    const near = at(`${today}T18:00`)
    const taper = at(`${today}T21:00`)
    // The exported Python fit gives 19.7643% at half strength for this disagreement at 15:00 UTC.
    expect(forecast.current.cloudCover).toBeCloseTo(19.7643, 4)
    expect(near.cloudCover).toBeCloseTo(forecast.current.cloudCover)
    expect(near.cloudLow).toBeLessThanOrEqual(near.cloudCover)
    expect(near.thickCloud).toBe(Math.round(near.cloudLow!))
    expect(taper.cloudCover).toBeGreaterThan(near.cloudCover)
    expect(taper.cloudCover).toBeLessThan(21.2)
    for (const time of [`${today}T23:00`, '2026-11-18T00:00', '2026-11-19T00:00']) {
      expect(at(time).cloudCover).toBeCloseTo(21.2)
      expect(at(time).cloudLow).toBeCloseTo(21.2)
    }
  })

  it('uses the ordinary blend with incomplete layers and outside the calibration region', () => {
    const time = '2026-11-17T17:00'
    const raw = lowCloudDisagreement(time)
    const incomplete = mapForecast({ ...raw, hourly: {
      ...raw.hourly, cloud_cover_mid_ecmwf_ifs025: raw.hourly.time.map(() => null),
    } })
    expect(incomplete.current.cloudCover).toBeCloseTo(21.2)
    expect(incomplete.hours.find((row) => row.time === time)?.cloudCover).toBeCloseTo(21.2)
    const uncalibrated = mapForecast(raw, { calibrateClouds: false })
    expect(uncalibrated.current.cloudCover).toBe(53)
    expect(uncalibrated.hours.find((row) => row.time === time)?.cloudCover).toBeCloseTo(31.8)
  })

  it('keeps the next local date on the base blend even close to midnight', () => {
    const forecast = mapForecast(lowCloudDisagreement('2026-11-17T23:30'))
    const before = forecast.hours.find((row) => row.time === '2026-11-17T23:00')!
    const after = forecast.hours.find((row) => row.time === '2026-11-18T00:00')!
    expect(before.cloudCover).toBeLessThan(21.2)
    expect(after.cloudCover).toBeCloseTo(21.2)
    expect(forecast.current.cloudCover).toBeCloseTo((before.cloudCover + after.cloudCover) / 2)
  })

  it('draws recent clear satellite conditions during a short scrub and hands back to the calibrated forecast', () => {
    const now = '2026-11-17T17:00'
    const data = mapForecast(lowCloudDisagreement(now))
    const forecast = { ...data, placeId: SHADMOT_MEHOLA.id, air: null, normals: null,
      source: 'test', models: ['icon_seamless', 'ecmwf_ifs025'], fetchedAt: Date.parse('2026-11-17T15:00:00Z') }
    const observedCloud = { at: '2026-11-17T16:30', cover: 0, before: [0, 0], daylight: 1, calibratedPersistence: true }
    const draw = (at: string) => airInput(forecast, now, SHADMOT_MEHOLA, at, null, { observedCloud })
    for (const time of ['17:00', '17:15', '17:30']) {
      const sky = draw(`2026-11-17T${time}`)
      expect(sky.cloudCover).toBeLessThan(3)
      expect(sky.covers.low).toBeLessThan(0.03)
    }
    const later = '2026-11-17T19:00'
    expect(draw(later).cloudCover).toBeCloseTo(data.hours.find((row) => row.time === later)!.cloudCover)
  })

  it('does not label a near day as trend when model disagreement lowers confidence', () => {
    const disagreement = structuredClone(live)
    disagreement.daily.precipitation_probability_max_icon_seamless[1] = 80
    disagreement.daily.precipitation_probability_max_ecmwf_ifs025[1] = 40

    expect(mapForecast(disagreement).days[1]).toMatchObject({
      confidence: 'low',
      lowConfidence: false,
      spread: { precipProb: 40 },
    })
  })

  it('makes "now" from the corrected hourly blend plus ICON\'s own short-term detail (audit bug 7)', () => {
    const f = mapForecast(live)
    const at = (field: 'temperature_2m' | 'wind_speed_10m', model: string, stamp: string) =>
      (live.hourly as unknown as Record<string, (number | null)[]>)[`${field}_${model}`][live.hourly.time.indexOf(stamp)]!
    const row = (stamp: string) => f.hours.find((h) => h.time === stamp)!
    // 04:30: halfway between the 04:00 and 05:00 rows.
    const blend = (row('2026-11-17T04:00').temperature + row('2026-11-17T05:00').temperature) / 2
    const icon = (at('temperature_2m', 'icon_seamless', '2026-11-17T04:00') + at('temperature_2m', 'icon_seamless', '2026-11-17T05:00')) / 2
    expect(f.current.temperature).toBeCloseTo(blend + live.current.temperature_2m - icon, 0)
    const wind = (row('2026-11-17T04:00').windSpeed + row('2026-11-17T05:00').windSpeed) / 2
    const iconWind = (at('wind_speed_10m', 'icon_seamless', '2026-11-17T04:00') + at('wind_speed_10m', 'icon_seamless', '2026-11-17T05:00')) / 2
    expect(f.current.windSpeed).toBeCloseTo(wind + live.current.wind_speed_10m - iconWind, 0)
    expect(f.current.windGusts).toBeGreaterThanOrEqual(f.current.windSpeed)
    const today = f.days.find((d) => d.date === '2026-11-17')!
    expect(today.tempMax).toBeGreaterThanOrEqual(f.current.temperature)
    expect(today.tempMin).toBeLessThanOrEqual(f.current.temperature)
  })

  it('reads the national tables at each hour\'s own offset across the autumn change (audit bug 9)', () => {
    // The same response read on 24 Oct (IDT, +3 h): the 26 Oct hours are IST (+2 h).
    // 24 days earlier: 16–23 Nov become 23–30 Oct, the change (25 Oct 02:00) on the third day.
    const shift = (stamp: string) => new Date(Date.parse(`${stamp.slice(0, 10)}T00:00Z`) - 24 * 864e5).toISOString().slice(0, 10)
      + stamp.slice(10)
    const moved = { ...live, utc_offset_seconds: 10800,
      current: { ...live.current, time: shift(live.current.time) },
      hourly: { ...live.hourly, time: live.hourly.time.map(shift) },
      daily: { ...live.daily, time: live.daily.time.map(shift),
        sunrise_icon_seamless: live.daily.sunrise_icon_seamless.map(shift), sunset_icon_seamless: live.daily.sunset_icon_seamless.map(shift) } }
    const own = mapForecast(moved)
    const fixed = mapForecast({ ...moved, timezone: undefined })
    const pick = (f: ReturnType<typeof mapForecast>, stamp: string) => f.hours.find((h) => h.time === stamp)!.temperature
    // Before the change both agree; after it they read the table an hour apart.
    expect(pick(own, '2026-10-24T14:00')).toBe(pick(fixed, '2026-10-24T14:00'))
    const after = own.hours.filter((h) => h.time >= '2026-10-26T00:00')
    expect(after.some((h) => h.temperature !== pick(fixed, h.time))).toBe(true)
  })

  it('computes today\'s rain chance from the hours still ahead (audit bug 8)', () => {
    const f = mapForecast(live)
    const today = f.days.find((d) => d.date === '2026-11-17')!
    const ahead = f.hours.filter((h) => h.time > f.current.time && h.time <= '2026-11-18T00:00')
    expect(today.precipProbMax).toBeLessThanOrEqual(Math.max(...ahead.map((h) => h.precipProb ?? 0)))
  })
})
