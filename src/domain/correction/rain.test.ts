import { describe, expect, it } from 'vitest'
import { hourlyRainChance } from './rain'
import { RAIN_CHANCE } from './rainTables'

describe('hourlyRainChance', () => {
  it('lowers the overconfident blended chance (calibrated against IMS gauges)', () => {
    // Mid-January reads the winter table alone.
    expect(hourlyRainChance(55, '2026-01-15T12:00')).toBeLessThan(55)
    expect(hourlyRainChance(55, '2026-01-15T12:00')).toBe(Math.round(RAIN_CHANCE[0][55]))
  })

  it('never decreases as the blended chance rises, in any season', () => {
    for (const time of ['2026-01-15T12:00', '2026-03-01T12:00', '2026-07-15T12:00', '2026-10-15T12:00', '2026-12-01T12:00']) {
      let last = -1
      for (let p = 0; p <= 100; p += 5) {
        const c = hourlyRainChance(p, time)
        expect(c).toBeGreaterThanOrEqual(last)
        expect(c).toBeGreaterThanOrEqual(0)
        expect(c).toBeLessThanOrEqual(100)
        last = c
      }
    }
  })

  it('moves smoothly between seasons, with no jump on the first of a month', () => {
    const a = hourlyRainChance(60, '2026-02-28T12:00')
    const b = hourlyRainChance(60, '2026-03-01T12:00')
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1)
  })
})
