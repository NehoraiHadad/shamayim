import { SCENE_W } from '../../world/sceneBox'
import type { WorldState } from '../../world/types'
import { landFootOf } from './layers/base'
import { landIrradiance } from './landIrradiance'
import { planeGeomOf } from './planeGeometry'
import { terrainVisibility } from './terrainVisibility'
import type { SceneBox } from './types'

/**
 * How much of the sun's disc the place's ground sees (0–1): the DEM's own terrain shadow the near plane's land takes
 * (`planeLight`), read under the feet of the place's bodies and averaged, in 1/32 steps. The land about a town is laid in
 * the ridge's shadow as the sun goes down behind it; the town standing on that land is in the same shadow, and its walls
 * and roofs take no more of the beam than its ground does (they took the whole of it, a lit red-roofed village on an unlit
 * slope). 1 where there is no beam to lose or no DEM to read.
 */
export function townSunSeen(world: WorldState, box: Pick<SceneBox, 'landHeight'>, feet: readonly (readonly [number, number])[]): number {
  const plane = world.terrain.near
  if (!feet.length || !plane?.points.length) return 1
  const irr = landIrradiance(world)
  if (!(irr.eSunPi > irr.eSkyPi / 150)) return 1
  const geom = planeGeomOf(world, 'near', plane, landFootOf(box))
  const seen = terrainVisibility(world.flightTerrain, geom, irr.sunAz, irr.sunAlt, irr.sunDir)
  const { cols, rows, crestY, footY } = geom
  // Each cell's ray is marched once, however many feet stand in it.
  const cells = new Map<number, number>()
  let sum = 0
  for (const [x, y] of feet) {
    const c = Math.min(cols - 1, Math.max(0, Math.round(x / SCENE_W * (cols - 1))))
    const depth = Math.max(1e-3, footY[c] - crestY[c])
    const r = Math.min(rows - 1, Math.max(0, Math.round((y - crestY[c]) / depth * (rows - 1))))
    const i = r * cols + c
    let v = cells.get(i)
    if (v === undefined) cells.set(i, v = seen(i))
    sum += v
  }
  return Math.round(sum / feet.length * 32) / 32
}
