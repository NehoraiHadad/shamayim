import { describe, expect, it } from 'vitest'
import { makeForecast } from '../test/makeForecast'
import { withObservedCloud, type CloudObservation } from './observedCloud'
import { skyAt, type SkyMap } from './observedSky'
import type { Forecast, HourPoint } from './types'

/*
 * The card and the strip from the map (plan `docs/plans/sky-now.md`, C): "now" and the hours the map is trusted read
 * the cover as seen from the place, the hours after it the model's.
 */

const N = 64
const SLOT = Date.parse('2026-11-18T07:00:00Z') // 09:00 in Israel
const hour = (time: string, cloudCover: number, weatherCode = 3): HourPoint =>
  ({ time, temperature: 15, precipProb: 0, precipitation: 0, weatherCode, cloudCover, windSpeed: 5, windGusts: 9,
    humidity: 60, snowDepth: 0, cloudLow: cloudCover, cloudMid: 0, cloudHigh: 0 })
const forecast: Forecast = {
  ...makeForecast([]),
  current: { time: '2026-11-18T09:00', temperature: 15, feelsLike: 15, isDay: true, weatherCode: 3, cloudCover: 80,
    windSpeed: 5, windGusts: 9, windDirection: 270, precipitation: 0, snowfall: 0, visibility: null, humidity: 60 },
  hours: ['09', '10', '11', '12', '13', '14', '15', '16'].map((h) => hour(`2026-11-18T${h}:00`, 80)),
}

/** Clear over the place and to the south, cloud in the north third of the box (beyond 25 km). */
function northOnly(sun = 40): SkyMap {
  let cells = ''
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cells += j < 20 ? 'l' : '.'
  return { slot: SLOT, size: N, kmPerCell: 2.5, offsetKm: { east: 0, north: 0 }, cells, motion: null, sunAt: () => sun }
}
const obs = (map: SkyMap): CloudObservation => ({ cover: 0, at: '2026-11-18T09:00', map })

describe('withObservedCloud with a map', () => {
  it('reads now as the sky seen from the place, the same number the scene takes', () => {
    const map = northOnly()
    const out = withObservedCloud(forecast, obs(map), '2026-11-18T09:00')
    const sky = skyAt(map, SLOT, { low: 0.8, mid: 0, high: 0, total: 0.8 })!
    expect(out.current.cloudCover).toBeCloseTo(100 * sky.dome.total, 6)
    expect(out.current.cloudCover).toBeLessThan(10)
    // Overcast re-coded for a sky nearly clear.
    expect(out.current.weatherCode).toBeLessThan(3)
  })

  it('fades the hours to the model with the map: still by day, full trust until 30 min, none at 360', () => {
    const out = withObservedCloud(forecast, obs(northOnly()), '2026-11-18T09:00')
    const covers = out.hours.map((h) => h.cloudCover)
    expect(covers[0]).toBeLessThan(10)
    for (let k = 1; k < covers.length; k++) expect(covers[k]).toBeGreaterThanOrEqual(covers[k - 1] - 1e-9)
    // 15:00 is 360 minutes on: the model's again.
    expect(out.hours[6]).toBe(forecast.hours[6])
    expect(out.hours[7]).toBe(forecast.hours[7])
  })

  it('leaves the hours before the slot to the model', () => {
    const later = { ...obs(northOnly()), at: '2026-11-18T10:30' as const, map: { ...northOnly(), slot: SLOT + 90 * 60_000 } }
    const out = withObservedCloud(forecast, later, '2026-11-18T10:40')
    expect(out.hours[0]).toBe(forecast.hours[0])
    expect(out.hours[1]).toBe(forecast.hours[1])
    expect(out.hours[2].cloudCover).toBeLessThan(80)
  })
})
