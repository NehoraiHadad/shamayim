import { describe, expect, it } from 'vitest'
import { makeForecast, TODAY } from '../test/makeForecast'
import { composeSummary } from './compose'

const at = (hhmm: string) => `${TODAY}T${hhmm}`
const wet = (prob: number) => ({ precipProb: prob, precipitation: 0.3, weatherCode: 61, cloudCover: 90 })
const noDoubleExpected = (s: string[]) => expect(s.join(' ')).not.toMatch(/צפוי[^.]*\.\s*[^.]*צפוי/)

describe('composeSummary — rain wording at night', () => {
  it('says "בהמשך הלילה" when it is already night, and "גשום" for a likely-rain tomorrow', () => {
    const f = makeForecast([
      { max: 18, min: 10 },
      { max: 17, min: 10 },
      { max: 16, min: 9, hour: (h) => (h >= 2 && h <= 18 ? wet(80) : {}) },
    ])
    const s = composeSummary(f, at('23:00'))
    expect(s[0]).toMatch(/^צפוי גשם בהמשך הלילה/)
    expect(s.at(-1)).toBe('מחר גשום וקריר, עד ⁦16°⁩.')
    noDoubleExpected(s)
  })

  it('keeps "בלילה" when the night is still ahead', () => {
    const f = makeForecast([
      { max: 18, min: 10 },
      { max: 17, min: 10, hour: (h) => (h >= 23 ? wet(80) : {}) },
      { max: 16, min: 9 },
    ])
    expect(composeSummary(f, at('17:00'))[0]).toMatch(/^צפוי גשם בלילה/)
  })

  it('puts a possible rain tomorrow after the temperature', () => {
    const f = makeForecast([
      { max: 24, min: 15 },
      { max: 24, min: 15 },
      { max: 23, min: 15, hour: (h) => (h >= 12 && h < 16 ? wet(40) : {}) },
    ])
    const s = composeSummary(f, at('21:00'))
    expect(s.at(-1)).toMatch(/^מחר .+, עד ⁦\d+°⁩, וייתכן גשם\.$/)
    expect(s.join(' ')).not.toContain('ייתכן גשם ו')
    noDoubleExpected(s)
  })
})
