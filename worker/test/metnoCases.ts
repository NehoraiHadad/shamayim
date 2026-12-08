import { nearestImsCity, parseCityPortal } from '../src/imsCityPortal'
import { adaptMet, metPoint, type ImsHours } from '../src/metnoAdapter'
import { jsonFixture } from './fixtures'

/** When the MET and IMS fixtures were recorded (README in fixtures/). */
export const RECORDED_AT = Date.parse('2026-12-01T13:48:30Z')

export const PLACES = {
  'shadmot-mehola': { lat: 32.3465, lon: 35.5325, met: 'metno-shadmot-mehola.json', ims: 'ims-city-portal-75.json' },
  eilat: { lat: 29.5577, lon: 34.9519, met: 'metno-eilat.json', ims: 'ims-city-portal-31.json' },
} as const

export type PlaceName = keyof typeof PLACES

/** The IMS hours the fallback would use for a recorded place (null when no city qualifies). */
export function imsFor(name: PlaceName): ImsHours | null {
  const place = PLACES[name]
  const city = nearestImsCity(place.lat, place.lon, metPoint(jsonFixture(place.met)).altitude)
  if (!city) return null
  if (`ims-city-portal-${city.id}.json` !== place.ims) throw new Error(`unexpected IMS city ${city.id}`)
  const rows = parseCityPortal(jsonFixture(place.ims))
  return { city, hours: new Map(rows.map(([t, chance, gust, wind]) => [t, { chance, gust, wind }])) }
}

/** The adapter's answer for a recorded place, as the Worker would send it at RECORDED_AT. */
export function adapted(name: PlaceName, { withIms = true, now = RECORDED_AT } = {}) {
  return adaptMet(jsonFixture(PLACES[name].met), {
    now, timeZone: 'Asia/Jerusalem', forecastDays: 7, ims: withIms ? imsFor(name) : null,
  })
}
