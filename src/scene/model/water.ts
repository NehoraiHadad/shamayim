//# allFunctionsCalledOnLoad
import { waterLayer } from '../../data/water/glint'
import { hashId, seeded } from '../../data/landmarks/hash'
import { SCENE_W } from '../../world/sceneBox'
import { smoothstep } from '../../world/ridgeLighting'
import type { WorldState } from '../../world/types'
import { colourKey, landBoxKey, layerKey } from './keys'
import { aerialFor, hazeOf, toneAt } from './landVeil'
import { skyAt } from './sky'
import { mixLight, mixRgb, rgbOf } from './tone'
import type { Box, GlintPath, LayerOf, RGB, SceneBox, Streak, WaterBand } from './types'
import { angleAt, clamp01, cloudMirror, edgeAt, glintColour, lerp, median, shapeOf, surfaceOf, surfOf } from './waterSurface'

type WaterName = 'far' | 'near'

/** Draw order on the land surface: far water lies on the far land (under its towns), near water over the near plane. */
const Z: Record<WaterName, number> = { far: 15, near: 35 }
/** The water's strip (C7): six frames at six a second, a one-second loop of ripples and sparks. */
export const WATER_FRAMES = { count: 6, fps: 6 }
/** The water's own colour where it sends back no sky: deep, a little green-blue (scaled by the light of the hour). */
const DEEP: RGB = [0.06, 0.17, 0.21]
/** A salt lake's own colour: the Dead Sea's milky turquoise (its brine scatters the light back). */
const MILKY: RGB = [0.3, 0.6, 0.58]
/** The salt lakes by name. */
const SALT = new Set(['ים המלח'])

/**
 * The share of light still water reflects at a grazing angle `depressionDeg` below the horizon (Schlick's Fresnel term for
 * water, 2 % straight down): ~90 % a degree under the horizon, ~40 % at ten degrees. So far water is a mirror of the
 * sky at the horizon, and water nearer the eye shows more of its own dark.
 */
export function fresnel(depressionDeg: number): number {
  const cos = Math.sin(Math.max(0.05, depressionDeg) * Math.PI / 180)
  return 0.02 + 0.98 * (1 - cos) ** 5
}

const hits = (clear: readonly Box[], x: number, y: number, w: number, h: number) =>
  clear.some((b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y)

/**
 * Ripples the one wind raises on a span (the world's `water.ripples`): calm water keeps a few long glassy bands, a breeze
 * breaks it into many short ripples, gathered in patches with slicks between; shorter and fainter toward the far edge
 * (perspective). Some facets tilt toward the eye and mirror the low sky (light), the rest away and mirror the higher sky
 * (dark): mostly light on calm water, as many dark as light in a breeze. Kept out of the clear zones.
 */
function ruffleOf(world: WorldState, index: number, box: SceneBox, clear: readonly Box[]) {
  const w = clamp01(world.wind.ms / 9)
  const pool = world.water.ripples[index] ?? []
  const sx = box.width / SCENE_W
  const count = Math.round(pool.length * 4.5 / lerp(14, 4.5, w))
  const gate = lerp(0.55, 0.42, w), litShare = lerp(0.75, 0.5, w), base = lerp(10, 2.4, w)
  const lit: Streak[] = [], shade: Streak[] = []
  for (let i = 0; i < Math.min(count, pool.length); i++) {
    const r = pool[i]
    if (r.gate < gate) continue
    const len = base * (0.35 + 0.65 * r.v) * (0.6 + 0.8 * r.length) * sx
    const streak = { x: r.x * sx - len / 2, y: r.y, w: len, alpha: lerp(0.3, 0.4, w) * (0.45 + 0.55 * r.v) * (0.6 + 0.4 * r.strength) }
    if (hits(clear, streak.x, r.y - 0.3, len, 0.6)) continue
    ;(r.side < litShare ? lit : shade).push(streak)
  }
  return { lit, shade }
}

/**
 * Open water's tone at a row of the screen `y` and a distance `km`, by C3's own rule for the surface (`waterOnPlane`):
 * the sky mirrored at the angle the row is seen below eye level (the facets' tilt by the one wind added), by Fresnel over
 * the water's own dark, then the air at that distance. No far shore to mirror (the open sea, out to its horizon: C5b).
 */
export function openWaterTone(world: WorldState, box: SceneBox): (y: number, km: number) => RGB {
  const { light, night } = world
  const sky = skyAt(world, box)
  const aerial = aerialFor(world, hazeOf(world))
  const body = mixRgb(mixRgb(rgbOf(light.palette.ridgeNear), DEEP, 0.55 * (1 - night.dark)), [0, 0, 0], 0.15)
  const tilt = Math.atan(Math.sqrt(0.003 + 0.00512 * world.wind.ms)) * 180 / Math.PI
  return (y, km) => {
    const dep = Math.max(0.1, -angleAt(world, y))
    return aerial(mixLight(body, sky(dep + 1.6 * tilt), fresnel(dep + tilt)), km)
  }
}

/**
 * The water of one plane (stage C3), from the world's spans (`data/water/`: each body at its true bearing and distance)
 * and its light, for every place alike:
 * - **surface**: still water mirrors the sky at the angle it is seen below the horizon (`fresnel`): the far edge the sky
 *   at the horizon, nearer the eye more of the higher sky and of the water's own dark; then the air at that distance
 *   (`aerialFor`, the land's own rule), so far water fades into the haze with the land round it;
 * - **rim**: a fine light line along the far edge (the horizon or the far shore mirrored at grazing angle);
 * - **ruffle** by the one wind (`ruffleOf`);
 * - **glint**: the light's path only where the world puts it (`water.glints`: the sun or moon over the span, above the land
 *   in its direction, strength by the wave slopes the wind raises), widening toward the eye, wider in more wind.
 */
export function waterOnPlane(world: WorldState, box: SceneBox, name: WaterName, clear: readonly Box[]): LayerOf<'water'> | null {
  const { water, light, night } = world
  const sx = box.width / SCENE_W
  const spans = water.spans.map((span, index) => ({ span, index })).filter(({ span }) => waterLayer(span) === name)
  if (!spans.length) return null

  const sky = skyAt(world, box)
  const haze = hazeOf(world)
  const aerial = aerialFor(world, haze)
  const dark = night.dark
  // The water's own dark, lit by the hour: deep blue-green by day, near the night land's own dark by night.
  const bodyOf = (own: RGB) => mixRgb(mixRgb(rgbOf(light.palette.ridgeNear), own, 0.55 * (1 - dark)), [0, 0, 0], 0.15)
  // The brine's milky light is the day's: it scatters back only what light falls on it.
  const body = bodyOf(DEEP), milky = bodyOf(MILKY.map((v) => v * (0.3 + 0.7 * clamp01(light.direct))) as unknown as RGB)
  // Calm water mirrors the land over its far shore; ripples break the image up and mix in the higher sky.
  const still = lerp(0.85, 0.35, clamp01(world.wind.ms / 6))
  // Waves tilt the facets (Cox–Munk: slope variance 0.003 + 0.00512 × wind): on the whole the surface mirrors the sky
  // higher than the flat mirror would, by about the facets' own tilt (bluer and darker in more wind).
  const tilt = Math.atan(Math.sqrt(0.003 + 0.00512 * world.wind.ms)) * 180 / Math.PI
  const surface = surfaceOf(world)
  const land = surface.land
  // The surface at a row: seen that far below eye level and that far away. C9 (defect 7): the land it mirrors is seen
  // along the eye → water → shore path, whose air is the land's own distance in all: the land's tone takes only the air
  // between the water and the shore, the row's air is laid on after (it was the land's whole air twice over, so a far shore
  // and its mirror image came out one pale tone, and the water barely parted from the ridge behind it at a low sun).
  const surfaceAt = (y: number, own = body, salt = 0) => {
    const dep = Math.max(0.1, -angleAt(world, y))
    const km = surface.kmAt(y)
    const landTone = toneAt(world, Math.max(0, land.km - km), haze)
    const mirrored = mixRgb(sky(dep + 1.6 * tilt), landTone, still * smoothstep(dep - 0.2, dep + 0.2, land.angle))
    // Brine sends back more of its own light than the sea: the mirror is less, the milky body more.
    return aerial(mixLight(own, mirrored, fresnel(dep + tilt) * (1 - 0.3 * salt)), km)
  }
  const bands: WaterBand[] = []
  const lit: Streak[] = [], shade: Streak[] = []
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (const { span, index } of spans) {
    const shape = shapeOf(span, box)
    const { far0 } = shape
    const salt = span.name && SALT.has(span.name) ? 1 : 0
    const stops = [0, 0.25, 0.5, 0.75, 1].map((t): [number, RGB] => [t, surfaceAt(lerp(shape.top, shape.bottom, t), salt ? milky : body, salt)])
    const rim = { rgb: aerial(mixRgb(sky(0.3), [1, 1, 1], 0.35 * (1 - dark)), far0.km),
      alpha: 0.3 * (1 - 0.55 * dark) * fresnel(Math.max(0.1, far0.dep)) }
    bands.push({ points: shape.points, far: shape.far, top: shape.top, bottom: shape.bottom, stops, rim, shore: shape.shore, ...(salt ? { salt } : {}) })
    const ruffle = ruffleOf(world, index, box, clear)
    const fadeAt = (y: number) => 1 - 0.9 * world.air.fade(surface.kmAt(y))
    for (const s of ruffle.lit) lit.push({ x: s.x, y: s.y, w: s.w, alpha: s.alpha * fadeAt(s.y) })
    for (const s of ruffle.shade) shade.push({ x: s.x, y: s.y, w: s.w, alpha: s.alpha * fadeAt(s.y) })
    left = Math.min(left, shape.xs[0]); right = Math.max(right, shape.xs.at(-1)!)
    top = Math.min(top, shape.top); bottom = Math.max(bottom, shape.bottom)
  }

  // The light's path, where the world puts it.
  const windiness = clamp01(world.wind.ms / 9)
  const slope = Math.sqrt(0.003 + 0.00512 * world.wind.ms)
  const glintRgb = glintColour(world, water.byMoon)
  const glints = water.glints.flatMap((glint): GlintPath[] => {
    const span = water.spans[glint.span]
    if (waterLayer(span) !== name) return []
    const shape = shapeOf(span, box)
    const x = glint.x * sx
    const [gTop, gBottom] = edgeAt(shape, x)
    const depth = Math.max(0.8, gBottom - gTop)
    const spread = 0.15 + 2.2 * slope
    // The share of facets is small, but each sends back the sun itself (or the moon): a few per cent already blaze.
    const alpha = 1 - Math.exp(-12 * glint.opacity)
    const random = seeded(hashId(`${world.place.id}:glint:${glint.span}`))
    const sparks: Streak[] = []
    const count = Math.round(depth * lerp(3, 8, windiness))
    for (let i = 0; i < count; i++) {
      const v = random(), a = random(), b = random(), c = random()
      const half = 0.5 + v * depth * spread
      // A rough normal spread across the path (sum of two uniforms), brighter near its middle.
      const across = (a + b - 1) * half * 1.6
      const w = lerp(2.6, 1, windiness) * (0.45 + v) * (0.6 + 0.6 * c)
      const y = gTop + 0.3 + v * (depth - 0.6)
      const sx0 = x + across - w / 2
      const strength = alpha * Math.exp(-((across / half) ** 2)) * (0.45 + 0.55 * c)
      if (strength < 0.03 || hits(clear, sx0, y - 0.3, w, 0.6)) continue
      if (sx0 + w < shape.xs[0] || sx0 > shape.xs.at(-1)!) continue
      sparks.push({ x: sx0, y, w, alpha: strength })
    }
    return [{ x, top: gTop, bottom: gTop + depth, spread, rgb: glintRgb, alpha, sparks }]
  })

  // Over one loop a ripple runs a little way downwind (the one wind's side), more in more wind.
  const drift = (Math.abs(world.wind.across) > 0.05 ? Math.sign(world.wind.across) : 0) * 2.4 * windiness * sx

  const x0 = Math.max(0, Math.floor(left - 2)), y0 = Math.max(0, Math.floor(top - 2))
  const bounds = { x: x0, y: y0, w: Math.max(1, Math.min(box.width, Math.ceil(right + 2)) - x0),
    h: Math.max(1, Math.min(box.landHeight, Math.ceil(bottom + 2)) - y0) }
  const bandStopsKey = bands.map((b) => b.stops.map(([, c]) => colourKey(c)))
  const mirror = cloudMirror(world)
  const surf = surfOf(world)
  const lightKey = layerKey('water.light', name, colourKey(mirror.rgb), Math.round(mirror.cover * 32), Math.round((mirror.rain ?? 0) * 16), Math.round(surf * 16), world.keys.terrain, world.keys.water, world.keys.light, world.keys.air,
    world.keys.ground, bandStopsKey, Math.round(world.wind.ms), Math.sign(Math.round(world.wind.across * 20)),
    world.keys.night, clear.map((b) => [b.x, b.y, b.w, b.h]), landBoxKey(box))
  return {
    kind: 'water', id: `water.${name}`, surface: 'land', z: Z[name], bounds,
    // All of the water is light (the sky it mirrors, the hour's glint, the wind's ripples): its form is only its
    // place, so a scrub frame repaints the light canvas alone (§1d).
    key: layerKey('water', name, world.keys.terrain, landBoxKey(box)),
    light: { key: lightKey, blend: 'source-over', tint: bands[0].stops[0][1] },
    bands, ruffle: { light: aerial(mixRgb(sky(0.2), [1, 1, 1], 0.18 * (1 - dark)), median(spans.map(({ span }) => span.distanceKm))),
      dark: mixRgb(sky(25), body, 0.5), lit, shade, drift },
    // C7: the ripples run with the wind and the glint's sparks come and go, in a strip of frames (the light canvas only).
    ...(lit.length + shade.length + glints.length ? { animated: { mode: 'frames' as const, frames: WATER_FRAMES } } : {}),
    glints, clear, mirror, surf,
  }
}

/** The water on both planes (C3): far water under the far towns, near water over the near plane. */
export function waterLayers(world: WorldState, box: SceneBox, clear: readonly Box[] = []): LayerOf<'water'>[] {
  return (['far', 'near'] as const).flatMap((name) => {
    const layer = waterOnPlane(world, box, name, clear)
    return layer ? [layer] : []
  })
}
