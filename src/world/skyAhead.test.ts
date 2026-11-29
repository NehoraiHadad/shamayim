import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { airInput } from '../atmo/airInput'
import { aheadFixture } from '../dev/aheadFixture'
import { withObservedCloud } from '../domain/observedCloud'
import type { Forecast, LocalTime } from '../domain/types'
import { loadPlaces, stubPublicFetch, worldInput, type LoadedPlace } from '../test/sceneWorld'
import { SCENE_PLACES } from '../test/scenePlaces'
import { buildWorld } from './world'

/*
 * The world with the models' own map for the day ahead (plan `docs/plans/sky-now.md`, B2), without any observation:
 * a band the models put 25 km north of the place is drawn to the north, the place keeps its own cover, and the card
 * reads the same cover as the scene.
 */
const AT = '2026-11-17T13:00' as LocalTime
let loaded: LoadedPlace

beforeAll(async () => {
  stubPublicFetch()
  loaded = (await loadPlaces(SCENE_PLACES.filter((p) => p.id === 'shadmot-mehola'))).get('shadmot-mehola')!
}, 120_000)
afterAll(() => vi.unstubAllGlobals())

const withAhead = (forecast: Forecast, name: string): Forecast =>
  ({ ...forecast, skyAhead: aheadFixture(name, forecast, loaded.place)! })

describe("the world with the models' map", () => {
  it('puts a band the models forecast to the north there, and none straight south', () => {
    const input = worldInput(loaded, AT)
    const world = buildWorld({ ...input, forecast: withAhead(input.forecast, 'band-north') })
    expect(world.cloudField!.field.layers.every((l) => l.coverAt)).toBe(true)
    const low = world.cloudField!.snapshot.find((s) => s.layer?.lattice === 'low')!
    const at = (x: number, y: number) => low.layer!.coverAt!.cover.at(x, y)
    expect(at(0, 25) - at(0, 0)).toBeGreaterThan(0.3)
    expect(Math.abs(at(0, -25) - at(0, 0))).toBeLessThan(0.01)
    // What the field places its cells and far strips by (`occupancyOf`, `lambdaOf`) follows.
    const lambda = (x: number, y: number) => low.layer!.coverAt!.lambda.at(x, y)
    expect(lambda(0, 25)).toBeGreaterThan(2 * lambda(0, -25))
  })

  it('keeps the place at its own cover when the models agree everywhere', () => {
    const input = worldInput(loaded, AT)
    const site = { lat: loaded.place.lat, lon: loaded.place.lon, timezone: loaded.place.timezone }
    const plain = airInput(input.forecast, AT, site, null)
    const flat = airInput(withAhead(input.forecast, 'flat'), AT, site, null)
    expect(flat.observedSky).not.toBeNull()
    expect(flat.cloudCover).toBeCloseTo(plain.cloudCover, 3)
    expect(flat.covers.low).toBeCloseTo(plain.covers.low, 4)
  })

  it('gives the card the cover the scene reads, as seen from the place', () => {
    const input = worldInput(loaded, AT)
    const forecast = withAhead(input.forecast, 'band-north')
    const site = { lat: loaded.place.lat, lon: loaded.place.lon, timezone: loaded.place.timezone }
    const card = withObservedCloud(forecast, null, AT)
    const hour = card.hours.find((h) => h.time === AT)!
    const plainHour = input.forecast.hours.find((h) => h.time === AT)!
    const scene = airInput(forecast, AT, site, null)
    // The band adds a little cloud low on the northern horizon, to both.
    expect(hour.cloudCover).toBeGreaterThan(plainHour.cloudCover)
    expect(scene.cloudCover).toBeGreaterThan(airInput(input.forecast, AT, site, null).cloudCover)
    expect(Math.abs(hour.cloudCover - scene.cloudCover)).toBeLessThan(2)
  })
})
