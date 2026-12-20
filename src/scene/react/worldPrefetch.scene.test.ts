import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { addMinutes } from '../../domain/time'
import { SCENE_PLACES } from '../../test/scenePlaces'
import { loadPlaces, stubPublicFetch, worldInput, type LoadedPlace } from '../../test/sceneWorld'
import type { WorldInput, WorldState } from '../../world/types'
import { makeWorldBuilder } from '../../world/world'
import { sceneModel } from '../model'
import { cloudLayersForSky } from '../model/cloudLayers'
import { gradedWorld } from '../model/skyTone'
import type { LayerDesc, LayerOf, SceneBox } from '../model/types'
import { SCENE_STYLES } from '../paint/painters'
import { STYLES } from '../paint/styles'
import { WorldPrefetch, type IdleDeadline } from './worldPrefetch'

/*
 * The prefetch changes no pixel: a frame that takes a world built ahead, its clouds run while idle, gets the model a frame
 * building its world itself gets, and its cloud sheets are the ones run while idle (cache hits, not computed in the frame).
 */

const at = '2026-11-17T13:00'
const box: SceneBox = { width: 375, skyHeight: 428, landTop: 300, landHeight: 128, dpr: 1 }
let haifa: LoadedPlace

beforeAll(async () => {
  stubPublicFetch()
  haifa = (await loadPlaces(SCENE_PLACES.filter((place) => place.id === 'haifa'))).get('haifa')!
}, 120_000)
afterAll(() => vi.unstubAllGlobals())

/** Every field of every layer, typed arrays as lists (functions are left out, as JSON leaves them). */
const flat = (layers: readonly LayerDesc[]) => JSON.stringify(layers, (_, value) =>
  ArrayBuffer.isView(value) ? Array.from(value as unknown as ArrayLike<number>) : value)

it.each(SCENE_STYLES)('a minute built and run ahead is the minute built in its frame (%s hand)', (style) => {
  const light = STYLES[style].light
  const forced = { cloudCover: 99, thickCloud: 80, temperature: 24, humidity: 70, weatherCode: 3 }
  const base: WorldInput = { ...worldInput(haifa, at, at), forced, forcedLayers: { low: 0.74, mid: 0.63, high: 0.81 } }
  const input = (minutes: number) => ({ ...base, selected: addMinutes(at, minutes) })

  // Idle time on demand: each run gets a whole idle period.
  let idle: ((deadline: IdleDeadline) => void) | null = null
  const prefetch = new WorldPrefetch(makeWorldBuilder(), { idle: { request: (run) => { idle = run; return 1 }, cancel: () => { idle = null } } })
  const warmed = new Map<WorldState, LayerDesc[]>()
  prefetch.warm = (world) => { warmed.set(world, cloudLayersForSky(gradedWorld(world, light.sky?.grade), box)) }
  const flush = () => {
    for (let k = 0; k < 20 && idle; k++) {
      const run = idle
      idle = null
      run({ timeRemaining: () => 50, didTimeout: false })
    }
  }

  // Shown 13:00, then 13:06: the next three steps are built and run ahead.
  prefetch.world(input(0))
  prefetch.world(input(6))
  prefetch.predict([12, 18, 24].map(input))
  flush()
  expect(prefetch.stats.built).toBe(3)
  expect(prefetch.stats.warmed).toBe(3)

  for (const minutes of [12, 18]) {
    const world = prefetch.world(input(minutes))
    const model = sceneModel(world, box, null, undefined, light)
    const sheets = model.layers.filter((layer) => layer.kind === 'cloudSheet')
    expect(sheets.length).toBeGreaterThan(0)
    // The sheets drawn are the ones run while idle: the model lays copies over them (advection, the hand's keys) whose
    // computed grids are the very arrays computed then.
    const ran = new Map(warmed.get(world)!.filter((layer) => layer.kind === 'cloudSheet').map((layer) => [layer.id, layer]))
    expect(sheets.map((sheet) => sheet.id).sort()).toEqual([...ran.keys()].sort())
    for (const sheet of sheets) {
      const before = ran.get(sheet.id) as LayerOf<'cloudSheet'>, drawn = sheet as LayerOf<'cloudSheet'>
      expect(drawn.alpha).toBe(before.alpha)
      expect(drawn.tone).toBe(before.tone)
    }
    // And the whole model is the one a fresh builder makes for that minute alone.
    const fresh = sceneModel(makeWorldBuilder()(input(minutes)), box, null, undefined, light)
    expect(flat(model.layers)).toBe(flat(fresh.layers))
  }
  expect(prefetch.stats.hits).toBe(2)
}, 120_000)
