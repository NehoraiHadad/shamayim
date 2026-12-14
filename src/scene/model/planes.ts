//# allFunctionsCalledOnLoad
import { hashId } from '../../data/landmarks/hash'
import type { Plane, WorldState } from '../../world/types'
import { SCENE_W } from '../../world/sceneBox'
import { groundAt as lineAt } from '../../world/sceneLight'
import { groundForm } from './ground'
import { groundClearKey } from './groundClear'
import { landBoxKey, layerKey } from './keys'
import { planeSurfaceOf } from './landColour'
import { planeVegetationOf } from './landVegetation'
import { planeGeomOf } from './planeGeometry'
import { planeLight } from './planeLight'
import { planeCrest } from './planeCrest'
import { planeTownOf } from './planeTown'
import { cropEvidenceKey } from './vegCropEvidence'
import { faceAtY, localFootY } from './faceProjection'
import { mPerPxAt } from './vegRules'
import { EMPTY_VEGETATION } from './vegDescriptor'
import { landFootOf } from './layers/base'
import { nearStripForm } from './nearStrip'
import type { Box, LayerOf, PlaneMetres, Pt, SceneBox } from './types'

type PlaneName = 'back' | 'far' | 'near'

/** Draw order on the land surface (water, cities and the portrait come between from C3 on). */
const Z: Record<PlaneName, number> = { back: 5, far: 10, near: 30 }
/** Bumped when the form's drawing rules change, so cached forms are not reused across versions. */
const FORM = 10

const shapes = new WeakMap<Plane, Map<string, { outline: Pt[]; top: number }>>()

function shapeOf(world: WorldState, box: SceneBox, name: PlaneName, plane: Plane, geomKey: string) {
  let byBox = shapes.get(plane)
  if (!byBox) shapes.set(plane, byBox = new Map())
  const foot = landFootOf(box), key = `${name}:${box.width}:${foot}:${geomKey}`
  let shape = byBox.get(key)
  if (!shape) {
    const sx = box.width / SCENE_W
    const ridge = planeCrest(plane, box.width)
    const front = world.terrain.near.points
    const outline: Pt[] = name === 'near' || front.length < 2
      ? [...ridge, [ridge.at(-1)![0], foot], [ridge[0][0], foot]]
      : [...ridge, ...ridge.map(([x, y]): Pt => [x, Math.min(foot, Math.max(y, lineAt(front, x / sx) + 3))]).reverse()]
    const top = Math.max(0, Math.floor(Math.min(...ridge.map(([, y]) => y))) - 1)
    if (byBox.size > 8) byBox.clear()
    byBox.set(key, shape = { outline, top })
  }
  return shape
}

/** The columns and depths a plane's true scale is sampled at (`PlaneMetres`). */
const METRE_COLS = 32, METRE_ROWS = 9
const metresHeld = new WeakMap<Plane, Map<string, PlaneMetres>>()

/** How many metres a css px of the plane's ground spans across, through its face (its marks' true size). */
function planeMetresOf(world: WorldState, box: SceneBox, name: PlaneName, plane: Plane, geomKey: string): PlaneMetres {
  let byBox = metresHeld.get(plane)
  if (!byBox) metresHeld.set(plane, byBox = new Map())
  const foot = landFootOf(box), key = `${name}:${box.width}:${foot}:${geomKey}:${world.camera.pxPerDeg}`
  const had = byBox.get(key)
  if (had) return had
  const sx = box.width / SCENE_W, at = new Float32Array(METRE_COLS * METRE_ROWS)
  for (let c = 0; c < METRE_COLS; c++) {
    const x = (c + 0.5) / METRE_COLS * SCENE_W, crest = lineAt(plane.points, x), low = localFootY(world, name, x, crest, foot)
    for (let r = 0; r < METRE_ROWS; r++) {
      const { km } = faceAtY(world, name, plane, x, crest, low, crest + (low - crest) * r / (METRE_ROWS - 1))
      at[r * METRE_COLS + c] = mPerPxAt(km * 1000, world.camera) / sx
    }
  }
  if (byBox.size > 8) byBox.clear()
  const metres = { cols: METRE_COLS, rows: METRE_ROWS, at }
  byBox.set(key, metres)
  return metres
}

/**
 * One plane of land (stage C2 + Stage 7 round 2): raw BOA albedo form (`key` independent of hour) paired with
 * exact single-pass linear-light `planeLight` (`litField`, per-sample linear haze, snow reflectance and crest rims).
 */
export function planeLayer(world: WorldState, box: SceneBox, name: PlaneName, plane: Plane, clear: readonly Box[]): LayerOf<'plane'> | null {
  if (plane.points.length < 2 || box.width <= 0 || box.landHeight <= 0) return null
  const foot = landFootOf(box), geom = planeGeomOf(world, name, plane, foot)
  const { outline, top } = shapeOf(world, box, name, plane, geom.geomKey)
  const hidden = name === 'near' ? undefined : Math.min(foot, Math.ceil(Math.max(...world.terrain.near.points.map(([, y]) => y))) + 2)
  const ground = name === 'back' ? { gullies: [], terraces: [] } : groundForm(world, box, name, clear)
  const surface = planeSurfaceOf(world, name, plane, foot)
  // The near plane goes on under the modelled land's foot to the figure's bottom: its foreground strip (`sceneBox.ts`).
  const strip = name === 'near' && box.landHeight > foot ? { top: foot, near: nearStripForm(world, box, foot) } : undefined
  const vegetation = name === 'back' ? EMPTY_VEGETATION : planeVegetationOf(world, box, name, plane, surface.mean, clear)
  const town = name === 'near' ? planeTownOf(world, box, clear) : null
  const key = layerKey('plane', name, FORM, world.keys.terrain, geom.geomKey, world.keys.place, world.keys.land, landBoxKey(box),
    name === 'back' ? '' : groundClearKey(clear), name === 'back' ? '' : cropEvidenceKey(world), ...(town ? [town.key] : []))
  const light = planeLight(world, box, name, plane)
  const canopyId = vegetation.trees.length || vegetation.tufts.length ? `canopy.${name}` : undefined
  return {
    kind: 'plane', plane: name, id: `plane.${name}`, surface: 'land', z: Z[name],
    bounds: { x: 0, y: top, w: box.width, h: Math.max(1, (hidden ?? box.landHeight) - top) },
    key,
    outline, fill: surface.mean, surfaceTone: surface.palette, ...ground, vegetation, canopyId,
    grain: { amount: name === 'near' ? 1 : 0, seed: hashId(`${world.place.id}:${name}:grain`) },
    light: { ...light, key: layerKey(light.key, key) },
    ...(town ? { town } : {}),
    metres: planeMetresOf(world, box, name, plane, geom.geomKey),
    ...(strip ? { strip } : {}),
  }
}

export function planeLayers(world: WorldState, box: SceneBox, clear: readonly Box[] = []): LayerOf<'plane'>[] {
  const { terrain } = world
  const planes: [PlaneName, Plane | undefined][] = [['back', terrain.back], ['far', terrain.far], ['near', terrain.near]]
  return planes.flatMap(([name, plane]) => {
    const layer = plane && planeLayer(world, box, name, plane, clear)
    return layer ? [layer] : []
  })
}
