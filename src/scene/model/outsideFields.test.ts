import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { BELOW_SEA_PLACES, SCENE_PLACES, STILL_PLACES, VILLAGE_PLACES } from '../../test/scenePlaces'
import { loadPlaces, stubPublicFetch, worldInput, type LoadedPlace } from '../../test/sceneWorld'
import { outsideBodies } from '../../world/outsideBodies'
import type { OutsideView, WorldState } from '../../world/types'
import { buildWorld } from '../../world/world'
import { GLYPH_SPECS } from '../../world/glyphSpecs'
import { DOT_R } from '../../world/layout'
import { markBox } from '../../world/markGeometry'
import { sceneModel } from '.'
import type { LayerOf, SceneBox } from './types'

const BOX: SceneBox = { width: 375, skyHeight: 428, landTop: 300, landHeight: 128, dpr: 2 }
const IDS = ['shadmot-mehola', 'nahalal', 'karmei-tzur', 'kalya', 'rosh-pina', 'yagur', 'majdal-shams', 'bardala', 'zikhron-yaakov', 'beit-shean']
let loaded: Map<string, LoadedPlace>
const worlds = new Map<string, WorldState>()

beforeAll(async () => {
  stubPublicFetch()
  loaded = await loadPlaces([...SCENE_PLACES, ...STILL_PLACES, ...BELOW_SEA_PLACES, ...VILLAGE_PLACES].filter((p) => IDS.includes(p.id)))
}, 120_000)
afterAll(() => { vi.unstubAllGlobals() })

function worldAt(id: string) {
  let world = worlds.get(id)
  if (!world) worlds.set(id, world = buildWorld(worldInput(loaded.get(id)!, '2026-11-17T10:30')))
  return world
}
const fieldsOf = (world: WorldState) => world.marks.filter((mark) => GLYPH_SPECS[mark.glyphKind].field && mark.fieldGround)

describe('fields of the outside view (Shadmot\'s solar field sat on the houses, 9 Dec 2026)', () => {
  it('Shadmot\'s solar field lies on its own ground, south of every house, not on the crest behind', () => {
    const world = worldAt('shadmot-mehola')
    const solar = world.marks.find((mark) => mark.kind === 'solar')!
    expect(solar.fieldGround).toBeDefined()
    expect(solar.northKm).toBeLessThan(-.4)
    // Its rows' ground is the field's own (zero at its middle), not the ridge line some px above it.
    expect(Math.abs(solar.fieldGround![Math.floor(solar.fieldGround!.length / 2)])).toBeLessThan(1)
    expect(Math.min(...solar.fieldGround!)).toBeGreaterThan(-3)
  })

  it.each(IDS)('%s: a field is painted before every house nearer than it that it meets', (id) => {
    const world = worldAt(id)
    if (world.place3.kind !== 'outside') return
    const layer = sceneModel(world, BOX).layers.find((l) => l.kind === 'outside') as LayerOf<'outside'>
    const boxes = outsideBodies(world.place3 as OutsideView, [], 1).boxes
    for (const field of fieldsOf(world)) {
      const at = layer.items.findIndex((item) => item.kind === 'mark' && item.glyph.sourceId === field.id)
      if (at < 0) continue
      const glyph = (layer.items[at] as Extract<typeof layer.items[number], { kind: 'mark' }>).glyph
      const nearer = boxes.filter(({ box, x, w }) => box.dy !== undefined && box.dy > field.northKm!
        && Math.abs(x - glyph.x) < (w + glyph.w) / 2)
      for (const { box } of nearer) {
        const drawn = layer.items.findIndex((item) => item.kind === 'box' && item.seed === box.seed && item.foot === box.foot)
        if (drawn >= 0) expect(drawn, `${id}: ${field.id} over a nearer house`).toBeGreaterThan(at)
      }
    }
  })

  it.each(IDS)('%s: every field of the place is drawn, clear of the dot', (id) => {
    const world = worldAt(id)
    if (world.place3.kind !== 'outside') return
    const layer = sceneModel(world, BOX).layers.find((l) => l.kind === 'outside') as LayerOf<'outside'>
    const { dot } = world.place3
    for (const field of fieldsOf(world)) {
      expect(layer.items.some((item) => item.kind === 'mark' && item.glyph.sourceId === field.id), `${id}: ${field.id} drawn`).toBe(true)
      const box = markBox(field)
      const onDot = box.left < dot.x + DOT_R && box.right > dot.x - DOT_R && box.top < dot.y + DOT_R && box.bottom > dot.y - DOT_R
      expect(onDot, `${id}: ${field.id} on the dot`).toBe(false)
    }
  })
})
