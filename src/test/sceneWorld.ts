import fs from 'node:fs'
import path from 'node:path'
import { vi } from 'vitest'
import type { Place } from '../config/place'
import { loadCity } from '../data/city/cityData'
import { loadFar, type FarData } from '../data/city/farData'
import type { CityResult } from '../data/city/types'
import { loadIsrael } from '../data/landmarks/israelData'
import type { CropArea } from '../data/landmarks/cropAreas'
import { withPlaceHomes } from '../data/landmarks/placeMarks'
import type { Landmark } from '../data/landmarks/types'
import { loadLandmarkSource } from '../data/landmarks/useLandmarks'
import { mapForecast } from '../data/openMeteo/mapForecast'
import { unpackPanorama, type StoredPanorama } from '../data/terrain/panorama'
import { terrainFromPanorama } from '../data/terrain/panoramaTerrain'
import type { SceneTerrain } from '../data/terrain/terrain'
import { waterAround } from '../data/water/waterInView'
import { waterMask, type WaterMask, type WaterMaskFile } from '../data/water/waterMask'
import type { BoundsFile } from '../data/city/bounds'
import { loadLandCover, type LandCover } from '../data/land/landData'
import { rollForward } from '../domain/now'
import type { Forecast, LocalTime } from '../domain/types'
import { withVisibleSun } from '../world/visibleSun'
import type { WorldInput, WorldState } from '../world/types'
import { makeWorldBuilder } from '../world/world'
import layersFixture from './fixtures/forecast-layers-2026-11-17.json'
import { SCENE_PLACES } from './scenePlaces'

/**
 * The baseline places loaded for the canvas scene's tests: recorded panoramas, the bundled landmark, city and water
 * data (fetched from `public/`, no network), and the synthetic forecast with the scene's hourly fields.
 */
const root = path.resolve(__dirname, '../..')

export interface LoadedPlace { place: Place; terrain: SceneTerrain; landmarks: Landmark[]; seatCandidates?: Landmark[]
  cropAreas?: readonly CropArea[]; city: CityResult | null; far: FarData | null; waterMask?: WaterMask | null; bounds?: BoundsFile | null
  cover?: LandCover | null }

export function stubPublicFetch() {
  vi.stubGlobal('document', { hidden: false })
  vi.stubGlobal('fetch', async (url: string) => {
    const file = path.join(root, 'public', url.replace(/^\//, ''))
    return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 })
  })
}

export async function loadPlaces(places: readonly Place[] = SCENE_PLACES): Promise<Map<string, LoadedPlace>> {
  const mask = waterMask(JSON.parse(fs.readFileSync(path.join(root, 'public/data/land/water.json'), 'utf8')) as WaterMaskFile)
  const signal = new AbortController().signal
  const out = new Map<string, LoadedPlace>()
  const far = await loadFar()
  const bounds = JSON.parse(fs.readFileSync(path.join(root, 'public/data/city/bounds.json'), 'utf8')) as BoundsFile
  for (const place of places) {
    const stored = JSON.parse(fs.readFileSync(path.join(root, `src/test/fixtures/scene/${place.id}.panorama.json`), 'utf8')) as StoredPanorama
    const terrain = terrainFromPanorama(unpackPanorama(stored)!, { water: waterAround(place, mask) })
    const source = await loadLandmarkSource(place, signal, { israel: loadIsrael })
    out.set(place.id, { place, terrain, landmarks: withPlaceHomes(place, source.sceneMarks), seatCandidates: source.seatCandidates,
      cropAreas: source.cropAreas, city: await loadCity(place, signal), far, waterMask: mask, bounds, cover: await loadLandCover(place, signal, 6) })
  }
  return out
}

/** The forecast for `now`'s day: a recorded real day (`fixtures/forecast-<place>-<day>.json`) when there is one. */
function fixtureFor(now: LocalTime): unknown {
  const dir = path.join(root, 'src/test/fixtures')
  const real = fs.readdirSync(dir).find((f) => /^forecast-.+\.json$/.test(f) && f.endsWith(`-${now.slice(0, 10)}.json`)
    && !f.startsWith('forecast-multi-'))
  return real ? JSON.parse(fs.readFileSync(path.join(dir, real), 'utf8')) : layersFixture
}

/** A value frozen through: a shared fixture no test or world may change. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const v of Object.values(value)) deepFreeze(v)
  }
  return value
}

/**
 * The place's forecast for a day with its visible sunrise and sunset (the sun over the place's own ridge), before it is
 * rolled to `now`: the same for every `now` of the day (`rollForward` changes the current hour only, `withVisibleSun` the
 * days only), so it is made once per place and day (the ridge search is ~40 ms) and frozen, as it is shared.
 */
const baseForecasts = new WeakMap<LoadedPlace, Map<string, Forecast>>()
function baseForecast(loaded: LoadedPlace, now: LocalTime): Forecast {
  let byDay = baseForecasts.get(loaded)
  if (!byDay) baseForecasts.set(loaded, byDay = new Map())
  const day = now.slice(0, 10)
  let base = byDay.get(day)
  if (!base) {
    const { place, terrain } = loaded
    const mapped: Forecast = { ...mapForecast(fixtureFor(now)), placeId: place.id, air: null, nowcast: null, normals: null,
      fetchedAt: 0, source: 'fixture', models: [] }
    byDay.set(day, base = deepFreeze(withVisibleSun(mapped, terrain, place)))
  }
  return base
}

export function worldInput(loaded: LoadedPlace, now: LocalTime, selected: LocalTime | null = null): WorldInput {
  const { place, terrain, landmarks, seatCandidates, cropAreas, city, far, waterMask, bounds, cover } = loaded
  return { place, forecast: rollForward(baseForecast(loaded, now), now), now, selected, terrain, landmarks,
    seatCandidates, cropAreas, city, far, waterMask, bounds, cover }
}

/**
 * A world builder per place, as the app holds one per scene: tests that only read worlds share the place's static parts
 * (terrain, place, land) instead of rebuilding them for every hour and weather. `sharedBuild.test.ts` proves the worlds
 * it builds are the fresh `buildWorld`'s.
 */
export function placeBuilders(): (input: WorldInput) => WorldState {
  const builders = new Map<string, (input: WorldInput) => WorldState>()
  return (input) => {
    // The land known or not (loading, offline) apart, so a suite that alternates them keeps each one's parts.
    const key = `${input.place.id}:${input.terrain.status ?? 'ready'}`
    let build = builders.get(key)
    if (!build) builders.set(key, build = makeWorldBuilder())
    return build(input)
  }
}
