import { describe, expect, it } from 'vitest'
import type { DayPoint, HourPoint } from '../types'
import { applyImsBlend, IMS_SHARE, placeFactor, valueAt, type ImsPoint, type ImsStep } from './imsBlend'

const H = 3600_000
const OFFSET = 2 * 3600  // Israel in winter
/** UTC epoch of a local Israel-winter "YYYY-MM-DDTHH:00". */
const at = (local: string) => Date.parse(`${local}:00Z`) - OFFSET * 1000

function hour(time: string, temperature = 20, humidity: number | null = 60, windSpeed = 10): HourPoint {
  return { time, temperature, humidity, windSpeed, windGusts: 20, precipProb: 0, precipitation: 0, weatherCode: 0,
    cloudCover: 0, snowDepth: 0 }
}
const day = (date: string): DayPoint => ({ date, weatherCode: 0, tempMax: 21, tempMin: 15, precipProbMax: 0, precipSum: 0,
  windGustsMax: 20, sunrise: `${date}T06:20`, sunset: `${date}T16:40`, lowConfidence: false, confidence: 'high',
  spread: { tempMax: 0, tempMin: 0, precipProb: 0 } })

const steady = (from: string, hours: number, value: [number, number, number]): ImsStep[] =>
  Array.from({ length: hours }, (_, i) => [at(from) + i * H, ...value])
const opts = { now: '2026-11-29T10:00', utcOffsetSeconds: OFFSET, elevation: 50 }

describe('IMS blend share by place', () => {
  it('is full near the point and fades to none, sooner for temperature', () => {
    expect(placeFactor('wind', { km: 2, height: null }, 50)).toBe(1)
    expect(placeFactor('wind', { km: 7.5, height: null }, 50)).toBeCloseTo(0.5)
    expect(placeFactor('wind', { km: 12, height: null }, 50)).toBe(0)
    expect(placeFactor('temperature', { km: 5, height: 50 }, 50)).toBeCloseTo(0.5)
    expect(placeFactor('temperature', { km: 7, height: 50 }, 50)).toBe(0)
  })

  it('cuts temperature by height difference, and gives none where a height is unknown', () => {
    expect(placeFactor('temperature', { km: 1, height: 150 }, 50)).toBe(1)
    expect(placeFactor('temperature', { km: 1, height: 250 }, 50)).toBeCloseTo(0.5)
    expect(placeFactor('temperature', { km: 1, height: 800 }, 50)).toBe(0)
    expect(placeFactor('temperature', { km: 1, height: null }, 50)).toBe(0)
    expect(placeFactor('temperature', { km: 1, height: 50 }, null)).toBe(0)
    expect(placeFactor('humidity', { km: 1, height: 800 }, 50)).toBe(1)
  })
})

describe('IMS steps in time', () => {
  const six: ImsStep[] = [[at('2026-11-29T08:00'), 12, 60, 10], [at('2026-11-29T14:00'), 18, 40, 16]]
  it('reads the 6-hourly city steps across, linearly', () => {
    expect(valueAt(six, 1, at('2026-11-29T11:00'))).toBeCloseTo(15)
    expect(valueAt(six, 3, at('2026-11-29T14:00'))).toBe(16)
  })
  it('keeps the shape of the own curve between steps, and the line where the curve lacks an hour', () => {
    // Own forecast 10° / 17° / 16° at 08, 11 and 14: 4° above its own line at 11.
    const own = new Map([[at('2026-11-29T08:00'), 10], [at('2026-11-29T11:00'), 17], [at('2026-11-29T14:00'), 16]])
    expect(valueAt(six, 1, at('2026-11-29T11:00'), (t) => own.get(t))).toBeCloseTo(15 + 4)
    expect(valueAt(six, 1, at('2026-11-29T14:00'), (t) => own.get(t))).toBe(18)
    own.delete(at('2026-11-29T08:00'))
    expect(valueAt(six, 1, at('2026-11-29T11:00'), (t) => own.get(t))).toBeCloseTo(15)
  })
  it('reads nothing outside the steps or across a long gap', () => {
    expect(valueAt(six, 1, at('2026-11-29T07:00'))).toBeNull()
    expect(valueAt(six, 1, at('2026-11-29T15:00'))).toBeNull()
    expect(valueAt([six[0], [at('2026-11-29T20:00'), 9, 70, 5]], 1, at('2026-11-29T12:00'))).toBeNull()
  })
})

describe('applyImsBlend', () => {
  const hours = ['2026-11-29T10:00', '2026-11-29T11:00', '2026-12-02T10:00'].map((t) => hour(t))
  const days = [day('2026-11-29'), day('2026-12-02')]
  const inca: ImsPoint = { source: 'inca', km: 1, height: 60, steps: [...steady('2026-11-29T09:00', 4, [10, 90, 0]),
    ...steady('2026-12-02T09:00', 3, [10, 90, 0])] }

  it('mixes the near point in at the starting shares, today to the day after only', () => {
    const out = applyImsBlend(hours, days, [inca], opts)
    expect(out.used).toBe(true)
    const w = IMS_SHARE.temperature.inca
    expect(out.hours[0].temperature).toBeCloseTo((1 - w) * 20 + w * 10, 1)
    expect(out.hours[0].windSpeed).toBeCloseTo((1 - IMS_SHARE.wind.inca) * 10, 1)
    const h = IMS_SHARE.humidity.inca
    expect(out.hours[0].humidity).toBe(Math.round((1 - h) * 60 + h * 90))
    expect(out.hours[0].imsShare).toEqual({ temperature: w, humidity: h, wind: IMS_SHARE.wind.inca })
    expect(out.hours[2]).toBe(hours[2])  // three days ahead: untouched
    expect(out.days[0].tempMax).toBeCloseTo(21 - w * 10, 1)  // the day's high moves with the hours
    expect(out.days[1]).toBe(days[1])
    expect(hours[0].temperature).toBe(20)  // input not changed
  })

  it('takes the mean of a near city point and a near INCA point', () => {
    const city: ImsPoint = { source: 'city', km: 2, height: 40, steps: steady('2026-11-29T08:00', 6, [16, 40, 20]) }
    const out = applyImsBlend(hours, days, [inca, city], opts)
    // the two values are averaged; the share is the larger of the two sources'
    const w = Math.max(IMS_SHARE.temperature.inca, IMS_SHARE.temperature.city)
    expect(out.hours[0].temperature).toBeCloseTo((1 - w) * 20 + w * 13, 1)
    const h = Math.max(IMS_SHARE.humidity.inca, IMS_SHARE.humidity.city)
    expect(out.hours[0].humidity).toBe(Math.round((1 - h) * 60 + h * 65))
  })

  it('changes nothing without points, or with only far ones', () => {
    expect(applyImsBlend(hours, days, null, opts)).toEqual({ hours, days, used: false })
    const far = applyImsBlend(hours, days, [{ ...inca, km: 20 }], opts)
    expect(far.used).toBe(false)
    expect(far.hours).toBe(hours)
  })

  it('follows the own curve between city steps by day, and the line at night', () => {
    const w = IMS_SHARE.temperature.city
    const row = (from: string, temps: number[]) =>
      temps.map((t, i) => hour(new Date(Date.parse(`${from}:00Z`) + i * H).toISOString().slice(0, 16), t))
    const steps = (a: string, b: string): ImsPoint =>
      ({ source: 'city', km: 1, height: 50, steps: [[at(a), 12, 60, 10], [at(b), 18, 40, 10]] })
    const curve = [10, 14, 16, 17, 17, 17, 16]
    const byDay = applyImsBlend(row('2026-11-29T08:00', curve), [], [steps('2026-11-29T08:00', '2026-11-29T14:00')], opts)
    expect(byDay.hours[3].temperature).toBeCloseTo((1 - w) * 17 + w * (15 + 4), 1)
    const byNight = applyImsBlend(row('2026-11-29T20:00', curve), [], [steps('2026-11-29T20:00', '2026-11-30T02:00')], opts)
    expect(byNight.hours[3].temperature).toBeCloseTo((1 - w) * 17 + w * 15, 1)
  })

  it('moves the gust by half the wind\'s shift', () => {
    const calm: ImsPoint = { source: 'city', km: 1, height: 50, steps: steady('2026-11-29T08:00', 6, [20, 60, 2]) }
    const out = applyImsBlend(hours, days, [calm], opts)
    expect(out.hours[0].windGusts).toBeCloseTo(20 + (out.hours[0].windSpeed - 10) / 2, 1)
    expect(out.hours[0].windGusts).toBeLessThan(20)
  })

  it('keeps the gust at least the blended wind', () => {
    const windy: ImsPoint = { source: 'city', km: 1, height: 50, steps: steady('2026-11-29T08:00', 6, [20, 60, 80]) }
    const out = applyImsBlend(hours, days, [windy], opts)
    expect(out.hours[0].windGusts).toBeGreaterThanOrEqual(out.hours[0].windSpeed)
  })
})
