import { describe, expect, it } from 'vitest'
import { feelsLike, heatIndex, windChill } from './feelsLike'

describe('feels-like', () => {
  it('matches the published wind-chill and heat-index tables', () => {
    expect(windChill(-10, 20)).toBeCloseTo(-17.9, 0) // Environment Canada table: −18
    expect(windChill(5, 30)).toBeCloseTo(0.4, 0)
    expect(heatIndex(32.2, 60)).toBeCloseTo(37.8, 0) // NWS table: 90 °F at 60 % → 100 °F
    expect(heatIndex(40, 20)).toBeGreaterThan(37)
  })

  it('is the air temperature on a mild breezy day (Jerusalem 12 °C, 19 km/h: Open-Meteo said 8)', () => {
    expect(feelsLike(12, 19, 62)).toBe(12)
    expect(feelsLike(20, 30, 50)).toBe(20)
  })

  it('uses wind chill when cold and windy, never warmer than the air', () => {
    expect(feelsLike(8, 35, 70)).toBeCloseTo(3.8, 0)
    expect(feelsLike(8, 3, 70)).toBe(8)
  })

  it('uses the heat index when hot and humid, never cooler than the air', () => {
    expect(feelsLike(31, 10, 75)).toBeGreaterThan(36)
    expect(feelsLike(34, 10, 15)).toBe(34) // dry heat: the index would read cooler
    expect(feelsLike(31, 10, null)).toBe(31)
  })
})
