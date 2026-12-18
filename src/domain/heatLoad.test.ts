import { describe, expect, it } from 'vitest'
import { heatLoad, heatLoadCategory, peakHeatLoad } from './heatLoad'

describe('heat load (IMS discomfort index)', () => {
  // Table 1 of the IMS note "עומס החום ומקדם אי הנוחות" (2022): temperature, humidity, heat load.
  it.each([
    [36, 20, 28.3], [36, 40, 30.7], [34, 55, 30.4], [22, 100, 22.0], [39, 40, 33.3], [32, 70, 29.8], [46, 25, 37.4],
    [36.9, 69, 34.4], // Tzemah, 1 Aug 2010, the note's example
  ])('%s °C at %s %% is %s', (t, rh, expected) => {
    expect(Math.abs(heatLoad(t, rh) - expected)).toBeLessThan(0.4)
  })

  it('falls into the six IMS categories', () => {
    expect([21.9, 22, 24, 26, 28, 29.9, 30].map(heatLoadCategory))
      .toEqual(['none', 'light', 'mild', 'moderate', 'heavy', 'heavy', 'extreme'])
  })

  it('finds the hour of the peak, skipping hours with no humidity', () => {
    const peak = peakHeatLoad([
      { time: 'a', temperature: 34, humidity: 20 },
      { time: 'b', temperature: 31, humidity: 75 },
      { time: 'c', temperature: 40, humidity: null },
    ])
    expect(peak?.time).toBe('b')
    expect(peakHeatLoad([{ time: 'c', temperature: 40, humidity: null }])).toBeNull()
  })
})
