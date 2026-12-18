import { describe, expect, it } from 'vitest'
import { agoText, clockAt, clockIn, firstRainHour, frameAge, frameIsStale, rainClock, rainWithinThreeHours } from './timing'

describe('rain within three hours', () => {
  // A rain row covers the hour that ends at its stamp: "00:00" is the rain of 23:00–24:00.
  const now = '2026-11-18T23:15'
  const next = '2026-11-19T00:00'
  const hours = (time: string, precipitation: number, precipProb: number | null = null) =>
    [{ time, precipitation, precipProb }]

  it('includes the hour under way, the hour that begins within three hours, and either rain threshold, across midnight', () => {
    expect(rainWithinThreeHours(hours(next, 0.1), now)).toBe(true)
    expect(rainWithinThreeHours(hours('2026-11-19T03:00', 0, 50), now)).toBe(true)
    expect(rainWithinThreeHours(hours('2026-11-19T01:00', 0.09, 49), now)).toBe(false)
  })

  it('excludes the hour that has already fallen and rain that begins past the window', () => {
    expect(rainWithinThreeHours([
      ...hours('2026-11-18T23:00', 4),
      ...hours('2026-11-19T04:00', 4, 100),
    ], now)).toBe(false)
    expect(rainWithinThreeHours([], now)).toBe(false)
  })

  it('reads the calibrated chance where there is one, and only it', () => {
    const hour = { time: next, precipitation: 0.4, precipProb: 80 }
    expect(rainWithinThreeHours([{ ...hour, rainChance: 29 }], now)).toBe(false)
    expect(rainWithinThreeHours([{ ...hour, precipitation: 0, precipProb: 10, rainChance: 30 }], now)).toBe(true)
    expect(rainWithinThreeHours([{ ...hour, precipitation: 0, precipProb: 10, rainChance: null }], now)).toBe(false)
  })

  it('does not turn melted snow in the forecast into a rain alert', () => {
    const precipitation = { time: next, precipitation: 0.8, precipProb: 60 }
    expect(rainWithinThreeHours([{ ...precipitation, weatherCode: 73 }], now)).toBe(false)
    expect(rainWithinThreeHours([{ ...precipitation, weatherCode: 63 }], now)).toBe(true)
  })

  it('names the rain by the start of its hour, or by now once that hour has begun', () => {
    const rain = { time: '2026-11-18T15:00', precipitation: 2, precipProb: 80 }
    expect(firstRainHour([rain], '2026-11-18T12:10')?.time).toBe('2026-11-18T15:00')
    expect(rainClock(rain, '2026-11-18T12:10')).toBe('14:00')
    expect(rainClock(rain, '2026-11-18T14:22')).toBe('14:20')
    expect(firstRainHour([rain], '2026-11-18T15:20')).toBeUndefined()
  })
})

describe('frame age', () => {
  const now = Date.UTC(2026, 10, 18, 12, 0)

  it('shows unavailable, current, and minute ages in Hebrew', () => {
    expect(frameAge(null, now)).toBe('—')
    expect(frameAge(now - 59_999, now)).toBe('עכשיו')
    expect(frameAge(now + 15_000, now)).toBe('עכשיו')
    expect(frameAge(now - 20 * 60_000, now)).toBe('לפני 20 דק׳')
  })

  it('marks frames stale only when older than 45 minutes', () => {
    expect(frameIsStale(null, now)).toBe(false)
    expect(frameIsStale(now - 45 * 60_000, now)).toBe(false)
    expect(frameIsStale(now - 45 * 60_000 - 1, now)).toBe(true)
  })
})

describe('clock in', () => {
  it('rounds to five minutes and crosses midnight', () => {
    expect(clockIn('2026-11-18T15:12', 28)).toBe('15:40')
    expect(clockIn('2026-11-18T23:50', 20)).toBe('00:10')
  })
})

describe('picture age in words', () => {
  it('rounds the way people say it, never "93 דק׳"', () => {
    expect([3, 7, 22, 58, 76, 93, 118].map((m) => agoText(m)))
      .toEqual(['עכשיו', 'לפני 5 דק׳', 'לפני 20 דק׳', 'לפני שעה', 'לפני שעה ורבע', 'לפני שעה וחצי', 'לפני שעתיים'])
    expect(agoText(52)).toBe('לפני 50 דק׳')
    expect(agoText(180)).toBe('לפני יותר משעתיים')
  })

  it('spells minutes out for screen readers', () => {
    expect(agoText(22, true)).toBe('לפני 20 דקות')
    expect(agoText(76, true)).toBe('לפני שעה ורבע')
  })

  it('gives the place’s clock for a frame', () => {
    expect(clockAt(Date.UTC(2026, 10, 18, 12, 40), 'Asia/Jerusalem')).toBe('14:40')
  })
})
