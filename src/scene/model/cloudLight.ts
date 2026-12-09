import { seeded } from '../../data/landmarks/hash'
import { coinOf } from '../../world/air'
import { MOON_RGB } from '../../world/light'
import { cloudLight, layerMeanTransmission, SKY_CLOUD_DEPTH_SCALE } from '../../world/lightCloud'
import { smoothstep } from '../../world/ridgeLighting'
import { sunLight } from '../../world/sceneLight'
import type { CloudLayer, CloudLevel, WorldState } from '../../world/types'
import { cloudHazeFade } from './cloudDust'
import { coversOf, stopAt, veilOf } from './skyColour'
import type { SkyGeom } from './skyGeom'
import { gradeSky } from './skyTone'
import { mixRgb, rgbOf } from './tone'
import type { RGB, SceneBox } from './types'

/*
 * The light on a cloud and its tones at its place on the sky: shared by the field's sheets and its sprites (towers).
 * Pure: the world, the box and where the cloud stands.
 */
export const WHITE: RGB = [1, 1, 1]
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** How much a layer's banks hold (their body's alpha, and how far their shade and lit sides go): low cloud is thick. */
export const THICK: Record<CloudLevel, number> = { low: 1, mid: 0.8, high: 0.42 }
/** The grey of a thick deck's underside by day, and of a deck that rains. */
export const DECK_GREY: RGB = [0.5, 0.55, 0.61]
export const RAIN_GREY: RGB = [0.29, 0.34, 0.39]

/** Where the light that reaches a layer comes from (sky px), its colour and strength, and how much is direct sun. */
/** `above`: the share of the light the layers above let through (as an expected value: a bank is in a gap or not, `litOf`). */
export interface CloudLight { x: number; y: number; rgb: RGB; strength: number; sun: boolean; under: number; above: number
  /** The sun's disc as the eye sees it through the cloud (1 − its veil): what lights a bank's edge from behind. */
  seen: number }

/**
 * The light on one layer: the sun while it is up, its strength after the cloud above the layer (a low bank under an
 * overcast of mid cloud is lit by the sky alone); after sunset and before sunrise the afterglow from under the horizon,
 * which the higher layers keep longest (`litUnderside`, the world's; or, given the height `km` it is lit at, as long as that
 * stands over Earth's shadow, `sunsetLit`); by night the moon by its phase and height.
 */
export function lightOn(world: WorldState, box: SceneBox, geom: SkyGeom, layer: CloudLayer, km?: number): CloudLight | null {
  const { sun, moon } = world.bodies
  const covers = coversOf(world)
  const upper = world.cloudField?.field.layers.filter(({ lattice }) =>
    layer.level !== 'high' && (lattice === 'high' || (layer.level === 'low' && lattice === 'mid')))
  const above = upper?.reduce((beam, cloud) =>
    beam * layerMeanTransmission(cloud.cover, cloud.kappa * cloud.meanVKm * SKY_CLOUD_DEPTH_SCALE), 1)
    ?? cloudLight({ low: 0, mid: layer.level === 'low' ? covers.mid : 0, high: layer.level === 'high' ? 0 : covers.high },
      undefined, SKY_CLOUD_DEPTH_SCALE).clear
  const aerosol = world.air
  if (sun.altitude > -0.5) {
    const up = smoothstep(-0.5, 2, sun.altitude)
    const rgb = mixRgb(sunLight(Math.max(0, sun.altitude), aerosol).rgb, WHITE, 0.25 + 0.45 * smoothstep(6, 40, sun.altitude))
    return { x: geom.left + sun.x * geom.s, y: box.landTop + sun.y, rgb, strength: up * (1 - 0.7 * coinOf(world.air)), above, sun: true,
      under: layer.litUnderside, seen: 1 - veilOf(world) }
  }
  const after = world.light.afterglow
  const under = km === undefined ? layer.litUnderside : sunsetLit(sun.altitude, km)
  if (after && under > 0.02) {
    return { x: geom.left + after.x * geom.s, y: geom.horizon + 60, rgb: after.rgb, strength: under, above, sun: false, under, seen: 0 }
  }
  if (moon.up && world.night.dark > 0.1 && moon.illumination > 0.05) {
    return { x: geom.left + moon.x * geom.s, y: box.landTop + moon.y, rgb: MOON_RGB,
      strength: 0.55 * moon.illumination * smoothstep(0, 12, moon.altitude) * world.night.dark, above, sun: false, under: 0, seen: 0 }
  }
  return null
}

const EARTH_KM = 6371
/**
 * How far below the horizon the sun stands (deg) when a point `km` up falls into Earth's shadow: the geometric dip
 * √(2h/R), the air's refraction (~0.5°) carrying the beam a little further round, the screening lowest kilometre of air
 * taking it out sooner, and its scattered last light (×1.3). Low cumulus (1–2 km) goes grey a few minutes after sunset,
 * altocumulus (4 km) after ~15, cirrus (9 km) after ~25 — at ~1°, ~3° and ~4.5° below.
 */
export const shadowDip = (km: number) => 0.5 + 1.3 * Math.sqrt(2 * Math.max(0, km - 0.7) / EARTH_KM) * 180 / Math.PI

/** How much of the last sun a point `km` up still has after sunset (1 lit … 0 in Earth's shadow); 1 while the sun is up. */
export const sunsetLit = (altitude: number, km: number) => smoothstep(-0.8, 0, shadowDip(km) + Math.min(0, altitude))

/** The copy of a band x (every `period`) nearest `ref`. */
export const nearest = (x: number, ref: number, period: number) => x + Math.round((ref - x) / period) * period

/** Wraps an x into the band `0…period`. */
export const wrap = (x: number, period: number) => ((x % period) + period) % period

/**
 * The tones of a bank at its place on the sky: its body in the sky's own light (whiter by day, the sky's horizon grey by
 * night), darker as the cover closes and darkest where it rains; its shade side; its lit side by the layer's light.
 */
export type Tones = { body: RGB; shade: RGB; behind: RGB; fade: number }
/** The tones of a world, by what they depend on (rounded to what shows): many banks share a row of the sky. */
const toneMemo = new WeakMap<WorldState, Map<string, Tones>>()

export function tonesAt(world: WorldState, box: SceneBox, stops: [number, RGB][], level: CloudLevel, y0: number, union: number, rainWeight: number,
  km0: number): Tones {
  // The sky behind changes slowly down the sky, the haze slowly with distance: 4 px rows, 5 % steps of distance.
  const y = Math.round(y0 / 4) * 4
  const km = Math.exp(Math.round(Math.log(Math.max(0.1, km0)) / 0.05) * 0.05)
  const key = `${box.skyHeight}:${box.landTop}:${level}:${y}:${union.toFixed(3)}:${rainWeight}:${km.toFixed(3)}`
  let memo = toneMemo.get(world)
  if (!memo) toneMemo.set(world, (memo = new Map()))
  const hit = memo.get(key)
  if (hit) return hit
  const tones = tonesOf(world, box, stops, level, y, union, rainWeight, km)
  memo.set(key, tones)
  return tones
}

function tonesOf(world: WorldState, box: SceneBox, stops: [number, RGB][], level: CloudLevel, y: number, union: number, rainWeight: number,
  km: number): Tones {
  const behind = stopAt(stops, clamp01(y / Math.max(1, box.skyHeight)))
  const { palette } = world.light
  const thick = THICK[level]
  const day = smoothstep(-8, 3, world.bodies.sun.altitude)
  // Fair-weather cloud is whiter than the sky behind it; as the sky closes the cloud is the sky, its base a grey that
  // deepens where it rains.
  const fair = mixRgb(behind, [0.95, 0.96, 0.98], 0.55 + 0.3 * thick)
  const closed = mixRgb(mixRgb(behind, DECK_GREY, 0.3 * thick), mixRgb(behind, RAIN_GREY, 0.55 * thick), rainWeight)
  const dayBody = mixRgb(fair, closed, smoothstep(0.35, 0.95, union))
  const nightSky = gradeSky(world, mixRgb(rgbOf(palette.mid), rgbOf(palette.horizon), 0.6))
  const nightBody = mixRgb(behind, nightSky, 0.55 * thick)
  const near = mixRgb(nightBody, dayBody, day)
  const nearShade = mixRgb(near, day > 0.5 ? [0.3, 0.34, 0.45] : [0.03, 0.04, 0.1], (0.22 + 0.18 * union) * thick)
  // The residual air fades a far bank toward the sky. Explicit dust extinction is applied to its alpha.
  const fade = 0.85 * cloudHazeFade(world, km)
  return { body: mixRgb(near, behind, fade), shade: mixRgb(nearShade, behind, fade), behind, fade }
}

/** How far round the sun its light comes through a bank's thin edges (px): the aureole's reach (`SUN_R` 9 × 3.2). */
const BEHIND_REACH = 29

/**
 * The light's side of a bank: toward the source, its strength, a silver edge near the sun (forward scattering).
 * C9 (defect 2): a bank standing in front of the sun is lit from behind along the very line the eye sees the disc by, so
 * its thin edges toward the sun glow (the silver lining) as the disc shows through the cloud (`seen`; its square root, as the
 * veil counts the bank itself, whose edge is lit before its own cloud takes the light), whatever the layers above make of
 * its light from above (`through`). The aureole lies over it (`bodies.aureole`).
 */
export function litOf(light: CloudLight | null, cx: number, cy: number, w: number, h: number, thick: number, seed: number) {
  if (!light || light.strength < 0.02) return { toward: null, litA: 0, silver: 0, backlit: 0, through: 0, front: 0 }
  // The layers above are broken: a bank stands in one of their gaps (fully lit) or under them (in their shade), as often as
  // their cover says (seeded by the bank, so the same banks stay lit).
  const through = seeded(seed ^ 0x9e3779b9)() < light.above ? 1 : 0.12
  const strength = light.strength * through
  const dx = light.x - cx, dy = light.y - cy
  const d = Math.hypot(dx, dy) || 1
  const gap = Math.max(0, d - w / 2)
  const near = light.sun ? Math.exp(-gap / 70) : 0
  // The sun behind the bank's outline (an ellipse w × h round its middle) or within the aureole's reach of it.
  const outside = Math.max(0, Math.hypot(dx / (w / 2), dy / Math.max(1, h / 2)) - 1) * Math.min(w / 2, Math.max(1, h / 2))
  const front = light.sun ? light.strength * Math.sqrt(light.seen) * Math.exp(-outside / BEHIND_REACH) : 0
  return {
    toward: [dx / d, dy / d] as const,
    litA: strength * (0.55 + 0.3 * thick),
    silver: Math.max(0.9 * near * strength * (1 - 0.4 * thick), 0.9 * front),
    // A thick bank right in front of the sun is seen from its shadowed side.
    backlit: light.sun ? Math.exp(-gap / 110) * strength * thick : 0,
    through,
    front: Math.min(1, front),
  }
}
