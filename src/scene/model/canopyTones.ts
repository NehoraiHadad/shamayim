import { encodedByte } from './displayByte'
import { byteKey } from './keys'
import { albedoLinear, shadeLinearRgb, SNOW_ALBEDO_LIN } from './landRadiance'
import { fieldSample, shadowBeam, skyLight, vegetationField } from './planeField'
import { plantVisible } from './plantVisibility'
import { TONE } from './vegSample'
import type { LayerOf, Pt, RGB } from './types'

export interface CanopyTones { trees: Uint8Array; tufts: Uint8Array }
export const TREE_TONE_STRIDE = 9
export const TUFT_TONE_STRIDE = 6

export function plantInk(bytes: Uint8Array, offset: number): RGB {
  return [bytes[offset] / 255, bytes[offset + 1] / 255, bytes[offset + 2] / 255]
}

/** How much of the lying snow's cover a plant's part takes: a crown's body, its underside, its lit top, a low tuft. */
const SNOW_CROWN = 0.5, SNOW_UNDER = 0.2, SNOW_TOP = 0.8, SNOW_TUFT = 0.75
/** Px over which the snow line's edge fades (as the ground's does). */
const SNOW_EDGE = 3

/** The share of the snow cover at a place (box px): over the plane's ragged snow line, the ground's cover. */
function snowOn(snow: { edge: readonly Pt[]; cover: number } | null): (x: number, y: number) => number {
  if (!snow || snow.edge.length < 2) return () => 0
  const { edge, cover } = snow
  return (x, y) => {
    let k = 1
    while (k < edge.length - 1 && edge[k][0] < x) k++
    const [x0, y0] = edge[k - 1], [x1, y1] = edge[k], t = x1 === x0 ? 0 : Math.min(1, Math.max(0, (x - x0) / (x1 - x0)))
    const line = y0 + (y1 - y0) * t
    return cover * Math.min(1, Math.max(0, (line + SNOW_EDGE - y) / (2 * SNOW_EDGE)))
  }
}

/** A plant's linear albedo under a share of snow. */
const snowed = (rgb: readonly number[], s: number): RGB =>
  [rgb[0] + (SNOW_ALBEDO_LIN[0] - rgb[0]) * s, rgb[1] + (SNOW_ALBEDO_LIN[1] - rgb[1]) * s, rgb[2] + (SNOW_ALBEDO_LIN[2] - rgb[2]) * s]

export function canopyTones(plane: LayerOf<'plane'>, paired: boolean) {
  const veg = plane.vegetation, field = plane.light.litField
  const diffuse = shadowBeam(field)
  const palette = veg.tones.map((rgb) => albedoLinear(rgb, 1))
  const sample = vegetationField(field, plane.outline, plane.bounds)
  const light = fieldSample(), rgb: [number, number, number] = [0, 0, 0], sky: [number, number, number] = [0, 0, 0]
  const allocate = (): CanopyTones => ({
    trees: new Uint8Array(veg.trees.length / 6 * TREE_TONE_STRIDE),
    tufts: new Uint8Array(veg.tufts.length / 4 * TUFT_TONE_STRIDE),
  })
  const tones = allocate()
  const shaded = paired ? allocate() : undefined
  // Lying snow on the plants where the plane lies under it: on a tree's crown and its lit top, more on the low tufts.
  const snowAt = snowOn(field.snow ?? null)
  let snow = 0
  const write = (dest: Uint8Array, o: number, index: number, beam: RGB) => {
    const own = palette[index] ?? palette[0]
    shadeLinearRgb(snow ? snowed(own, snow) : own, beam, field.eMoon, skyLight(field, light.glow, sky),
      light.sVis, light.mVis, light.vSky, field.yHorizon, light.haze, field.hazeLin, rgb)
    dest[o] = encodedByte(rgb[0]); dest[o + 1] = encodedByte(rgb[1]); dest[o + 2] = encodedByte(rgb[2])
  }
  const tone = (part: keyof CanopyTones, o: number, index: number) => {
    write(tones[part], o, index, field.eSun)
    if (shaded) {
      if (light.sVis) write(shaded[part], o, index, diffuse)
      else {
        shaded[part][o] = tones[part][o]
        shaded[part][o + 1] = tones[part][o + 1]
        shaded[part][o + 2] = tones[part][o + 2]
      }
    }
  }
  if (palette.length) {
    for (let i = 0; i < veg.trees.length; i += 6) {
      const m = i / 2, kind = veg.treeMeta[m], o = m * 3
      if (!plantVisible((veg.treeMeta[m + 2] ?? 255) / 255)) continue
      sample(veg.trees[i], veg.trees[i + 1], light)
      const lying = snowAt(veg.trees[i], veg.trees[i + 1])
      snow = SNOW_CROWN * lying
      tone('trees', o, veg.treeMeta[m + 1])
      if (kind === 3) {
        snow = 0
        tone('trees', o + 3, TONE.TRUNK)
        snow = SNOW_TUFT * lying
        tone('trees', o + 6, TONE.GRASS_LIT)
      } else {
        snow = SNOW_UNDER * lying
        if (kind === 0 || veg.trees[i + 2] >= 0.85) tone('trees', o + 3, TONE.PINE_UNDER)
        snow = SNOW_TOP * lying
        if (veg.trees[i + 2] >= 0.85) tone('trees', o + 6, TONE.PINE_LIT)
      }
      snow = 0
    }
    for (let i = 0; i < veg.tufts.length; i += 4) {
      if (!plantVisible(veg.tufts[i + 3])) continue
      const m = i / 2, o = m * 3
      sample(veg.tufts[i], veg.tufts[i + 1], light)
      snow = SNOW_TUFT * snowAt(veg.tufts[i], veg.tufts[i + 1])
      tone('tufts', o, veg.tuftMeta[m + 1])
      tone('tufts', o + 3, veg.tuftMeta[m] === 1 ? TONE.GRASS_LIT : TONE.SHRUB_LIT)
      snow = 0
    }
  }
  const keyed = (ink: CanopyTones) => ({ ...ink, key: byteKey(ink.trees) + '.' + byteKey(ink.tufts) })
  const hasShade = shaded && (shaded.trees.some((byte, i) => byte !== tones.trees[i])
    || shaded.tufts.some((byte, i) => byte !== tones.tufts[i]))
  return { tones: keyed(tones), shadedTones: hasShade ? keyed(shaded) : undefined }
}
