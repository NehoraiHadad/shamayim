//# allFunctionsCalledOnLoad
import { SCENE_W } from '../../world/sceneBox'
import type { WorldState } from '../../world/types'
import { colourCode, colourKey, landBoxKey, layerKey } from './keys'
import { glyphAtmosphereKey, refreshLandmarkGlyph, refreshLandmarkItems } from './landmarkAtmosphere'
import { hazeAt } from './landVeil'
import { smoothstep } from '../../domain/smoothstep'
import { eveningShare } from '../../world/livingLight'
import type { DrawnMass } from './markOcclusion'
import { facesKey, shineOf, SWAY_FRAMES, tonesAt } from './marks'
import { outsideLandDesc } from './outsideGround'
import { outsideSea } from './outsideSea'
import { KM_STEP, outsideShape } from './outsideShape'
import { accessoryTones, buildingFaces, type BuildingFaces } from './buildingLight'
import { receiverLightKey } from './receiverKey'
import { PLAIN_LIGHT, type StyleLight } from './styleLight'
import { townSunSeen } from './townSun'
import { wallAir } from './wallDistance'
import type { Box, LayerOf, SceneBox, Shine, Tones } from './types'

/**
 * The place seen from outside (stage C5, variant B; the world's `outside.ts`): one layer over the near ridge holding, back
 * to front, the towers beyond the place (true bearing, far first), then the place itself: its built squares as one
 * jagged mass at their real heights, the towers that clear it as spires, the famous and the very tall as full towers,
 * and the place's own marks (icons included) among them at their depth. Under them, a coastal place's own sea.
 *
 * Every tone comes from the one world light and air: walls cut from the ridge and lifted toward the air, the face toward
 * the true sun lit, the other in shade (`tonesAt`), each row hazed by its distance (the near ridge's at the near edge,
 * further south hazier), windows lit by the evening's lit share, aviation lights on the tall. The layer is all light
 * over an empty form (as the marks): its shapes follow the place and the box, its colours the hour.
 */

const Z = 38

/** The share of an evening's lit windows (`shineOf`: two in five) that already shows from outside at sunset. */
const EVENING_WINDOWS = .4
/** The sun's altitudes (°) over which a lit room starts to show against its wall: from just over the horizon (the
 *  walls already in the sky's shade) to the civil dusk, when the world's own lit share has taken over. */
const SHOWS: readonly [number, number] = [1.5, -3]

/**
 * The plain (real) hand's windows at dusk: the rooms are lit in the late afternoon of a winter's day (`eveningShare`),
 * and their light shows from outside as soon as the walls lose the sun, before the world's lit share (faded in from −2°
 * to −6°) counts them. The larger of the two.
 */
function duskWindows(world: WorldState, shine: Shine): Shine {
  const hour = Number(world.at.slice(11, 13)) + Number(world.at.slice(14, 16)) / 60
  const shows = smoothstep(SHOWS[0], SHOWS[1], world.bodies.sun.altitude) * eveningShare(hour) * EVENING_WINDOWS
  return shows > shine.windows ? { ...shine, windows: shows } : shine
}

/** The share of the beam the place's ground sees, under the feet of its own bodies (`townSunSeen`). */
function townSun(world: WorldState, box: SceneBox, shape: ReturnType<typeof outsideShape>) {
  const sx = box.width / SCENE_W
  const feet = shape.items.flatMap((item): [number, number][] => item.kind === 'box' && !item.beyond ? [[item.x / sx, item.foot]]
    : item.kind === 'tower' ? [[item.x / sx, item.base]] : [])
  return townSunSeen(world, box, feet)
}

/** The light's direct part on the place as its ground sees it: a town in the terrain's shadow has no lit side, no cast. */
function inBeam(shine: Shine, seen: number): Shine {
  if (seen >= 1) return shine
  const f = shine.faces
  return { ...shine, direct: shine.direct * seen, glint: (shine.glint ?? 0) * seen,
    faces: { front: f.front * seen, left: f.left * seen, right: f.right * seen, top: f.top * seen, rim: f.rim * seen, across: f.across * seen },
    cast: { ...shine.cast, alpha: shine.cast.alpha * seen } }
}

const tonesKey = (t: Tones) => (Object.keys(t) as (keyof Tones)[]).map((k) => colourCode(t[k]))

export function outsideMass(world: WorldState, box: SceneBox, clear: readonly Box[]): readonly DrawnMass[] {
  return world.place3.kind === 'outside' ? outsideShape(world, box, clear).mass : []
}

/** The same final own roofline and haze tiers used by both receiving layers. */
export function outsideHome(world: WorldState, box: SceneBox, clear: readonly Box[]) {
  return world.place3.kind === 'outside' ? outsideShape(world, box, clear).home : null
}

/** The place seen from outside, as one layer (null for a portrait). */
export function outsideLayer(world: WorldState, box: SceneBox, clear: readonly Box[] = [],
  light: StyleLight = PLAIN_LIGHT): LayerOf<'outside'> | null {
  if (world.place3.kind !== 'outside') return null
  const sx = box.width / SCENE_W
  const shape = outsideShape(world, box, clear)
  const look = light.outside?.({ world, box, shape, sx })
  // The beam the place's ground sees: its walls and roofs stand in the same terrain shadow as the land about them.
  const seen = look ? 1 : townSun(world, box, shape)
  const shine: Shine = look?.shine ?? inBeam(duskWindows(world, shineOf(world)), seen)
  // The hour's tones per tier, and the marks' glyphs in them (the rest of the shapes kept as they are).
  const tones = look?.tiers ?? shape.placedKms.map((km) => tonesAt(world, km))
  const air = wallAir(world, shape.groundKm), wallKms = shape.wallKms.map(air)
  const out = look?.items ?? refreshLandmarkItems(world, shape.items, shape.marks, (_, glyph, km) =>
    refreshLandmarkGlyph(world, glyph, air(km)))
  const sea = outsideSea(world, box, sx, clear)
  const view = world.place3
  const landDesc = outsideLandDesc(world, view, box, sx)
  const receivers = look ? [] : shape.receivers.map((ids, i) => {
    const palette: Record<number, BuildingFaces> = {}
    for (const [id, { detail, tile }] of ids) palette[id] = buildingFaces(world, wallKms[i], id, tile, false, detail, PLAIN_LIGHT, seen)
    return palette
  })
  if (!out.length && !sea) return null
  const boxes = shape.bounds ? [shape.bounds] : []
  if (sea) boxes.push({ left: Math.min(...sea.points.map(([x]) => x)), right: Math.max(...sea.points.map(([x]) => x)), top: sea.top - 1, bottom: sea.bottom + 1 })
  if (landDesc) boxes.push({ left: landDesc.top[0][0], right: landDesc.top.at(-1)![0], top: Math.min(...landDesc.top.map(([, y]) => y)) - 1,
    bottom: Math.max(...landDesc.base.map(([, y]) => y)) + 1 })
  const x0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.left)))), x1 = Math.min(box.width, Math.ceil(Math.max(...boxes.map((b) => b.right))))
  const y0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.top)))), y1 = Math.min(box.landHeight, Math.ceil(Math.max(...boxes.map((b) => b.bottom))))
  if (x1 <= x0 || y1 <= y0) return null
  const formKey = layerKey('outside', world.keys.place, landBoxKey(box), shape.key)
  const seaKey = sea ? [sea.stops.map(([, c]) => colourKey(c)), colourKey(sea.shore), sea.glint && [Math.round(sea.glint.x * 4),
    Math.round(sea.glint.alpha * 64), sea.glint.sparks.length, colourKey(sea.glint.rgb)], colourKey(sea.horizon.rgb),
    sea.mirror && [colourKey(sea.mirror.rgb), Math.round(sea.mirror.cover * 32), Math.round((sea.mirror.rain ?? 0) * 16)], Math.round((sea.surf ?? 1) * 16)] : null
  const groundKey = landDesc && [colourKey(landDesc.tone), landDesc.stops.map(([at, c]) => [at.toFixed(5), colourKey(c)]), colourKey(landDesc.rim)]
  // C7: its trees sway in the wind and its sea's ripples run with it, in a strip of frames (the light canvas only).
  const moving = (out.some((item) => item.kind === 'tree') && (shine.sway ?? 0) > 0.005) || Boolean(sea && (sea.ripples.length || sea.glint))
  return {
    kind: 'outside', id: 'outside', surface: 'land', z: Z, bounds: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, key: formKey,
    items: out, tiers: tones, sea, shine, land: landDesc, receivers, haze: wallKms.map((km) => hazeAt(world, km)),
    accessories: look ? [] : wallKms.map((km, i) => shape.heaters.has(i) ? accessoryTones(world, km, seen) : null),
    ...(look?.own === undefined ? {} : { own: look.own }),
    ...(moving ? { animated: { mode: 'frames' as const, frames: SWAY_FRAMES } } : {}),
    light: { key: layerKey('outside:light', formKey, tones.map(tonesKey), shape.marks.map((m) => Math.round(m.km / KM_STEP)),
      glyphAtmosphereKey(out.flatMap((i) => i.kind === 'mark' ? [i.glyph] : [])), Math.round(world.light.across * 64),
      [facesKey(shine), Math.round(shine.night * 64), Math.round(shine.direct * 64), Math.round(shine.cast.dx * 32), Math.round(shine.cast.alpha * 64),
        Math.round(shine.cast.length * 16), Math.round((shine.cast.toward ?? 0) * 32), Math.round((shine.cast.run ?? 0) * 16),
        Math.round(shine.windows * 64), Math.round(shine.lean * 100), Math.round((shine.sway ?? 0) * 200)], seaKey,
      sea && Math.round((sea.drift ?? 0) * 4), groundKey, look?.key ?? [receiverLightKey(world), wallKms.map(km => Math.round(hazeAt(world, km) * 255)), seen]),
    blend: 'source-over', tint: tones[0]?.wall ?? [0.2, 0.2, 0.25] },
  }
}
