import { smoothstep } from '../../../../domain/smoothstep'
import { labOf, rgbOfLab } from '../../../model/tone'
import type { RGB } from '../../../model/types'
import type { Tier } from '../kit/lines'

/*
 * The print's air between its planes: each plane's block is cut in its own flat ink, stepped from the next by distance as
 * a woodblock landscape stacks its ridges (Yoshida, Hasui): the near hill full and dark in its own colour, every plane
 * behind it a clear step paler and bluer, mixed toward the air's own colour (the haze at the horizon, `hazeLin`). The
 * model's haze is in every ink already; this is the hand's convention on top of it, so the planes never print as one tone.
 * By night the air is dark too and the step is mostly in hue, so the ridges still part. Pure.
 */

/**
 * How far a tier's ink is mixed toward the air (Oklab, a share), the step of value it takes after (a share of the gap
 * to the paper by day), its chroma against its own, and the step of value the near plane takes darker by day.
 */
const AIR: Readonly<Record<Tier, { mix: number; lift: number; chroma: number; deepen: number }>> = {
  near: { mix: 0, lift: 0, chroma: 1.35, deepen: -0.03 },
  far: { mix: 0.38, lift: 0.08, chroma: 0.8, deepen: 0 },
  back: { mix: 0.58, lift: 0.1, chroma: 0.65, deepen: 0 },
}
/** The air's values (Oklab) over which the steps are made in full (day) and none (night), and the share of the hue's turn kept by night. */
const DAY = [0.25, 0.55] as const, NIGHT_HUE = 0.15

/**
 * A plane's ink in its tier's air: `air` the haze's own colour (sRGB); `share`, how far it is its tier's (1) and not the
 * near plane's (0): a nearer ground of a far plane's stands between them.
 */
export function aired(rgb: RGB, tier: Tier, air: RGB, share = 1): RGB {
  const own = AIR[tier], near = AIR.near, part = Math.min(1, Math.max(0, share)), at = (k: 'mix' | 'lift' | 'chroma' | 'deepen') => near[k] + (own[k] - near[k]) * part
  const mix = at('mix'), lift = at('lift'), chroma = at('chroma'), deepen = at('deepen')
  if (!mix && !deepen && chroma === 1) return rgb
  // By night the value is the model's (a dark ridge on a dark sky); only the hue is the air's, so the planes still part.
  const lab = labOf(rgb), sky = labOf(air), day = dayOf(air), k = mix * day, hue = mix * (NIGHT_HUE + (1 - NIGHT_HUE) * day)
  const l = lab.l + (sky.l - lab.l) * k, a = lab.a * chroma + (sky.a - lab.a * chroma) * hue, b = lab.b * chroma + (sky.b - lab.b * chroma) * hue
  // A far plane is lifted toward the paper; the near one taken down, by day only (at night its ink is the night's).
  const up = lift * Math.max(0, 0.92 - l) * day, down = deepen * day * Math.min(1, l / 0.5)
  return rgbOfLab({ l: Math.min(0.97, Math.max(0, l + up + down)), a, b })
}

/** How much the air is a day's (its value): 0 by night … 1 by day. */
export const dayOf = (air: RGB) => smoothstep(DAY[0], DAY[1], labOf(air).l)
