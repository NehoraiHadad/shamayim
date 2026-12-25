import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { sunAt } from '../data/overhead/maskSlots'
import { parseSkyNow, skyMapOf } from '../data/overhead/skyNow'
import type { CloudObservation } from '../domain/observedCloud'
import type { LocalTime } from '../domain/types'
import answer from '../test/fixtures/sky-now-shadmot-mehola-2026-11-29.json'
import { loadPlaces, stubPublicFetch, worldInput, type LoadedPlace } from '../test/sceneWorld'
import { SCENE_PLACES } from '../test/scenePlaces'
import { buildWorld, makeWorldBuilder } from './world'

/*
 * The world with the observed map (plan `docs/plans/sky-now.md`, B): the scalar consumers read the cover as seen from
 * the place, the field places its cells where the map has cloud. The real answer of 29 Nov 2026 at Shadmot Mehola,
 * moved onto the fixture day's clock (16:30 there is the slot's own minute).
 */
const AT = '2026-11-17T16:30' as LocalTime
let loaded: LoadedPlace

beforeAll(async () => {
  stubPublicFetch()
  loaded = (await loadPlaces(SCENE_PLACES.filter((p) => p.id === 'shadmot-mehola'))).get('shadmot-mehola')!
}, 120_000)
afterAll(() => vi.unstubAllGlobals())

function observation(): CloudObservation {
  const { lat, lon } = loaded.place
  const reading = parseSkyNow(answer)!
  const slot = Date.parse('2026-11-17T14:30:00Z')
  const map = { ...skyMapOf(reading, lat, lon)!, slot, sunAt: (ms: number) => sunAt(ms, lat, lon) }
  return { at: AT, cover: reading.slots[0].reading!.cover, map }
}

describe('the world with the observed map', () => {
  it('passes the cover as seen from the place to the layers, and the map to the field', () => {
    const input = worldInput(loaded, AT)
    const plain = buildWorld(input)
    const mapped = buildWorld({ ...input, observedCloud: observation() })
    expect(plain.cloudField!.field.layers.every((l) => !l.coverAt)).toBe(true)
    expect(mapped.cloudField!.field.layers.every((l) => l.coverAt)).toBe(true)
    const covers = Object.fromEntries(mapped.clouds.map((c) => [c.level, c.cover]))
    expect(covers.low).toBeLessThan(0.3)
    expect(mapped.clouds).not.toEqual(plain.clouds)
  })

  // South of the place the map is clear but for a patch 15–30 km east and some cloud west of 17 km: none straight south.
  it('draws the low and middle cells to the north of the place, and none straight to the south', () => {
    const world = buildWorld({ ...worldInput(loaded, AT), observedCloud: observation() })
    const low = world.cloudField!.snapshot.find((s) => s.layer?.lattice === 'low')!.cells
    const mid = world.cloudField!.snapshot.find((s) => s.layer?.lattice === 'mid')!.cells
    const south = [...low, ...mid].filter((c) => c.y < -12 && Math.abs(c.x) < 8)
    const north = [...low, ...mid].filter((c) => c.y > 5)
    expect(north.length).toBeGreaterThan(10)
    expect(south.length).toBe(0)
  })

  it('keeps the day of life through the minutes once the observation has settled, and it is the same as one built anew', () => {
    const build = makeWorldBuilder(), ms = Date.parse('2026-11-17T14:40:00Z')
    const input = { ...worldInput(loaded, AT), observedCloud: { ...observation(), receivedAt: ms }, arrivalMs: ms + 11 * 60_000 }
    const first = build(input), next = { ...input, arrivalMs: ms + 12 * 60_000 }
    const flocks = (world: ReturnType<typeof build>) => JSON.stringify(world.life)
    expect(flocks(build(next))).toBe(flocks(buildWorld(next)))
    // Still easing in: the day follows the clock.
    const easing = { ...input, arrivalMs: ms + 3 * 60_000 }
    expect(flocks(build(easing))).toBe(flocks(buildWorld(easing)))
    expect(first.life).toBeDefined()
  })
})
