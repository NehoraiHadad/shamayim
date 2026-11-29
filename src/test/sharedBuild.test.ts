import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { sceneModel } from '../scene/model'
import type { SceneBox } from '../scene/model/types'
import type { LocalTime } from '../domain/types'
import { unknownLand } from '../data/terrain/terrain'
import { buildWorld } from '../world/world'
import type { WorldInput, WorldState } from '../world/types'
import { loadPlaces, placeBuilders, stubPublicFetch, worldInput, type LoadedPlace } from './sceneWorld'
import { SCENE_PLACES } from './scenePlaces'

/*
 * The heavy scene suites build their worlds through `placeBuilders` (one memoized builder per place, as the app's scrub)
 * rather than a fresh `buildWorld` per hour and weather. This proves the swap changes nothing they read: after a builder
 * has served other hours, weathers, nows and places, the world it returns paints the very model a fresh build paints.
 */
const BOX: SceneBox = { width: 375, skyHeight: 428, landTop: 300, landHeight: 128, dpr: 2 }
const RAIN = { precipitation: 4, weatherCode: 63, cloudCover: 95, thickCloud: 90, windSpeed: 35, windGusts: 55, windDirection: 270, humidity: 95 }
const CLEAR = { cloudCover: 0, thickCloud: 0, precipitation: 0, weatherCode: 0, humidity: 40, visibilityKm: 30 }
let loaded: Map<string, LoadedPlace>

beforeAll(async () => {
  stubPublicFetch()
  loaded = await loadPlaces()
}, 120_000)
afterAll(() => { vi.unstubAllGlobals() })

describe('placeBuilders', () => {
  it('builds the fresh world after serving other hours, weathers, nows and places', { timeout: 120_000 }, () => {
    const build = placeBuilders()
    const rounds: [LocalTime, LocalTime | null, WorldInput['forced']][] = [['2026-11-17T12:00', '2026-11-17T06:20', RAIN],
      ['2026-11-17T21:00', null, CLEAR], ['2026-11-25T19:00', null, CLEAR], ['2026-11-17T12:00', '2026-11-17T16:30', null]]
    let checked = 0
    const check = (id: string, input: WorldInput, shared: WorldState) => {
      const fresh = buildWorld(input)
      checked++
      expect(shared.keys, id).toEqual(fresh.keys)
      expect(sceneModel(shared, BOX), `${id} ${input.selected ?? input.now}`).toEqual(sceneModel(fresh, BOX))
    }
    // Each place's builder serves the rounds in turn, the places interleaved; from the second round on (its memos warm on
    // another hour, weather or day) a fresh build checks every other place, alternating, so each place is checked.
    for (const [round, [now, selected, forced]] of rounds.entries()) {
      for (const [p, { id }] of SCENE_PLACES.entries()) {
        const input = { ...worldInput(loaded.get(id)!, now, selected), forced }
        const shared = build(input)
        if (round > 0 && (round + p) % 2 === 0) check(id, input, shared)
      }
    }
    // The land not known yet (loading.test.ts), then known again.
    for (const [p, { id }] of SCENE_PLACES.entries()) {
      const input = worldInput(loaded.get(id)!, '2026-11-17T09:00')
      const unknown = { ...input, terrain: unknownLand('loading') }
      const shared = [build(unknown), build(input)]
      if (p % 2) check(id, unknown, shared[0])
      else check(id, input, shared[1])
    }
    expect(checked).toBe(1.5 * SCENE_PLACES.length + SCENE_PLACES.length)
  })
})
