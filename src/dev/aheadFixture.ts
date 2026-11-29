import type { Place } from '../config/place'
import type { AheadLayer, SkyAhead } from '../domain/modelsMap'
import type { Forecast } from '../domain/types'

/** The ring's points as the Worker lays them: the centre, then 8 directions (north first, clockwise) at 10, 25 and 50 km. */
const RING_KM = [10, 25, 50]
const DIRECTIONS = 8
const COLUMN = { total: 'cloudCover', low: 'cloudLow', mid: 'cloudMid', high: 'cloudHigh' } as const

/**
 * Synthetic models' maps (`/v1/sky-ahead`) built on a forecast's own hours, for the scene harness and tests:
 * - `band-north`: the forecast's covers everywhere, and a band of low cloud (overcast, and its total with it) at the
 *   25 km points to the north-west, north and north-east, every hour.
 * - `flat`: the forecast's covers at every point (no departure anywhere).
 * Null for another name.
 */
export function aheadFixture(name: string | null, forecast: Pick<Forecast, 'hours'>, place: Pick<Place, 'lat' | 'lon'>): SkyAhead | null {
  if (name !== 'band-north' && name !== 'flat') return null
  const band = new Set(name === 'band-north' ? [1 + DIRECTIONS + 7, 1 + DIRECTIONS, 1 + DIRECTIONS + 1] : [])
  const points = 1 + RING_KM.length * DIRECTIONS
  const rows = Object.fromEntries((['total', 'low', 'mid', 'high'] as AheadLayer[]).map((layer) => [layer,
    Array.from({ length: points }, (_, p) => forecast.hours.map((h) => {
      const own = layer === 'total' ? h.cloudCover : h[COLUMN[layer]] ?? null
      return band.has(p) && (layer === 'low' || layer === 'total') ? 100 : own
    }))])) as unknown as SkyAhead['icon']
  return { centre: { lat: place.lat, lon: place.lon }, offsetKm: { east: 0, north: 0 }, ringKm: RING_KM, directions: DIRECTIONS,
    times: forecast.hours.map((h) => h.time), icon: rows, ecmwf: rows, id: `fixture-${name}` }
}
