import type { Place } from '../config/place'
import { isGpsPlace } from '../data/requestPoint'

/**
 * A display's address carries its place, so it opens on another device or inside another site as it was set here. What it
 * carries is read as a stranger's text: only known fields, checked, and under an id of its own, so a made-up link can
 * never write over what this device keeps for a place it already has.
 */
const TEXT_MAX = 60
const KIND = /^[a-z_]{2,24}$/
const FEATURE = /^[A-Z0-9]{2,8}$/

/** A place found by GPS is shared to 0.01° (about a kilometre), never the exact spot; any other to 0.0001°. */
const digitsFor = (place: Place) => (isGpsPlace(place) ? 2 : 4)

export function displayPath(place: Place): string {
  const digits = digitsFor(place)
  const q = new URLSearchParams({ name: place.nameHe, region: place.regionHe, lat: place.lat.toFixed(digits),
    lon: place.lon.toFixed(digits), tz: place.timezone })
  if (place.elevation !== undefined) q.set('elev', String(Math.round(place.elevation)))
  if (place.population) q.set('pop', String(place.population))
  if (place.settlementType) q.set('kind', place.settlementType)
  if (place.featureCode) q.set('code', place.featureCode)
  if (place.usesOsm) q.set('from', 'osm')
  else if (place.usesGeoNames) q.set('from', 'geonames')
  return `display?${q}`
}

function number(text: string | null, min: number, max: number): number | undefined {
  if (text === null || text.trim() === '') return undefined
  const n = Number(text)
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined
}

function timezone(text: string | null): string | null {
  if (!text) return 'Asia/Jerusalem'
  try {
    new Intl.DateTimeFormat('en', { timeZone: text })
    return text
  } catch {
    return null
  }
}

/** The place an address asks for: one this device knows at that point, or a new one from the link; null when it names none. */
export function placeFromLink(search: string, known: readonly Place[]): Place | null {
  const q = new URLSearchParams(search)
  const lat = number(q.get('lat'), -85, 85), lon = number(q.get('lon'), -180, 180), tz = timezone(q.get('tz'))
  const name = q.get('name')?.trim().slice(0, TEXT_MAX)
  if (lat === undefined || lon === undefined || !tz || !name) return null
  const mine = known.find((p) => !isGpsPlace(p) && p.lat.toFixed(4) === lat.toFixed(4) && p.lon.toFixed(4) === lon.toFixed(4))
  if (mine) return mine
  const kind = q.get('kind') ?? '', code = q.get('code') ?? '', from = q.get('from')
  return {
    id: `link:${lat.toFixed(4)},${lon.toFixed(4)}`, nameHe: name, regionHe: q.get('region')?.trim().slice(0, TEXT_MAX) ?? '', lat, lon,
    timezone: tz, elevation: number(q.get('elev'), -450, 9000), population: number(q.get('pop'), 0, 5e7),
    ...(KIND.test(kind) ? { settlementType: kind } : {}), ...(FEATURE.test(code) ? { featureCode: code } : {}),
    ...(from === 'osm' ? { usesOsm: true } : from === 'geonames' ? { usesGeoNames: true } : {}),
  }
}
