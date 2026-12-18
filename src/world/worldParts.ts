import { precedingHourAt } from '../domain/bracket'
import { airInput } from '../atmo/airInput'
import { hashId } from '../data/landmarks/hash'
import type { LandData } from '../data/land/types'
import type { SceneTerrain } from '../data/terrain/terrain'
import { xOf } from '../domain/camera'
import type { HourPoint, LocalTime } from '../domain/types'
import { drawnSkyline } from './drawnSkyline'
import { farCitiesOf } from './farCities'
import { cloudFieldAt } from './cloudField'
import { flightTerrain, type FlightTerrain } from './flightTerrain'
import { partKey } from './keys'
import { livingLandOf } from './landLiving'
import { livingLandKey } from './landRays'
import { makeLifeDays } from './lifeDay'
import { altitudeOver, type FlightContext } from './lifeSchedule'
import { drawnTerrain } from './outside'
import { placeOf } from './place'
import { placeEnvOf } from './placeEnv'
import { townLightsOf } from './townLights'
import { SCENE_W } from './sceneBox'
import type { Skyline } from './skyline'
import { terrainPlanes, terrainY, unknownLand } from './terrain'
import type { WorldInput, WorldState } from './types'
import { isSnowHour } from './snowLine'
import { sceneSkyline } from './visibleSun'
import { ripplesOf } from './water'

export const hourKey = (at: LocalTime) => `${at.slice(0, 13)}:00`

/** The same timeline as App, with the satellite's single clouds and the dev overrides. */
export function shownAir(input: Pick<WorldInput, 'forecast' | 'now' | 'place' | 'selected' | 'seenClouds' | 'forced' | 'arrivalMs' | 'observedCloud'>) {
  const { forecast, now, place, selected } = input
  const weather = airInput(forecast, now, place, selected, input.forced, input)
  const seenClouds = weather.live ? input.seenClouds ?? [] : []
  return { ...weather, seenClouds, cloudsSeen: seenClouds.length }
}

const liquidPrecipitation = (hour: HourPoint) => isSnowHour(hour) ? 0 : hour.precipitation

/** How wet the ground is (0–1): the shown hour's rain, and the three hours before it, fading as it dries. */
export function groundWet(hours: readonly HourPoint[], at: LocalTime, shownRate: number): number {
  const index = hours.findIndex((h) => h.time === hourKey(at))
  let wet = Math.min(1, shownRate / 0.8)
  for (let k = 1; k <= 3 && index - k >= 0; k++) wet = Math.max(wet, Math.min(1, liquidPrecipitation(hours[index - k]) / 0.8) * (1 - k / 4))
  return wet
}

/** Read ground wetness between the two hours while the rain rate comes from the shown weather. */
export function wetBetween(hours: readonly HourPoint[], at: LocalTime, shownRate: number): number {
  const { before, after, fraction: f } = precedingHourAt(hours, at)
  if (!before) return Math.min(1, shownRate / 0.8)
  const a = groundWet(hours, before.time, 0)
  const b = after ? groundWet(hours, after.time, 0) : a
  // The shown rate already includes the current hour and its observation. Interpolate only the historical wetness.
  return Math.max(Math.min(1, shownRate / 0.8), a + (b - a) * f)
}

/** The land the world stands on while the place's own is not known (C8): one object per status. */
export const UNKNOWN = { loading: unknownLand('loading'), offline: unknownLand('offline') } as const

/** The place while its land is not known (C8): nothing placed on a guessed ridge. */
export function unknownPlace(place: WorldInput['place']) {
  const dot = { x: SCENE_W / 2, y: UNKNOWN.loading.horizonY }
  return {
    place3: { kind: 'unknown' as const, dot, reachKm: 0, seed: hashId(place.id) },
    marks: [], seatPool: [], watersShown: [], ownSkyline: false, coastalSea: null, nearLine: null, placeKey: 'unknown', marksKey: 'unknown',
  }
}

/** Remembers its result for each object it is asked about (weakly). */
export function memoBy<K extends object, R>(fn: (key: K) => R): (key: K) => R {
  const known = new WeakMap<K, R>()
  return (key) => {
    if (known.has(key)) return known.get(key)!
    const result = fn(key)
    known.set(key, result)
    return result
  }
}

/** Remembers its last result while every argument is the same object or value. */
export function memoOne<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | null = null
  return (...args: A) => {
    if (last && last.args.length === args.length && last.args.every((a, i) => Object.is(a, args[i]))) return last.result
    const result = fn(...args)
    last = { args, result }
    return result
  }
}

/** Creates the per-builder memoized part factories so hour scrubs never rebuild static terrain, place or land parts. */
export function makeWorldMemos() {
  return {
    skylineOf: memoOne((terrain: SceneTerrain): Skyline => sceneSkyline(terrain)),
    judgeOf: memoOne(drawnSkyline),
    fieldOf: memoOne(cloudFieldAt),
    lifeDays: makeLifeDays(),
    terrainGrid: memoOne(flightTerrain),
    flightOf: memoOne((terrain: FlightTerrain, judge: Skyline, near: WorldState['terrain']['near'],
      camera: WorldState['camera'], horizonY: number): FlightContext => ({
      terrain,
      drawnTop: (azimuth: number) => altitudeOver(judge(xOf(azimuth, camera) / SCENE_W), (altitude) => terrainY(horizonY, altitude)),
      nearKm: (azimuth: number) => {
        const x = xOf(azimuth, camera), pts = near.points
        if (!pts.length) return Infinity
        const i = Math.max(0, Math.min(pts.length - 1, Math.round((x / SCENE_W) * (pts.length - 1))))
        return near.distanceKm[i] ?? Infinity
      },
    })),
    planesOf: memoOne(terrainPlanes),
    placePart: memoOne((place: WorldInput['place'], terrain: SceneTerrain, landmarks: WorldInput['landmarks'],
      seatCandidates: WorldInput['seatCandidates'], city: WorldInput['city'], width: number,
      bounds: WorldInput['bounds'], waterMask: WorldInput['waterMask'], cover: WorldInput['cover'],
      village: WorldInput['village']) => {
      const part = placeOf({ place, terrain, landmarks, seatCandidates, city, width, bounds, waterMask, cover, village })
      return { ...part, placeKey: partKey(part.place3, 1), marksKey: partKey([part.marks, part.seatPool], 1) }
    }),
    farCitiesPart: memoOne((place: WorldInput['place'], terrain: SceneTerrain, far: WorldInput['far'], ownSkyline: boolean) => {
      const part = farCitiesOf(place, terrain, far, ownSkyline)
      return { part, key: partKey([part.patches.length, part.towers.length, part.fromKm, far ? 1 : 0], 1) }
    }),
    ripplesPart: memoOne((terrain: SceneTerrain, placeId: string) => ripplesOf(terrain.water ?? [], placeId)),
    envPart: memoOne((place: WorldInput['place'], cover: WorldInput['cover'], far: WorldInput['far'], waterMask: WorldInput['waterMask']) =>
      placeEnvOf(place, { cover, far, waterMask })),
    townLightsPart: memoOne(townLightsOf),
    // Keyed strictly by coordinates, elevation, shown local/UTC dates, camera, terrain and data sources (never place name/id).
    landPart: memoOne((
      lat: number, lon: number, elevationM: number, shownDate: string, shownUtcDate: string,
      camera: WorldState['camera'], terrain: SceneTerrain,
      cover: LandData['cover'], near: LandData['near'], far: LandData['far'], weather: LandData['weather'],
    ) => {
      const part = livingLandOf({ lat, lon, elevationM, shownDate, shownUtcDate, camera, terrain, data: { cover, near, far, weather } })
      return { part, key: livingLandKey(part) }
    }),
    // Per terrain, not the last one only: a world asks for the drawn terrain's key and the raw one's in turn.
    terrainKey: memoBy((terrain: SceneTerrain) =>
      partKey([terrain.nearPoints, terrain.farPoints, terrain.horizonY, terrain.water], 2)),
    drawnOf: memoOne(drawnTerrain),
  }
}
