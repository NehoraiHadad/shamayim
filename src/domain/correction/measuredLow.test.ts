import { describe, expect, it } from 'vitest'
import type { DayPoint, HourPoint } from '../types'
import { applyMeasuredLow, lowSpeaksFor, type MeasuredLow } from './measuredLow'

const WINTER = () => 7200
const TODAY = '2026-12-25'
const at = (clock: string) => Date.parse(`${TODAY}T${clock}:00+02:00`)
const day = (date: string, tempMin: number) => ({ date, tempMin, tempMax: 25, sunrise: `${date}T06:36`, sunset: `${date}T16:41`,
  spread: { tempMin: 1.4, tempMax: 1, precipProb: 0 } }) as DayPoint
const days = [day('2026-12-24', 8), day(TODAY, 9.7), day('2026-12-26', 10)]
/** The forecast's hours: 9.7° at dawn, `evening` at 23:00, and a colder tomorrow. */
const hours = (evening: number) => [['00:00', 13], ['05:00', 10], ['06:00', 9.7], ['12:00', 24], ['20:00', evening + 3], ['23:00', evening]]
  .map(([clock, temperature]) => ({ time: `${TODAY}T${clock}`, temperature }) as HourPoint)
  .concat({ time: '2026-12-26T00:00', temperature: 2 } as HourPoint)
const low = (temperature: number, until: string): MeasuredLow => ({ date: TODAY, temperature, until: at(until), height: 475, town: false })

describe('today\'s low as measured', () => {
  it('replaces the forecast after sunrise, up or down, with no doubt left on it', () => {
    const [, colder] = applyMeasuredLow(days, hours(14), low(4, '09:00'), TODAY, WINTER)
    expect(colder.tempMin).toBe(4)
    expect(colder.spread).toEqual({ tempMin: 0, tempMax: 1, precipProb: 0 })
    expect(applyMeasuredLow(days, hours(14), low(12.3, '09:00'), TODAY, WINTER)[1].tempMin).toBe(12.3)
    expect(days[1].tempMin).toBe(9.7)
  })

  it('leaves the evening its say: the day\'s low can still come', () => {
    const [, d] = applyMeasuredLow(days, hours(7.5), low(11, '09:00'), TODAY, WINTER)
    expect(d.tempMin).toBe(7.5) // not tomorrow's 2° at 00:00
    expect(d.spread.tempMin).toBe(1.4)
  })

  it('covers the hours since a station fell silent with the forecast', () => {
    expect(applyMeasuredLow(days, hours(14), low(11, '20:30'), TODAY, WINTER)[1].tempMin).toBe(11)
    expect(applyMeasuredLow(days, hours(7.5), low(11, '10:00'), TODAY, WINTER)[1].tempMin).toBe(7.5)
  })

  it('before sunrise keeps the forecast, unless it was already colder', () => {
    expect(applyMeasuredLow(days, hours(14), low(12, '03:00'), TODAY, WINTER)).toBe(days)
    expect(applyMeasuredLow(days, hours(14), low(8.8, '03:00'), TODAY, WINTER)[1].tempMin).toBe(8.8)
  })

  it('ignores another day\'s low, a faulty reading, and no reading', () => {
    expect(applyMeasuredLow(days, hours(14), { ...low(4, '09:00'), date: '2026-12-24' }, TODAY, WINTER)).toBe(days)
    expect(applyMeasuredLow(days, hours(14), low(-9, '09:00'), TODAY, WINTER)).toBe(days)
    expect(applyMeasuredLow(days, hours(14), null, TODAY, WINTER)).toBe(days)
  })
})

describe('whose low it is', () => {
  const station = low(4, '09:00')
  it('asks for the same height and the same kind of place', () => {
    expect(lowSpeaksFor(station, { settlementType: 'village' }, 480)).toBe(true)
    expect(lowSpeaksFor(station, {}, 480)).toBe(true) // kind not known
    expect(lowSpeaksFor(station, { settlementType: 'village' }, 560)).toBe(false)
    expect(lowSpeaksFor(station, { settlementType: 'village' }, null)).toBe(false)
    // A mast in the fields for a town, and a town's for a village.
    expect(lowSpeaksFor(station, { settlementType: 'town' }, 480)).toBe(false)
    expect(lowSpeaksFor({ ...station, town: true }, { settlementType: 'village' }, 480)).toBe(false)
    expect(lowSpeaksFor({ ...station, town: true }, { settlementType: 'city' }, 480)).toBe(true)
  })
})
