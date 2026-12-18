import type { Place } from '../config/place'

/**
 * Where the app asks for a place's data. A place found by name has fixed coordinates, shared by everyone who picks it;
 * a GPS place (`gps:` id, `geocoding.ts`) has the device's own, different on every fix and for every user. Sent as
 * they are, each GPS user is a cache key of their own in the Worker: an Open-Meteo call (the free tier is 10,000 a
 * day for the Worker's shared address; a forecast costs ~5–10), an R2 backup copy and a near land grid apiece.
 *
 * So a GPS place asks at a point snapped to 0.01° (≤ 0.56 km north–south, ≤ 0.47 km east–west from the device here;
 * the same precision as its id and its label "31.39, 35.11"):
 * - The models are far coarser: ICON-EU 0.0625° (~7 km), ICON global ~13 km, ECMWF IFS 0.25° (D2 does not reach
 *   Israel), CAMS 0.1°–0.4°. The snap moves a point by under a tenth of the finest grid's spacing; the grid cell
 *   Open-Meteo picks changes only for points near a cell's edge, to the neighbour, no nearer or farther on average.
 * - What 0.5 km does change is the ground height Open-Meteo downscales temperature to (its 90 m terrain: a
 *   Jerusalem hillside climbs 100 m in 0.5 km, ~0.65 °C). So the forecast is asked with the place's own height
 *   (`elevation=`, from Open-Meteo's elevation API at the device's point, the same terrain it would have used), and
 *   a GPS place without a known height keeps its exact coordinates.
 * The height is sent to 10 m (≤ 5 m off: 0.03 °C at the standard lapse rate), so neighbours share an entry too; the
 * app shows the place's own height (`openMeteo/provider.ts`).
 */
export const GPS_SNAP_DEG = 0.01
export const ELEVATION_STEP_M = 10

export const isGpsPlace = (place: Pick<Place, 'id'>) => place.id.startsWith('gps:')

const snap = (v: number) => Math.round(v / GPS_SNAP_DEG) / Math.round(1 / GPS_SNAP_DEG)
const round4 = (v: number) => Math.round(v * 1e4) / 1e4

/** The point for data that is not downscaled by height (air quality, recent rain and soil, the near land grid). */
export function sharedPoint(place: Pick<Place, 'id' | 'lat' | 'lon'>): { lat: number; lon: number } {
  return isGpsPlace(place) ? { lat: snap(place.lat), lon: snap(place.lon) } : { lat: round4(place.lat), lon: round4(place.lon) }
}

/**
 * The point for the forecast: a GPS place with a known height, snapped, with that height; any other place as it is
 * (the Worker rounds to 4 decimals itself).
 */
export function forecastPoint(place: Pick<Place, 'id' | 'lat' | 'lon' | 'elevation'>): { lat: number; lon: number; elevation?: number } {
  const z = place.elevation
  if (!isGpsPlace(place) || typeof z !== 'number' || !Number.isFinite(z)) return { lat: place.lat, lon: place.lon }
  return { ...sharedPoint(place), elevation: Math.round(z / ELEVATION_STEP_M) * ELEVATION_STEP_M }
}
