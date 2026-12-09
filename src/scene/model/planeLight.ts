//# allFunctionsCalledOnLoad
import type { Plane, WorldState } from '../../world/types'
import type { PlaneName } from './faceProjection'
import { byteKey, layerKey } from './keys'
import { skyView } from './landIrradiance'
import { dirAtBearing, landIrradiance, srgbRgbToLinear } from './landRadiance'
import { snowMaskOf } from './landSnow'
import { hazeAlong, hazeAt, hazeOf } from './landVeil'
import { planeCrest } from './planeCrest'
import { planeGeomOf } from './planeGeometry'
import { skyGeom } from './skyGeom'
import { solarSkyGlows } from './skyGlows'
import { gradeSky } from './skyTone'
import { terrainVisibility } from './terrainVisibility'
import type { PlaneLight, Pt, SceneBox } from './types'
import type { LightDir, Normal } from '../../world/livingLight'
import { landFootOf } from './layers/base'

const byte = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 255)
const incidence = (n: Normal, s: LightDir) => n[0] * s.across + n[1] * s.ahead + n[2] * s.up

/** A crest backed by a farther ridge rather than by the sky: how much of a backlit rim still shows against it (it is lit too). */
const RIDGE_BACKED = 0.25

/** The crest's y (box px) at each css px column, by linear steps along the ridge (`Infinity` past its ends). */
function crestRow(crest: readonly Pt[], width: number): Float32Array {
  const out = new Float32Array(width).fill(Infinity)
  for (let k = 0; k + 1 < crest.length; k++) {
    const [ax, ay] = crest[k], [bx, by] = crest[k + 1]
    for (let x = Math.max(0, Math.ceil(ax - 0.5)); x < Math.min(width, bx - 0.5); x++) {
      const f = Math.min(1, Math.max(0, (x + 0.5 - ax) / Math.max(1e-6, bx - ax)))
      out[x] = ay + (by - ay) * f
    }
  }
  return out
}

/**
 * What stands behind the plane's skyline at each css px column (0…255): the sky (whole), or a farther plane's ridge over
 * it (`RIDGE_BACKED`), so a hand lays a backlit rim where the sky is bright behind it, not as an outline on a ridge.
 */
function skyBehindOf(world: WorldState, box: SceneBox, name: PlaneName, plane: Plane): Uint8Array | undefined {
  if (name === 'back') return undefined
  const width = Math.max(1, Math.ceil(box.width))
  const own = crestRow(planeCrest(plane, box.width), width)
  const behind = (name === 'near' ? [world.terrain.far, world.terrain.back] : [world.terrain.back])
    .filter((p): p is Plane => !!p && p.points.length > 1).map((p) => crestRow(planeCrest(p, box.width), width))
  const out = new Uint8Array(width).fill(255)
  for (let x = 0; x < width; x++) {
    let over = -Infinity
    for (const row of behind) if (Number.isFinite(row[x])) over = Math.max(over, own[x] - row[x])
    // A farther crest 0.5…2 px over this one: the rim fades into it.
    const backed = Math.min(1, Math.max(0, (over - 0.5) / 1.5))
    out[x] = Math.round(255 * (1 - (1 - RIDGE_BACKED) * backed))
  }
  return out
}

/** Pack local incidence, DEM visibility, sky view and face-distance haze for the Worker. */
export function planeLight(world: WorldState, box: SceneBox, name: PlaneName, plane: Plane): PlaneLight {
  const geom = planeGeomOf(world, name, plane, landFootOf(box))
  const { cols, rows, xs, bearing, nx, ny, nz, km } = geom
  const irr = landIrradiance(world)
  const hasSun = irr.eSunPi > 1e-5, hasMoon = irr.eMoonPi > 1e-5
  // A beam below 1/150 of diffuse gives less than one display byte of cast-light contrast.
  const sunVisible = irr.eSunPi > irr.eSkyPi / 150 ? terrainVisibility(world.flightTerrain, geom, irr.sunAz, irr.sunAlt, irr.sunDir) : undefined
  const moonVisible = irr.eMoonPi > irr.eSkyPi / 150 && terrainVisibility(world.flightTerrain, geom, irr.moonAz, irr.moonAlt, irr.moonDir)
  const grid = new Uint8Array(cols * rows * 4)
  const columns = Array.from(xs)
  const hazeRows = Array.from({ length: rows }, (_, r) =>
    hazeAlong(columns, Array.from({ length: cols }, (_, c) => hazeAt(world, km[r * cols + c]))))
  for (let c = 0; c < cols; c++) {
    const s = hasSun || irr.skyBias ? dirAtBearing(irr.sunAz, irr.sunAlt, bearing[c], world.camera.handed) : irr.sunDir
    const m = hasMoon ? dirAtBearing(irr.moonAz, irr.moonAlt, bearing[c], world.camera.handed) : irr.moonDir
    for (let r = 0; r < rows; r++) {
      const i = r * cols + c
      const n: Normal = [nx[i], ny[i], nz[i]]
      const sun = hasSun ? incidence(n, s) : 0
      const moon = hasMoon ? incidence(n, m) : 0
      grid[i * 4] = byte(sun > 0 ? sun * (sunVisible?.(i) ?? 1) : 0)
      grid[i * 4 + 1] = byte(moon > 0 ? moon * (moonVisible ? moonVisible(i) : 1) : 0)
      grid[i * 4 + 2] = byte(skyView(n, s, irr.skyBias))
      grid[i * 4 + 3] = byte(hazeRows[r][c])
    }
  }
  const snow = snowMaskOf(world, box, name)
  const hazeLin = srgbRgbToLinear(hazeOf(world))
  const snowSeam = name === 'near' && snow && world.terrain.far.points.length > 1 ? snow.cover : 0
  const sky = skyGeom(world, box), r2 = (v: number) => Math.round(v * 100) / 100
  const sunAir = solarSkyGlows(world, 0, sky.left, sky.s).map((g) => ({
    x: r2(g.x), y: r2(g.y), r: r2(g.r), ...(g.ry ? { ry: r2(g.ry) } : {}), rgb: gradeSky(world, g.rgb).map(r2) as [number, number, number], alpha: r2(g.alpha),
  }))
  const skyBehind = skyBehindOf(world, box, name, plane)
  const key = layerKey('plane.light', geom.geomKey, byteKey(grid), skyBehind ? byteKey(skyBehind) : '',
    JSON.stringify([irr.eSunVec, irr.eMoonVec, irr.eSkyVec, hazeLin, irr.yHorizon, snow, snowSeam, sunAir]))
  return {
    key, blend: 'source-over',
    litField: {
      cols, rows, grid, eSun: irr.eSunVec, eMoon: irr.eMoonVec, eSky: irr.eSkyVec,
      hazeLin, yHorizon: irr.yHorizon, snow, snowSeam, sunAir, ...(skyBehind ? { skyBehind } : {}),
    },
  }
}
