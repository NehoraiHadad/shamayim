import { smoothstep } from '../../domain/smoothstep'
import { NORMALS, type Normal } from '../../world/livingLight'
import { SNOW_ALBEDO_LIN } from './landRadiance'
import type { RGB, WorldState } from '../../world/types'
import { beamSeen, groundLighting } from './buildingGround'
import { PALE_METAL, PANEL, STONE, TILE } from './buildingMaterial'
import { incidence } from './buildingIncidence'
import { exposedColors } from './buildingExposure'
import { hazeAt } from './landVeil'
import { glassIncidence } from './glassLight'
import { PLAIN_LIGHT, type StyleLight } from './styleLight'
import { facesThrough, roofNormal, surfaceFaces, UNIT_REFLECTANCE, type BuildingFaces } from './buildingFaces'

export type { BuildingFaces, FaceTones } from './buildingFaces'

export const buildingSurroundings = (world: WorldState) => groundLighting(world).buildings
export { groundView, reflectedGround } from './buildingGround'

/** A minute's receivers, once per hand's light and share of the beam the town sees (`townSun`). */
const receiversOf = new WeakMap<StyleLight, WeakMap<WorldState, Map<number, ReturnType<typeof worldReceivers>>>>()

function worldReceivers(world: WorldState, light: StyleLight, seen = 1) {
  const state = beamSeen(buildingSurroundings(world), seen)
  const screen = light.screen?.(state.irr)
  const incident = incidence(state, screen)
  const normals = new WeakMap<Normal, ReturnType<typeof faceLight>>()
  const { front, left, right, top } = NORMALS
  let sky: ReturnType<typeof glassIncidence> | undefined
  const exposed = exposedColors(state), { facade, through } = exposed
  // Under a sky of diffuse light the surfaces lose chroma (linear, before their air: one transmission over every distance).
  const grade = weatherGrade(world)
  const surface = grade ? greyed(exposed.surface, grade) : exposed.surface
  const shown = new Map<number, ReturnType<typeof through>>()
  const roofs = new WeakMap<Normal, RGB>()
  const surfaces = new Map<number, BuildingFaces>()
  const facades = new Map<number, Map<number, BuildingFaces>>()
  const sides = [incident(front, .82, .83, .92), incident(left, .82, .83, .92),
    incident(right, .82, .83, .92)]
  // The painter resolves the roof separately. Its sky view and beam must
  // not leak into the wall average, especially in the dim half of twilight.
  const average = sides[0].map((v, i) => .94 * v + .03 * (sides[1][i] + sides[2][i])) as unknown as RGB
  function faceLight(n: Normal) {
    let wall: RGB | undefined, foot: RGB | undefined, eave: RGB | undefined, recess: RGB | undefined
    return {
      // The street foot loses some sky and ground view. The upper wall
      // still receives the full bounce from its visible ground hemisphere.
      get wall() { return wall ??= incident(n, .82, .87, 1) },
      get foot() { return foot ??= incident(n, .48, .48, .34) },
      get eave() { return eave ??= incident(n, .65, .64, .63) },
      get recess() { return recess ??= incident(n, .28, 0, .28) },
    }
  }
  // Snow lying on the town's roofs, where the place stands over the snow line: the roof's own reflectance turned toward snow's.
  const snowed = roofSnow(world)
  const surfaceOf = snowed ? (rho: RGB, irradiance: RGB) => surface(snowed(rho), irradiance) : surface
  const topLight = incident(top)
  const tileAverage = average.map((v, i) => .5 * (v + topLight[i])) as unknown as RGB
  // The even, sunless light of a wall (its two opposite sides' mean: the sky's sun-side lean cancels, no beam), which the
  // twilight hold of a facade is read from (`exposedColors.facade`).
  const even = [incident(left, .82, 0, 1), incident(right, .82, 0, 1)]
  const evenWall = even[0].map((v, i) => .5 * (v + even[1][i])) as unknown as RGB
  // A pane's hold is its wall's: the glass is already bounded by the stone wall it is set in (`glassIncidence`), and a
  // unit reflectance under the even light (a white wall's) would hold it down twice, under its own front.
  const wall = screen ? surface
    : (rho: RGB, irradiance: RGB, held: RGB = rho) => facade(surface(rho, irradiance), surface(held, evenWall))
  function showAt(km: number) {
    let show = shown.get(km)
    if (!show) shown.set(km, show = through(hazeAt(world, km)))
    return show
  }

  const snowCover = roofCover(world)
  const weather = grade || snowCover ? { grey: grade ?? 0, snow: snowCover } : null
  return { incident, topLight, showAt, facades, surfaces, surface: surfaceOf, wall, weather,
    unresolved: (rho: RGB) => wall(rho, average),
    unresolvedTile: () => surfaceOf(TILE, tileAverage),
    sky: (n: Normal, stone: RGB, wall: RGB, band?: boolean) =>
      (sky ??= glassIncidence(world, state, screen))(n, stone, wall, band),
    tile(n: Normal) {
      let color = roofs.get(n)
      if (!color) roofs.set(n, color = surfaceOf(TILE, incident(roofNormal(n))))
      return color
    },
    face(n: Normal) {
      let face = normals.get(n)
      if (!face) normals.set(n, face = faceLight(n))
      return face
    },
  }
}

/** How much of a colour's chroma a sky that is all diffuse light takes from the town (overcast, rain, snow): no sun to warm it. */
const GREYED = 0.5
/** The diffuse share of the light over which the sky is a deck's, and the sun's altitudes (deg) the day comes in over. */
const DIFFUSE = [0.4, 0.85] as const, DAY = [8, 16] as const
/** The share of a roof under lying snow: the least, and what a deep cover adds; the metres either side of the snow line it fades over. */
const ROOF_SNOW = [0.82, 0.14] as const, ROOF_LINE = 25

/** How much of the town's chroma a sky of diffuse light takes (linear surface light); null when the light is direct. */
function weatherGrade(world: WorldState): number | null {
  // In full day only: a low sun's light, a deck's included, is the hour's warm colour, which the land takes too; greying the
  // town alone there would turn its walls bluer than the ground about them.
  const grey = GREYED * smoothstep(DIFFUSE[0], DIFFUSE[1], world.light?.diffuse ?? 0) * smoothstep(DAY[0], DAY[1], world.bodies?.sun.altitude ?? 0)
  return grey > 0.01 ? Math.round(grey * 32) / 32 : null
}

function greyed(surface: (rho: RGB, light: RGB) => RGB, grey: number): (rho: RGB, light: RGB) => RGB {
  const kept = new WeakMap<RGB, RGB>()
  return (rho, light) => {
    const c = surface(rho, light)
    let rgb = kept.get(c)
    if (!rgb) {
      const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
      kept.set(c, rgb = [c[0] + (y - c[0]) * grey, c[1] + (y - c[1]) * grey, c[2] + (y - c[2]) * grey])
    }
    return rgb
  }
}

/** A roof's reflectance with the lying snow on it (linear), each material once; null where no snow lies at the place. */
/** The share of the place's lying snow on its roofs (1/32 steps); 0 where none lies or the place is under the snow line. */
export function roofCover(world: WorldState): number {
  const { snow } = world, eye = snow ? world.terrain?.eyeM : undefined
  if (!snow || eye === undefined) return 0
  const cover = (ROOF_SNOW[0] + ROOF_SNOW[1] * (snow.amount ?? 0)) * smoothstep(snow.lineM - ROOF_LINE, snow.lineM + ROOF_LINE, eye)
  return cover < 0.01 ? 0 : Math.round(cover * 32) / 32
}

function roofSnow(world: WorldState): ((rho: RGB) => RGB) | null {
  const cover = roofCover(world)
  if (!cover) return null
  const kept = new WeakMap<RGB, RGB>()
  return (rho) => {
    let rgb = kept.get(rho)
    if (!rgb) kept.set(rho, rgb = rho.map((v, i) => v + (SNOW_ALBEDO_LIN[i] - v) * cover) as unknown as RGB)
    return rgb
  }
}

function receivers(world: WorldState, light: StyleLight, seen = 1) {
  let worlds = receiversOf.get(light)
  if (!worlds) receiversOf.set(light, worlds = new WeakMap())
  let bySeen = worlds.get(world)
  if (!bySeen) worlds.set(world, bySeen = new Map())
  let set = bySeen.get(seen)
  if (!set) bySeen.set(seen, set = worldReceivers(world, light, seen))
  return set
}

/** Linear material × irradiance, then the land exposure and one air-light blend. `seen`: the share of the beam the
 *  place's ground sees (`townSun`). */
export function buildingLight(world: WorldState, km: number, light: StyleLight = PLAIN_LIGHT, seen = 1) {
  const set = receivers(world, light, seen)
  const show = set.showAt(km)
  const receive = (rho: RGB, n: Normal, open = 1, beam = open) => show((n[2] === 0 ? set.wall : set.surface)(rho, set.incident(n, open, beam)))
  return Object.assign(receive, {
    unresolved: (rho: RGB) => show(set.unresolved(rho)),
    glass: (n: Normal, mullion = false, stone = STONE, open = 1, beam = open) =>
      show(set.wall(mullion ? PALE_METAL : UNIT_REFLECTANCE, set.sky(n, stone, set.incident(n, open, beam), mullion), stone)),
  })
}

export function buildingFaces(world: WorldState, km: number, id: number, tiled = false, plain = false, detail = true,
  light: StyleLight = PLAIN_LIGHT, seen = 1): BuildingFaces {
  const set = receivers(world, light, seen)
  let byMaterial = set.facades.get(km)
  if (!byMaterial) set.facades.set(km, byMaterial = new Map())
  const key = id * 8 + Number(tiled) + Number(plain) * 2 + Number(detail) * 4
  let faces = byMaterial.get(key)
  if (!faces) {
    let surface = set.surfaces.get(key)
    if (!surface) set.surfaces.set(key, surface = surfaceFaces(set, id, tiled, plain, detail))
    faces = facesThrough(set.showAt(km), surface)
    byMaterial.set(key, faces = set.weather ? { ...faces, weather: set.weather } : faces)
  }
  return faces
}

const PANEL_NORMAL: Normal = [0, -.56, .83]
export function accessoryTones(world: WorldState, km: number, seen = 1) {
  const receive = buildingLight(world, km, PLAIN_LIGHT, seen)
  return { panel: receive(PANEL, PANEL_NORMAL), heater: receive(PALE_METAL, NORMALS.top) }
}
