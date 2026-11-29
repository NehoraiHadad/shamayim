import type { Place } from '../config/place'
import { observeCloud } from '../data/overhead/observeCloud'
import { parseSkyNow, readingsOf, skyMapOf } from '../data/overhead/skyNow'
import { nowIn } from '../domain/now'
import type { CloudObservation } from '../domain/observedCloud'

const answers = import.meta.glob<unknown>('../test/fixtures/sky-now-*.json', { import: 'default' })

/**
 * `scene.html?sky=shadmot-mehola-2026-11-29` feeds a recorded `/v1/sky-now` answer (`src/test/fixtures/sky-now-<name>.json`)
 * to the scene as the app's observation: the map, and the 30 km cover, slots and single clouds read from it, as
 * `useObservedCloud` reads them. Received long ago, so it stands at once. Null for an unknown name.
 */
export async function skyFixture(name: string | null, place: Place): Promise<CloudObservation | null> {
  const load = name ? answers[`../test/fixtures/sky-now-${name}.json`] : undefined
  const reading = load ? parseSkyNow(await load()) : null
  const map = reading && skyMapOf(reading, place.lat, place.lon)
  if (!reading || !map) return null
  const readings = readingsOf(reading)
  const observed = await observeCloud(async (slot) => readings.get(slot) ?? null, [map.slot], place.lat, place.lon)
  if (!observed) return null
  return { ...observed.seen, map, at: nowIn(place.timezone, new Date(observed.slot)) }
}
