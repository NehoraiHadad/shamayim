import { describe, expect, it } from 'vitest'
import type { CurrentWeather, DayPoint, HourPoint } from '../types'
import { clampTodayToNow, followDays, followNow, nowFromHours, todayRainFromNow } from './follow'

const hour = (time: string, over: Partial<HourPoint> = {}): HourPoint => ({
  time, temperature: 20, precipProb: 0, precipitation: 0, weatherCode: 0, cloudCover: 0, windSpeed: 10,
  windGusts: 20, humidity: 50, snowDepth: 0, ...over,
})
const day = (date: string, over: Partial<DayPoint> = {}): DayPoint => ({
  date, weatherCode: 0, tempMax: 25, tempMin: 12, precipProbMax: 0, precipSum: 0, windGustsMax: 20,
  sunrise: `${date}T06:30`, sunset: `${date}T16:40`, lowConfidence: false, confidence: 'high',
  spread: { tempMax: 0, tempMin: 0, precipProb: 0 }, ...over,
})
const current = (over: Partial<CurrentWeather> = {}): CurrentWeather => ({
  time: '2026-12-18T13:15', temperature: 18.1, feelsLike: 14, isDay: true, weatherCode: 0, cloudCover: 0,
  windSpeed: 13.2, windGusts: 21, windDirection: 270, precipitation: 0, snowfall: 0, visibility: null, humidity: 59, ...over,
})

describe('"now" from the corrected hours', () => {
  const hours = [
    hour('2026-12-18T13:00', { temperature: 17.6, windSpeed: 8.3, windGusts: 16, humidity: 54 }),
    hour('2026-12-18T14:00', { temperature: 17.2, windSpeed: 8.7, windGusts: 18, humidity: 52 }),
  ]

  it('takes the hours at the minute, plus the reading\'s own short-term detail', () => {
    const now = nowFromHours(current(), hours, { temperature: 0.2, windSpeed: 0.5 })
    expect(now.temperature).toBe(17.7) // 17.5 at 13:15 + 0.2
    expect(now.windSpeed).toBeCloseTo(8.9, 1)
    expect(now.humidity).toBe(54) // 53.5 rounds up
    expect(now.windGusts).toBe(16.5)
    expect(now.feelsLike).toBe(17.7) // mild: the air temperature, not ICON's apparent 14
  })

  it('agrees with the hour row at the hour, so the strip does not jump', () => {
    const now = nowFromHours(current({ time: '2026-12-18T14:00' }), hours)
    expect(now).toMatchObject({ temperature: 17.2, windSpeed: 8.7, windGusts: 18, humidity: 52 })
  })

  it('follows a correction exactly once', () => {
    const before = hours
    const after = hours.map((h) => ({ ...h, temperature: h.temperature + 2 }))
    const c = current()
    expect(followNow(c, before, after).temperature).toBe(20.1)
    expect(followNow(c, before, before).temperature).toBe(18.1)
  })
})

describe('days follow the hours', () => {
  it('moves the high and low by the hourly high and low', () => {
    const before = [hour('2026-12-18T05:00', { temperature: 10 }), hour('2026-12-18T14:00', { temperature: 20 })]
    const after = [before[0], { ...before[1], temperature: 22.5 }]
    const days = [day('2026-12-18', { tempMax: 21, tempMin: 9 }), day('2026-12-19')]
    const out = followDays(days, before, after)
    expect(out[0]).toMatchObject({ tempMax: 23.5, tempMin: 9 })
    expect(out[1]).toBe(days[1])
  })

  it('never shows a high below "now" or a low above it', () => {
    const days = [day('2026-12-18', { tempMax: 17, tempMin: 9 }), day('2026-12-19', { tempMax: 10 })]
    const out = clampTodayToNow(days, current({ temperature: 18.4 }))
    expect(out[0].tempMax).toBe(18.4)
    expect(out[1].tempMax).toBe(10)
    expect(clampTodayToNow(days, current({ temperature: 12 }))).toBe(days)
    expect(clampTodayToNow(days, current({ temperature: 7 }))[0].tempMin).toBe(7)
  })
})

describe('today\'s rain chance from the hours ahead', () => {
  const hours = [
    hour('2026-12-18T09:00', { precipProb: 90 }), hour('2026-12-18T10:00', { precipProb: 80 }),
    hour('2026-12-18T16:00', { precipProb: 20 }), hour('2026-12-18T23:00', { precipProb: 10 }),
    hour('2026-12-19T00:00', { precipProb: 30 }), hour('2026-12-19T05:00', { precipProb: 70 }),
  ]
  const days = [day('2026-12-18', { precipProbMax: 90 }), day('2026-12-19', { precipProbMax: 70 })]

  it('drops a wet morning once it is past', () => {
    const out = todayRainFromNow(days, hours, '2026-12-18T15:20')
    expect(out[0].precipProbMax).toBe(30) // 16:00 and the hour ending at midnight
    expect(out[1]).toBe(days[1])
  })

  it('keeps the day\'s value while the wet hours are ahead, and never raises it', () => {
    expect(todayRainFromNow(days, hours, '2026-12-18T08:10')).toBe(days)
  })
})
