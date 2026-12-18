import { describe, expect, it } from 'vitest'
import { forecastPoint, sharedPoint } from './requestPoint'

const gps = { id: 'gps:31.39,35.11', lat: 31.3919471, lon: 35.1135364 }
const named = { id: '293397', lat: 32.08088, lon: 34.78057 }

describe('request points', () => {
  it('snaps a GPS place to 0.01°, keeps a named place (to the Worker\'s 4 decimals)', () => {
    expect(sharedPoint(gps)).toEqual({ lat: 31.39, lon: 35.11 })
    expect(sharedPoint({ ...gps, lat: 31.395, lon: -0.004 })).toEqual({ lat: 31.4, lon: -0 })
    expect(sharedPoint(named)).toEqual({ lat: 32.0809, lon: 34.7806 })
  })

  it('snaps a GPS forecast only with the place\'s own height, sent to 10 m', () => {
    expect(forecastPoint(gps)).toEqual({ lat: gps.lat, lon: gps.lon })
    expect(forecastPoint({ ...gps, elevation: 584.4 })).toEqual({ lat: 31.39, lon: 35.11, elevation: 580 })
    expect(forecastPoint({ ...gps, elevation: -396 })).toEqual({ lat: 31.39, lon: 35.11, elevation: -400 })
    expect(forecastPoint({ ...named, elevation: 30 })).toEqual({ lat: named.lat, lon: named.lon })
  })
})
