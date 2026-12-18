import { hashId, seeded } from '../../data/landmarks/hash'
import { smoothstep } from '../../world/ridgeLighting'
import type { WorldState, RainCell } from '../../world/types'
import { sceneStretch } from './cloudCells'
import { RAIN_GREY } from './cloudLight'
import type { SkyGeom } from './sky'
import { mixRgb } from './tone'
import type { FallingCloud, FallMark, Precip, Pt, RGB, SceneBox, ShaftDesc } from './types'
import { clamp01, WHITE } from './weatherShared'

/** A bank this high on the dome (deg) or higher rains round the eye (near rain); lower ones are far curtains. */
export const NEAR_ALT = 30

/** What falls, from which banks, with its intensity and opacity as the rate eases in. */
export interface PrecipState { precip: Precip; cells: RainCell[]; strength: number; slant: number; opacity: number }

export function precipOf(world: WorldState, precip: Precip = world.rain?.cells.length ? 'rain' : 'snow'): PrecipState | null {
  if (precip === 'rain' && world.rain?.cells.length) {
    const { cells, slant, rateMmH } = world.rain
    return { precip, cells, slant, strength: clamp01(0.15 + Math.sqrt(rateMmH) / 2.6), opacity: smoothstep(0, 0.2, rateMmH) }
  }
  if (precip === 'snow' && world.snowfall?.cells.length) {
    const { cells, slant, amount } = world.snowfall
    return { precip, cells, slant, strength: clamp01(0.2 + amount), opacity: smoothstep(0, 0.2, amount) }
  }
  return null
}

/** The copy of a band x (every `period`) nearest `ref`. */
export const nearest = (x: number, ref: number, period: number) => x + Math.round((ref - x) / period) * period

/** Whether a bank stands in the view (its nearest copy round the band overlaps the figure). */
export function inView(geom: SkyGeom, box: SceneBox, b: { x: number; w: number }) {
  const mid = geom.left + box.width / 2
  return Math.abs(nearest(b.x, mid, geom.period) - mid) < box.width / 2 + b.w * 0.3
}

/**
 * The slope a far curtain falls at on the screen (px across per px down): the wind's, on a sky drawn taller than it is
 * wide (`sceneStretch`). Without it a curtain lies along the horizon as a comb of slanted lines.
 */
export const farTilt = (world: WorldState, geom: SkyGeom, p: PrecipState) =>
  Math.tan(p.slant) / sceneStretch(geom, world.camera.pxPerDeg * geom.s)

/** The curtain under a far bank: from inside its base to the ground at the horizon, the foot carried downwind. */
export function shaftOf(world: WorldState, geom: SkyGeom, b: FallingCloud, p: PrecipState, horizonSky: RGB): ShaftDesc {
  const top = b.y - b.h * 0.2
  const bottom = geom.horizon + 2
  const lean = farTilt(world, geom, p) * (bottom - top) * (p.precip === 'snow' ? 0.6 : 1)
  const far = world.air.fade(b.distanceKm)
  // A rain curtain is the dark of the base it falls from (heavy shower rain is opaque to the light behind it), faded
  // only by the air between, as far land is.
  // By night it is a darker patch of the night sky.
  const rgb = p.precip === 'rain' ? mixRgb(mixRgb(mixRgb(RAIN_GREY, b.shade, 0.5), horizonSky, 0.05 + 0.2 * far),
    mixRgb(horizonSky, [0, 0, 0], 0.3), world.night.dark)
    // Falling snow is a pale haze of the base's own grey, barely lighter than the sky behind it: never a lit column.
    : mixRgb(mixRgb(b.body, WHITE, 0.12 * (1 - world.night.dark)), horizonSky, 0.5 + 0.4 * far)
  // A shower a few kilometres off is a grey wall, not a veil: nearness thickens it, the air between thins it. Snow falls
  // as a broad thin veil that runs from one bank's into the next.
  const alpha = Math.min(0.85, (p.precip === 'rain' ? 0.4 + 0.4 * p.strength : 0.12 + 0.18 * p.strength) * (1.4 - 0.9 * far)
    * b.alpha * p.opacity)
  return { id: b.id, x: b.x, top, bottom, w: b.w * (p.precip === 'snow' ? 1.25 : 0.62), lean, rgb, alpha, seed: b.seed }
}

/** The falling tile: rain streaks along the slant, or snow flakes, seeded, wrapping across the tile's edges. */
export function tileMarks(seed: string, p: PrecipState, w: number, h: number, near: boolean): FallMark[] {
  const r = seeded(hashId(seed))
  const area = w * h
  const count = Math.round((p.precip === 'rain' ? (near ? 14 : 22) : (near ? 9 : 20)) * area / 4096 * (0.45 + 0.55 * p.strength))
  return Array.from({ length: count }, () => {
    const x = r() * w, y = r() * h, v = r()
    return p.precip === 'rain'
      ? { x, y, len: (near ? 9 : 4.5) + (near ? 9 : 4) * v, r: 0, alpha: 0.45 + 0.55 * r() }
      // Flakes: most small and dim (farther off), a few large and bright (close by).
      : { x, y, len: 0, r: (near ? 0.5 : 0.4) + (near ? 1.5 : 0.4) * v ** 3, alpha: 0.3 + 0.7 * v ** 1.5 * (0.6 + 0.4 * r()) }
  })
}

/**
 * One depth of the rain round the eye. `len` scales the streaks (a far drop is short, a near one drawn out), `keep` is the
 * share of the tile's marks kept (few drops pass close by), `speed` the fall against the middle depth's (the far veil
 * slides slower across the eye than the near streaks: the depth), `light` how much the streak lifts off the sky behind,
 * `areas` how many offset copies of the tile fill the screen, `z` its order inside the rain (far behind, near in front).
 */
export interface FallPlane {
  suffix: string; tile: [number, number]; near: boolean; len: number; keep: number
  speed: number; alpha: number; light: number; areas: number; z: number
}

export const RAIN_PLANES: readonly FallPlane[] = [
  { suffix: '.deep', tile: [48, 72], near: false, len: 1, keep: 1, speed: 0.5, alpha: 0.7, light: 0.6, areas: 2, z: 0 },
  { suffix: '', tile: [64, 96], near: true, len: 1, keep: 1, speed: 1, alpha: 0.75, light: 1, areas: 2, z: 0.001 },
  { suffix: '.close', tile: [96, 192], near: true, len: 2.2, keep: 0.3, speed: 1.6, alpha: 0.9, light: 1.15, areas: 1, z: 0.002 },
]

export const SNOW_PLANE: FallPlane =
  { suffix: '', tile: [160, 208], near: true, len: 1, keep: 1, speed: 1, alpha: 0.58, light: 1, areas: 4, z: 0 }

/** A depth's marks: the tile's own, the share it keeps, its streaks drawn out to its distance. */
export function planeMarks(seed: string, p: PrecipState, w: number, h: number, plane: FallPlane): FallMark[] {
  const marks = tileMarks(seed, p, w, h, plane.near)
  const kept = plane.keep >= 1 ? marks : marks.filter((_, i) => (i * plane.keep) % 1 < plane.keep - 1e-9)
  return plane.len === 1 ? kept : kept.map((m) => ({ ...m, len: m.len * plane.len }))
}

/** A column (or curtain) as a polygon: `w` wide at `top`, the same width at `bottom`, its foot `lean` px downwind. */
export const column = (x: number, top: number, bottom: number, w: number, lean: number): Pt[] =>
  [[x - w / 2, top], [x + w / 2, top], [x + w / 2 + lean, bottom], [x - w / 2 + lean, bottom]]
