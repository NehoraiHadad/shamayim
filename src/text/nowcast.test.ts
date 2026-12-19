import { describe, expect, it } from 'vitest'
import type { RadarTiming } from '../domain/types'
import { makeForecast, TODAY } from '../test/makeForecast'
import { modelChange, radarChange, timingNow } from './nowcast'
import { nowcastPhrase } from './phrases'

const at = (time: string) => `${TODAY}T${time}`
/** Rain falls in the hours h:00–h+1:00 that `rain(h)` names; Open-Meteo stamps each at its end (h+1:00). */
const hourly = (rain: (h: number) => boolean) =>
  makeForecast([{ max: 20, min: 10 }, { max: 20, min: 10, hour: (h) => rain(h - 1) ? { precipProb: 70, precipitation: 1 } : {} },
    { max: 20, min: 10 }])
const timing = (t: Partial<RadarTiming>): RadarTiming =>
  ({ at: at('10:00'), startsIn: null, stopsIn: null, raining: false, band: 0, dryFor: 0, ...t })

describe('modelChange (no radar): the models\' hourly rows, each the hour ending at its stamp', () => {
  it('times the stop at the start of the first of two dry hours', () => {
    // Rain 10:00–11:00 and 11:00–12:00, then dry: at 10:20 it stops at 12:00, 100 minutes on.
    expect(modelChange(hourly((h) => h === 10 || h === 11), at('10:20'))).toEqual({ kind: 'stop', minutes: 100, source: 'model' })
    expect(modelChange(hourly((h) => h === 10), at('10:20'))).toEqual({ kind: 'stop', minutes: 40, source: 'model' })
  })
  it('the row stamped with the hour now under way is the past: rain 9–10 is no stop at 10:20', () => {
    expect(modelChange(hourly((h) => h === 9), at('10:20'))).toBeNull()
  })
  it('says nothing when it is dry now, when the rain lasts past the horizon, or when one dry hour breaks it', () => {
    expect(modelChange(hourly((h) => h === 11), at('10:20'))).toBeNull()
    expect(modelChange(hourly((h) => h >= 10 && h < 16), at('10:20'))).toBeNull()
    expect(modelChange(hourly((h) => h === 10 || h === 12), at('10:20'))).toBeNull()
  })
  it('a model drizzle under the "possible" chance is not rain', () => {
    const f = makeForecast([{ max: 20, min: 10 }, { max: 20, min: 10, hour: (h) => h === 11 ? { precipProb: 20, precipitation: 0.3 } : {} },
      { max: 20, min: 10 }])
    expect(modelChange(f, at('10:20'))).toBeNull()
  })
})

describe('the rain map\'s timing', () => {
  it('is counted on from the minute it was read, and dropped once it is old', () => {
    expect(timingNow(timing({ startsIn: 25, dryFor: 25 }), at('10:05'))).toMatchObject({ at: at('10:05'), startsIn: 20, dryFor: 20 })
    expect(timingNow(timing({ stopsIn: 'longer', raining: true }), at('10:05'))).toMatchObject({ stopsIn: 'longer' })
    expect(timingNow(timing({ startsIn: 25 }), at('10:20'))).toBeNull()
    expect(timingNow(undefined, at('10:00'))).toBeNull()
  })
  it('gives a start, a stop, or nothing', () => {
    expect(radarChange(timing({ startsIn: 25, band: 3 }))).toEqual({ kind: 'start', minutes: 25, source: 'radar', band: 3 })
    expect(radarChange(timing({ stopsIn: 0, raining: true, band: 1 }))).toEqual({ kind: 'stop', minutes: 0, source: 'radar', band: 1 })
    expect(radarChange(timing({ stopsIn: 'longer', raining: true }))).toBeNull()
    expect(radarChange(timing({ dryFor: 60 }))).toBeNull()
  })
})

describe('nowcastPhrase', () => {
  it.each([[0, 'כמה דקות'], [10, 'כמה דקות'], [24, 'כ־25 דקות'], [44, 'כ־45 דקות'], [61, 'כשעה'], [88, 'כשעה וחצי']])
  ('the radar\'s %i minutes in the rain map\'s words (%s)', (minutes, when) => {
    expect(nowcastPhrase({ kind: 'start', minutes, source: 'radar', band: 2 })).toBe(`גשם צפוי להתחיל בעוד ${when}.`)
    expect(nowcastPhrase({ kind: 'start', minutes, source: 'radar', band: 1 })).toBe(`ייתכן גשם קל בעוד ${when}.`)
  })
  it('a radar stop within ten minutes is "בדקות הקרובות"; heavy rain and snow are named', () => {
    expect(nowcastPhrase({ kind: 'stop', minutes: 5, source: 'radar', band: 2 })).toBe('הגשם צפוי להיפסק בדקות הקרובות.')
    expect(nowcastPhrase({ kind: 'stop', minutes: 35, source: 'radar', band: 2 })).toBe('הגשם צפוי להיפסק בעוד כ־35 דקות.')
    expect(nowcastPhrase({ kind: 'start', minutes: 30, source: 'radar', band: 3 })).toBe('גשם חזק צפוי להתחיל בעוד כ־30 דקות.')
    expect(nowcastPhrase({ kind: 'start', minutes: 30, source: 'radar', band: 3 }, true)).toBe('שלג צפוי להתחיל בעוד כ־30 דקות.')
  })
  it('the models know the hour only', () => {
    expect(nowcastPhrase({ kind: 'stop', minutes: 40, source: 'model' })).toBe('הגשם צפוי להיפסק בשעה הקרובה.')
    expect(nowcastPhrase({ kind: 'stop', minutes: 100, source: 'model' })).toBe('הגשם צפוי להיפסק בשעתיים הקרובות.')
  })
})
