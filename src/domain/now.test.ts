import { describe, expect, it } from 'vitest'
import { rollForward } from './now'
import type { Forecast, HourPoint } from './types'

const hour = (time: string, over: Partial<HourPoint> = {}): HourPoint => ({
  time, temperature: 24, precipProb: 0, precipitation: 0, weatherCode: 0, cloudCover: 10,
  thickCloud: 5, cloudLow: 0, cloudMid: 5, cloudHigh: 5, windSpeed: 12, windGusts: 20,
  windDirection: 290, humidity: 42, visibility: 30000, snowDepth: 0, ...over,
})

const makeForecast = (hours: HourPoint[]): Forecast => ({
  placeId: 'shadmot-mehola',
  elevation: -175,
  current: {
    time: '2026-11-17T05:15', temperature: 14, feelsLike: 14, isDay: false, weatherCode: 45,
    cloudCover: 90, thickCloud: 90, cloudLow: 85, cloudMid: 20, windSpeed: 3, windGusts: 6,
    windDirection: 110, precipitation: 0, snowfall: 0, visibility: 1200, humidity: 98,
  },
  hours,
  days: [{
    date: '2026-11-17', weatherCode: 0, tempMax: 26, tempMin: 14, precipProbMax: 0, precipSum: 0,
    windGustsMax: 20, sunrise: '2026-11-17T06:08', sunset: '2026-11-17T16:36',
    lowConfidence: false, confidence: 'high', spread: { tempMax: 0, tempMin: 0, precipProb: 0 },
  }],
  air: null, nowcast: null, normals: null, fetchedAt: 0, source: 'test', models: [],
})

describe('rollForward', () => {
  it('replaces stale dawn humidity, visibility, windDirection and cloud layers from the present hour', () => {
    const base = makeForecast([hour('2026-11-17T12:00')])
    const rolled = rollForward(base, '2026-11-17T12:25')
    expect(rolled.current).toMatchObject({
      time: '2026-11-17T12:25', isDay: true, temperature: 24, weatherCode: 0,
      humidity: 42, visibility: 30000, windDirection: 290, cloudLow: 0, cloudMid: 5, cloudHigh: 5, thickCloud: 5,
    })
  })

  it('clears stale humidity, visibility and cloud layers to null when the hourly row lacks them, keeping windDirection', () => {
    const base = makeForecast([hour('2026-11-17T12:00', { humidity: null, visibility: null, windDirection: null, cloudLow: null, cloudMid: null, thickCloud: undefined })])
    const rolled = rollForward(base, '2026-11-17T12:25')
    expect(rolled.current.humidity).toBeNull()
    expect(rolled.current.visibility).toBeNull()
    expect(rolled.current.cloudLow).toBeNull()
    expect(rolled.current.cloudMid).toBeNull()
    expect(rolled.current.thickCloud).toBeNull()
    expect(rolled.current.windDirection).toBe(110)
  })

  it('returns the forecast unchanged when current is already in the present hour', () => {
    const base = makeForecast([hour('2026-11-17T05:00')])
    expect(rollForward(base, '2026-11-17T05:40')).toBe(base)
  })

  it('keeps a felt temperature for a cold windy hour instead of the air temperature (audit bug 4)', () => {
    const base = makeForecast([hour('2026-11-17T12:00', { temperature: 8, windSpeed: 35 })])
    const rolled = rollForward(base, '2026-11-17T12:05')
    expect(rolled.current.temperature).toBe(8)
    expect(rolled.current.feelsLike).toBeLessThan(5)
  })

  it('writes a 15-minute total, not the hour\'s, so a 2 mm hour stays 2 mm/h in the scene (audit bug 4)', () => {
    const base = makeForecast([hour('2026-11-17T12:00', { precipitation: 2, weatherCode: 63 })])
    const rolled = rollForward({ ...base, current: { ...base.current, snowfall: 0.4 } }, '2026-11-17T12:05')
    expect(rolled.current.precipitation).toBe(0.5)
    expect(rolled.current.snowfall).toBe(0) // no stale snow from the previous reading
    const snowy = rollForward(makeForecast([hour('2026-11-17T12:00', { precipitation: 2, weatherCode: 73, temperature: -1 })]), '2026-11-17T12:05')
    expect(snowy.current.snowfall).toBeCloseTo(0.35)
  })

  it('interpolates to the minute between the hour rows', () => {
    const base = makeForecast([hour('2026-11-17T12:00', { temperature: 20 }), hour('2026-11-17T13:00', { temperature: 22 })])
    expect(rollForward(base, '2026-11-17T12:30').current.temperature).toBe(21)
  })

  it('keeps today\'s high at or above "now" and drops rain chances already past', () => {
    const base = makeForecast([hour('2026-11-17T09:00', { precipProb: 90 }), hour('2026-11-17T12:00', { temperature: 27 }),
      hour('2026-11-17T13:00', { temperature: 27, precipProb: 10 })])
    const wet = { ...base, days: [{ ...base.days[0], precipProbMax: 90 }] }
    const rolled = rollForward(wet, '2026-11-17T12:10')
    expect(rolled.days[0].tempMax).toBe(27)
    expect(rolled.days[0].precipProbMax).toBe(10)
  })
})
