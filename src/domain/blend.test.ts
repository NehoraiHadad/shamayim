import { describe, expect, it } from 'vitest'
import { blendNumber, blendWeatherCode, cappedDayCode, iconWeight, supportedCode } from './blend'
import { confidenceFor } from './confidence'
describe('multi-model blending', () => {
  it('uses ICON short-range and ECMWF later/yesterday weights', () => {
    expect(iconWeight(-1)).toBe(0.4); expect(iconWeight(0)).toBe(0.6)
    expect(iconWeight(4)).toBe(0.6); expect(iconWeight(5)).toBe(0.4)
  })
  it('falls back when either model is missing', () => {
    expect(blendNumber({ icon: null, ecmwf: 12 }, 0.6)).toBe(12)
    expect(blendNumber({ icon: 8, ecmwf: null }, 0.4)).toBe(8)
  })
  it('lets a sufficiently probable wet code win', () => {
    expect(blendWeatherCode({ icon: 2, ecmwf: 61 }, { icon: 10, ecmwf: 40 }, 0.6)).toBe(61)
    expect(blendWeatherCode({ icon: 2, ecmwf: 61 }, { icon: 10, ecmwf: 39 }, 0.6)).toBe(2)
  })
  it('a trace of drizzle under a model’s own thin sky does not make the hour wet', () => {
    const prob = { icon: 0, ecmwf: 98 }
    // 29 Nov 2026, 17:00: 0.1 mm/h at 42 % of its own cover.
    expect(blendWeatherCode({ icon: 2, ecmwf: 51 }, prob, 0.6, { cover: { icon: 59, ecmwf: 42 }, rate: { icon: 0, ecmwf: 0.1 } })).toBe(2)
    // The model weighted most is the drizzling one: its code falls to its own sky's.
    expect(blendWeatherCode({ icon: 2, ecmwf: 51 }, prob, 0.4, { cover: { icon: 59, ecmwf: 9 }, rate: { icon: 0, ecmwf: 0.2 } })).toBe(0)
    // Without support given, as before.
    expect(blendWeatherCode({ icon: 2, ecmwf: 51 }, prob, 0.6)).toBe(51)
  })
  it('keeps real rain: a rate from 0.5 mm/h, a cover from half, showers and thunder, unknowns', () => {
    expect(supportedCode(51, 49, 0.2)).toBe(2)
    expect(supportedCode(51, 49, 0.4)).toBe(2)
    expect(supportedCode(51, 50, 0.2)).toBe(51)
    expect(supportedCode(53, 20, 0.5)).toBe(53)
    expect(supportedCode(61, 20, 1.5)).toBe(61)
    expect(supportedCode(80, 10, 0.1)).toBe(80)
    expect(supportedCode(95, 10, 0)).toBe(95)
    expect(supportedCode(51, null, 0.1)).toBe(51)
    expect(supportedCode(51, 10, null)).toBe(51)
    expect(supportedCode(3, 10, 0.1)).toBe(3)
    expect(supportedCode(45, 10, 0)).toBe(45)
    expect([supportedCode(53, 10, 0), supportedCode(53, 25, 0), supportedCode(53, 40, 0)]).toEqual([0, 1, 2])
  })
  it('caps a model’s wet day code only when none of its hours could rain', () => {
    expect(cappedDayCode(51, 3)).toBe(3)
    expect(cappedDayCode(51, 51)).toBe(51)
    expect(cappedDayCode(63, 53)).toBe(63)
    expect(cappedDayCode(80, 2)).toBe(80)
    expect(cappedDayCode(51, null)).toBe(51)
    expect(cappedDayCode(2, 0)).toBe(2)
  })
  it('assigns all confidence levels', () => {
    expect(confidenceFor({ tempMax: 2, precipProb: 19 }, 0)).toBe('high')
    expect(confidenceFor({ tempMax: 2.1, precipProb: 19 }, 0)).toBe('medium')
    expect(confidenceFor({ tempMax: 0, precipProb: 40 }, 0)).toBe('low')
    expect(confidenceFor({ tempMax: 0, precipProb: 0 }, 5)).toBe('low')
  })
})
