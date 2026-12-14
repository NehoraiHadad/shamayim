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
import { nearStripForm } from './nearStrip'
import { surfaceNormal } from './landRadiance'
import { azimuthAt } from '../../domain/camera'

const byte = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 255)
const incidence = (n: Normal, s: LightDir) => n[0] * s.across + n[1] * s.ahead + n[2] * s.up

/**
 * The relief the light reads, over the DEM's: a node's across slope is the DEM's over its grid column (several px, hundreds
 * of metres at the far plane), which averages away a hillside's spurs and gullies; they run down the slope toward the eye,
 * so their flanks face left and right, steeper than the mean (the across slopes measure median 3–9° in the baseline
 * places), and it is on those flanks that the land turns lit and shaded as the sun swings from east to west. As a
 * hillshade's z-factor, the across slope is raised for the beams' incidence and the sky's lean; the slope toward the eye,
 * which the panorama resolves row by row, the sky view's even part and the ray-traced terrain shadows keep the DEM's.
 */
export const LIGHT_RELIEF = 2.6
const relieved = (nx: number, ny: number, nz: number): Normal => {
  const x = nx * LIGHT_RELIEF, k = 1 / Math.hypot(x, ny, nz)
  return [x * k, ny * k, nz * k]
}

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
  // The sky's sun-side half in its own colour, where its lean is enough to show (a byte's worth of a vertical face's sky).
  const leans = irr.skyBias > 0.01 && irr.eGlowVec.some((g, k) => Math.abs(g - irr.eSkyVec[k]) > 0.02 * irr.eSkyPi)
  const glow = leans ? new Int8Array(cols * rows) : undefined
  const columns = Array.from(xs)
  const hazeRows = Array.from({ length: rows }, (_, r) =>
    hazeAlong(columns, Array.from({ length: cols }, (_, c) => hazeAt(world, km[r * cols + c]))))
  for (let c = 0; c < cols; c++) {
    const s = hasSun || irr.skyBias ? dirAtBearing(irr.sunAz, irr.sunAlt, bearing[c], world.camera.handed) : irr.sunDir
    const m = hasMoon ? dirAtBearing(irr.moonAz, irr.moonAlt, bearing[c], world.camera.handed) : irr.moonDir
    for (let r = 0; r < rows; r++) {
      const i = r * cols + c
      const n = relieved(nx[i], ny[i], nz[i])
      const sun = hasSun ? incidence(n, s) : 0
      const moon = hasMoon ? incidence(n, m) : 0
      grid[i * 4] = byte(sun > 0 ? sun * (sunVisible?.(i) ?? 1) : 0)
      grid[i * 4 + 1] = byte(moon > 0 ? moon * (moonVisible ? moonVisible(i) : 1) : 0)
      // The sky's even part from the land's true slope, its sun-side lean from the relief the light reads.
      const iso = Math.min(1, (1 + nz[i]) * 0.5), view = Math.min(1, Math.max(0, skyView(n, s, irr.skyBias) - Math.min(1, (1 + n[2]) * 0.5) + iso))
      grid[i * 4 + 2] = byte(view)
      // Only the sun-side lean takes the glow's colour; the far side takes less of the dome in its own (`skyOn`).
      if (glow) glow[i] = Math.round(127 * Math.max(0, Math.min(1, (view - iso) / Math.max(1e-3, view))))
      grid[i * 4 + 3] = byte(hazeRows[r][c])
    }
  }
  const strip = name === 'near' && box.landHeight > landFootOf(box)
    ? stripLight(world, box, geom, (s, n) => incidence(n, s), sunVisible, moonVisible || undefined, irr, hasSun, hasMoon) : undefined
  const snow = snowMaskOf(world, box, name)
  const hazeLin = srgbRgbToLinear(hazeOf(world))
  const snowSeam = name === 'near' && snow && world.terrain.far.points.length > 1 ? snow.cover : 0
  const sky = skyGeom(world, box), r2 = (v: number) => Math.round(v * 100) / 100
  const sunAir = solarSkyGlows(world, 0, sky.left, sky.s).map((g) => ({
    x: r2(g.x), y: r2(g.y), r: r2(g.r), ...(g.ry ? { ry: r2(g.ry) } : {}), rgb: gradeSky(world, g.rgb).map(r2) as [number, number, number], alpha: r2(g.alpha),
  }))
  const skyBehind = skyBehindOf(world, box, name, plane)
  const key = layerKey('plane.light', geom.geomKey, byteKey(grid), skyBehind ? byteKey(skyBehind) : '',
    glow ? byteKey(new Uint8Array(glow.buffer)) : '', strip ? byteKey(strip.grid) : '',
    JSON.stringify([irr.eSunVec, irr.eMoonVec, irr.eSkyVec, glow ? irr.eGlowVec : 0, hazeLin, irr.yHorizon, snow, snowSeam, sunAir]))
  return {
    key, blend: 'source-over',
    litField: {
      cols, rows, grid, eSun: irr.eSunVec, eMoon: irr.eMoonVec, eSky: irr.eSkyVec, ...(glow ? { glow, eGlow: irr.eGlowVec } : {}),
      hazeLin, yHorizon: irr.yHorizon, snow, snowSeam, sunAir, ...(skyBehind ? { skyBehind } : {}), ...(strip ? { strip } : {}),
    },
  }
}

/**
 * The light on the foreground strip's ground (`nearStrip.ts`), node by node as the plane's: each node's own slope turned to
 * the sun, the moon and the sky, the terrain's shadow as it falls on the plane's foot in that column (the strip lies at
 * its feet), and the air between (little, so near).
 */
function stripLight(world: WorldState, box: SceneBox, geom: ReturnType<typeof planeGeomOf>, inc: (s: LightDir, n: Normal) => number,
  sunVisible: ((i: number) => number) | undefined, moonVisible: ((i: number) => number) | undefined,
  irr: ReturnType<typeof landIrradiance>, hasSun: boolean, hasMoon: boolean) {
  const form = nearStripForm(world, box, landFootOf(box)), { cols, rows } = form
  const grid = new Uint8Array(cols * rows * 4)
  // The plane's foot in each column: the terrain's shadow on it, smoothed across (a shadow's edge on the ground is soft,
  // and the foot's columns are not the strip's).
  const footSun = new Float32Array(cols).fill(1), footMoon = new Float32Array(cols).fill(1)
  for (let c = 0; c < cols; c++) {
    const foot = (geom.rows - 1) * geom.cols + Math.min(geom.cols - 1, Math.round((cols > 1 ? c / (cols - 1) : 0.5) * (geom.cols - 1)))
    footSun[c] = sunVisible?.(foot) ?? 1; footMoon[c] = moonVisible?.(foot) ?? 1
  }
  const sunFoot = softened(footSun, FOOT_SOFT), moonFoot = softened(footMoon, FOOT_SOFT)
  // The terrain's shadow on the strip's own ground, from the local grid toward the sun (null: none known).
  const heights = world.flightTerrain
  const local = hasSun && heights ? localShadow(world, form, (e, n) => heights.heightAt(e, n), irr.sunAz, irr.sunAlt) : null
  for (let c = 0; c < cols; c++) {
    const frac = cols > 1 ? c / (cols - 1) : 0.5, bearing = azimuthAt(frac, world.camera)
    const s = hasSun || irr.skyBias ? dirAtBearing(irr.sunAz, irr.sunAlt, bearing, world.camera.handed) : irr.sunDir
    const m = hasMoon ? dirAtBearing(irr.moonAz, irr.moonAlt, bearing, world.camera.handed) : irr.moonDir
    const moonSeen = moonFoot[c]
    for (let r = 0; r < rows; r++) {
      // Its first rows carry the foot's shadow on (no seam); below them the ground's own.
      const own = local ? local[r * cols + c] : sunFoot[c], w = Math.min(1, r / FOOT_ROWS_SHADOW)
      const sunSeen = sunFoot[c] + (own - sunFoot[c]) * w
      const k = r * cols + c, flat = surfaceNormal(form.across[k], form.ahead[k]), n = relieved(flat[0], flat[1], flat[2])
      const sun = hasSun ? inc(s, n) : 0, moon = hasMoon ? inc(m, n) : 0
      grid[k * 4] = byte(sun > 0 ? sun * sunSeen : 0)
      grid[k * 4 + 1] = byte(moon > 0 ? moon * moonSeen : 0)
      const iso = Math.min(1, (1 + flat[2]) * 0.5)
      grid[k * 4 + 2] = byte(Math.min(1, Math.max(0, skyView(n, s, irr.skyBias) - Math.min(1, (1 + n[2]) * 0.5) + iso)))
      grid[k * 4 + 3] = byte(hazeAt(world, form.dist[k] / 1000))
    }
  }
  return { cols, rows, grid }
}

/** Over how many columns each side the foot's shadow is softened, and over how many rows the strip's own takes over from it. */
const FOOT_SOFT = 6, FOOT_ROWS_SHADOW = 8
/** The local shadow's grid: every this many of the strip's nodes, and its march toward the sun (km, geometric) and the sun's radius (deg). */
const SHADOW_EVERY = 3, MARCH = { from: 0.015, to: 5, steps: 28 } as const, SUN_RADIUS = 0.265

/** A running mean twice over (`spread` each side): a soft edge. */
function softened(a: Float32Array, spread: number): Float32Array {
  let v = a
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(v.length)
    for (let i = 0; i < v.length; i++) {
      let sum = 0, n = 0
      for (let j = Math.max(0, i - spread); j <= Math.min(v.length - 1, i + spread); j++) { sum += v[j]; n++ }
      out[i] = sum / n
    }
    v = out
  }
  return v
}

/**
 * How much of the sun reaches the strip's ground at each node: from its ground point (its bearing and distance) a march
 * toward the sun over the local height grid, the sun's disc seen above the highest ground on the way. Read every
 * `SHADOW_EVERY` nodes and between them, so its edge is soft as the ground's own.
 */
function localShadow(world: WorldState, form: ReturnType<typeof nearStripForm>, near: (dx: number, dy: number) => number | null, az: number, alt: number): Float32Array {
  const { cols, rows } = form, out = new Float32Array(cols * rows)
  const cc = Math.ceil((cols - 1) / SHADOW_EVERY) + 1, rr = Math.ceil((rows - 1) / SHADOW_EVERY) + 1, coarse = new Float32Array(cc * rr)
  const ux = Math.sin(az * Math.PI / 180), uy = Math.cos(az * Math.PI / 180), ratio = Math.pow(MARCH.to / MARCH.from, 1 / (MARCH.steps - 1))
  for (let a = 0; a < cc; a++) {
    const c = Math.min(cols - 1, a * SHADOW_EVERY), b = azimuthAt(cols > 1 ? c / (cols - 1) : 0.5, world.camera) * Math.PI / 180
    for (let q = 0; q < rr; q++) {
      const r = Math.min(rows - 1, q * SHADOW_EVERY), km = form.dist[r * cols + c] / 1000
      const x = km * Math.sin(b), y = km * Math.cos(b), h0 = near(x, y)
      let most = -90
      if (h0 !== null) {
        for (let i = 0, s = MARCH.from; i < MARCH.steps; i++, s *= ratio) {
          const h = near(x + ux * s, y + uy * s)
          if (h === null) break
          most = Math.max(most, Math.atan2(h - h0 - 0.3, s * 1000) * 180 / Math.PI)
        }
      }
      const k = Math.min(1, Math.max(0, (alt - most + SUN_RADIUS) / (2 * SUN_RADIUS)))
      coarse[q * cc + a] = k * k * (3 - 2 * k)
    }
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const gx = Math.min(cc - 1.001, c / SHADOW_EVERY), gy = Math.min(rr - 1.001, r / SHADOW_EVERY)
    const a = Math.floor(gx), q = Math.floor(gy), tx = gx - a, ty = gy - q, k = q * cc + a
    const top = coarse[k] + (coarse[k + 1] - coarse[k]) * tx, low = coarse[k + cc] + (coarse[k + cc + 1] - coarse[k + cc]) * tx
    out[r * cols + c] = top + (low - top) * ty
  }
  return out
}
