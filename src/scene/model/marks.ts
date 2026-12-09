//# allFunctionsCalledOnLoad
import { smoothstep } from '../../world/ridgeLighting'
import type { WorldState } from '../../world/types'
import { landBoxKey, layerKey } from './keys'
import { glyphAtmosphereKey } from './landmarkAtmosphere'
import { faceLight } from '../../world/livingLight'
import type { Box, GlyphDesc, LayerOf, SceneBox, Shine } from './types'
import { farNeighbourMarks } from './farNeighbourMarks'
import { glyphGeometryKey } from './markDescriptor'
import type { DrawnMass } from './markOcclusion'
import type { HomeRoofline } from './neighbourPlacement'
import { PLAIN_LIGHT, type StyleLight } from './styleLight'
import { landIrradiance, LOW_LOBE, lowSkyLean } from './landIrradiance'

/** Far and plain marks lie over the far towns and under the near ridge. The portrait lies over the near ridge and its water. */
const Z = { far: 17, near: 40 }
/** The trees' sway (C7): four frames at two a second, a two-second rock about the lean. */
export const SWAY_FRAMES = { count: 4, fps: 2 }

export { tonesAt } from './markTones'

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** The direct light a lit face takes: the sun's share, the moon's at under half (its light is faint and colourless). */
export const directK = (world: WorldState) => clamp01(world.light.shares.sun + 0.45 * world.light.shares.moon)

/**
 * The share of a cast shadow's run that comes toward the eye (0–1): the light ahead, behind what it falls on, throws it
 * forward; a light from the side or behind the eye throws none toward it.
 */
export function towardOf(dir: WorldState['light']['dir']): number {
  const flat = Math.hypot(dir.across, dir.ahead)
  return flat > 1e-3 ? clamp01(dir.ahead / flat) : 0
}

/** A shadow's whole run on level ground per unit of the height that casts it (the light's cotangent), held to the cast's longest. */
export const runOf = (altitude: number) => Math.min(2.5, 1 / Math.tan(Math.max(3, altitude) * Math.PI / 180))

/**
 * Where a place's walls are faced in its own limestone (0–1): the Judean hills and the Dead Sea's western shore, where the
 * stone facing is the custom and Jerusalem's bylaw. By where the place stands, so it holds at every hour.
 */
export function stoneOf({ lat, lon }: { lat: number; lon: number }): number {
  return smoothstep(31.1, 31.3, lat) * (1 - smoothstep(31.9, 32.05, lat)) * smoothstep(34.92, 35.0, lon) * (1 - smoothstep(35.45, 35.52, lon))
}

/** The sky's warm sun-side lean (`Shine.glow`), where it is: the sun low or just set, to a side of the view. */
function glowOf(world: WorldState): Pick<Shine, 'glow'> {
  const irr = landIrradiance(world), k = lowSkyLean(irr.sunAlt, clamp01(world.light.diffuse)) / LOW_LOBE
  const flat = Math.hypot(irr.sunDir.across, irr.sunDir.ahead), across = flat > 1e-3 ? irr.sunDir.across / flat : 0
  if (k < 0.02 || Math.abs(across) < 0.05) return {}
  const ratio = irr.eGlowVec.map((g, i) => g / Math.max(1e-6, irr.eSkyVec[i])), y = 0.2126 * ratio[0] + 0.7152 * ratio[1] + 0.0722 * ratio[2]
  const tint = ratio.map((r) => Math.round(r / Math.max(1e-6, y) * 64) / 64) as unknown as [number, number, number]
  return { glow: { across: Math.round(across * 32) / 32, k: Math.round(k * 32) / 32, tint } }
}

/**
 * The light the glyphs share: dark, direct light, each face's share of it by its normal (`faces`), cast shadow away from
 * the light, lit windows, aviation lights, lean.
 */
export function shineOf(world: WorldState): Shine {
  const { light, night, wind } = world
  const direct = clamp01(light.direct)
  const on = smoothstep(0, 0.12, night.litShare) * (0.3 + 0.7 * smoothstep(0.05, 0.6, night.dark))
  const aviationStrength = Math.max(smoothstep(0, 0.04, night.litShare), smoothstep(0.2, 0.4, night.dark))
  const moonK = light.direct > 0 ? (light.shares.sun + 0.4 * light.shares.moon) / light.direct : 1
  return {
    night: night.dark,
    direct,
    faces: faceLight(light.dir, directK(world)),
    // The low sun's glint in the glass of the faces turned to it (strongest a little over the horizon, none at noon).
    glint: clamp01(light.shares.sun * 1.4) * (1 - smoothstep(6, 22, light.altitude)) * smoothstep(-1, 1.5, light.altitude),
    ...glowOf(world),
    cast: { dx: light.shadow.dx, length: Math.min(2.5, light.shadow.length),
      alpha: 0.55 * direct * (1 - light.shadow.softness) * moonK, toward: towardOf(light.dir), run: runOf(light.altitude) },
    stone: stoneOf(world.place),
    // `litShare` is how lit the evening is (1 from 17 to 23 h); about two windows in five are lit then.
    windows: 0.4 * night.litShare * on,
    aviationStrength,
    lean: Math.max(-0.22, Math.min(0.22, wind.across * Math.min(1, wind.ms / 14) * 0.22)),
    // C7: the gusts rock the crowns about their lean, from a breeze up (the gust over the mean wind adds to it).
    sway: wind.ms < 2.5 ? 0 : Math.min(0.09, 0.012 * wind.ms + 0.006 * Math.max(0, wind.gustMs - wind.ms)),
  }
}

/**
 * A glyph's box with the longest cast shadow it can have on either side and its lamps' halos (px): independent of the
 * light, so a scrub never resizes the layer (a resize repaints it whole).
 */
function reachOf(g: GlyphDesc) {
  const half = g.w / 2 + 2
  const top = g.base - g.h * g.scale - 4
  const cast = Math.min(15, 2.5 * g.h * g.scale * 0.6 + 1)
  return { left: g.x - half - cast, right: g.x + half + cast, top,
    bottom: g.base + (g.ground ? Math.max(...g.ground) + 8 : 2) }
}

function boundsOf(boxes: { left: number; right: number; top: number; bottom: number }[], box: SceneBox): Box | null {
  if (!boxes.length) return null
  const x0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.left)))), x1 = Math.min(box.width, Math.ceil(Math.max(...boxes.map((b) => b.right))))
  const y0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.top)))), y1 = Math.min(box.landHeight, Math.ceil(Math.max(...boxes.map((b) => b.bottom))))
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

export const facesKey = (s: Shine) => [s.faces.front, s.faces.left, s.faces.right, s.faces.top, s.faces.rim, s.faces.across,
  s.glint ?? 0, ...(s.glow ? [s.glow.across, s.glow.k, ...s.glow.tint] : [])].map((v) => Math.round(v * 64))
  // Both marks and outside use this fragment. Include lamp strength at alpha-byte precision.
  .concat(Math.round(s.aviationStrength * 255))
const shineKey = (s: Shine) => [facesKey(s), Math.round(s.night * 64), Math.round(s.direct * 64), Math.round(s.cast.dx * 32), Math.round(s.cast.length * 16),
  Math.round(s.cast.alpha * 64), Math.round(s.windows * 64), Math.round(s.lean * 100), Math.round((s.sway ?? 0) * 200)]

/**
 * The glyphs and the landmarks on the far ridge and the plain (stage C4), as one layer in the one world light
 * (`marks.far`): their shapes follow from the place and the box; every colour, side and shadow is light (a layer all of
 * light, repainted alone while scrubbing over an empty form, as the far towns). The place's own marks stand among its
 * mass, in the outside view's layer (`outside.ts`, C5).
 */
export function marksLayers(world: WorldState, box: SceneBox, towns: LayerOf<'farCities'> | null = null,
  home: HomeRoofline | null = null, clear: readonly Box[] = [], foreground: readonly DrawnMass[] = [],
  light: StyleLight = PLAIN_LIGHT): LayerOf<'marks'>[] {
  const shine = shineOf(world)
  const formKey = (id: string) => layerKey(id, world.keys.marks, world.keys.place, landBoxKey(box), glyphs.map(glyphGeometryKey))
  const glyphs = farNeighbourMarks(world, box, towns, home, clear, foreground, light)
  const bounds = boundsOf(glyphs.map(reachOf), box)
  if (!bounds) return []
  return [{ kind: 'marks', id: 'marks.far', surface: 'land', z: Z.far, bounds, key: formKey('marks.far'), glyphs, shine,
    light: { key: layerKey('marks.far:light', formKey('marks.far'), glyphAtmosphereKey(glyphs),
      Math.round(world.light.across * 64), shineKey(shine)),
      blend: 'source-over', tint: glyphs[0].tones.wall } }]
}
