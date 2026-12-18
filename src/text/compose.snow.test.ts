import { describe, expect, it } from 'vitest'
import type { HourPoint } from '../domain/types'
import { makeForecast, TODAY } from '../test/makeForecast'
import { composeSummary } from './compose'
import { dayTempWord, upTo } from './phrases'
import { wearTip } from './wear'

const at = (hhmm: string) => `${TODAY}T${hhmm}`
/** Moderate snow on the Hermon: code 73, −1 °C, 90 %, 1.5 mm of melted water an hour (rows stamped at the hour's end). */
const SNOW: Partial<HourPoint> = { weatherCode: 73, temperature: -1, precipProb: 90, precipitation: 1.5, cloudCover: 100 }
const RAIN: Partial<HourPoint> = { weatherCode: 63, temperature: 2, precipProb: 90, precipitation: 1.5, cloudCover: 100 }
const hermon = (wet: (h: number) => Partial<HourPoint> | null, day = 1) => {
  const spec = { max: 0, min: -4 }
  return makeForecast([0, 1, 2].map((i) => i === day
    ? { ...spec, hour: (h: number) => (h > 10 && h <= 20 ? wet(h) ?? {} : {}) } : spec))
}

describe('a snow day on the Hermon', () => {
  it('says snow, with no millimetres and no flood, and a cold day is "קר"', () => {
    const s = composeSummary(hermon(() => SNOW), at('07:00'))
    expect(s).toEqual(['שלג כבד בהמשך הבוקר.', `קר, ${upTo(0)}.`])
    expect(s.join(' ')).not.toMatch(/גשם|מ״מ|שיטפונות/)
    expect(wearTip(hermon(() => SNOW), at('07:00'))!.text).toContain('צפוי שלג לאורך היום')
  })

  it('likely snow without the amount of a heavy day', () => {
    const light = composeSummary(hermon(() => ({ ...SNOW, precipitation: 0.3, precipProb: 60 })), at('07:00'))
    expect(light[0]).toBe('צפוי שלג בהמשך הבוקר.')
  })

  it('rain mixed with snow says so, and floods only from the rain that falls as rain', () => {
    const mixed = hermon((h) => (h % 2 ? SNOW : RAIN))
    expect(composeSummary(mixed, at('07:00'))[0]).toBe('צפוי גשם מעורב בשלג בהמשך הבוקר.')
    const deepSnow = composeSummary(hermon(() => ({ ...SNOW, precipitation: 4 })), at('07:00')).join(' ')
    expect(deepSnow).not.toContain('שיטפונות')
    const wetMix = composeSummary(hermon((h) => (h % 2 ? SNOW : { ...RAIN, precipitation: 4 })), at('07:00')).join(' ')
    expect(wetMix).toContain('חשש לשיטפונות בנחלים')
  })

  it('tomorrow\'s snow, the evening before', () => {
    const s = composeSummary(hermon(() => SNOW, 2), at('21:00'))
    expect(s[1]).toBe(`מחר קר ומושלג, ${upTo(0)}.`)
  })
})

describe('the day word for a cold day', () => {
  it('is "קר" under 10° and "קריר" from 10°', () => {
    expect(dayTempWord(0)).toBe('קר')
    expect(dayTempWord(9.9)).toBe('קר')
    expect(dayTempWord(10)).toBe('קריר')
    expect(dayTempWord(17.9)).toBe('קריר')
  })
})
