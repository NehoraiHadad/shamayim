import { smoothstep } from '../../../../domain/smoothstep'
import { TEXEL } from '../../../model/planeBands'
import { labOf, rgbOfLab } from '../../../model/tone'
import type { RGB } from '../../../model/types'
import { fractal } from '../../shared/base/core'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import { traceFacets } from '../kit/contour'
import type { Tier } from '../kit/lines'
import { kept } from '../kit/kept'
import { frameOf } from './pots'

/*
 * The ground's own patchwork: two more blocks cut over every plane's colour block, a paler dry one (sun-bleached grass,
 * bare soil, scree) and a darker lush one (scrub, a damp hollow), in broad drifts laid in the land's perspective: wide and
 * flat under the eye, small and thin toward the crest, as a printer cuts the ground of a near hill into a few flat inks so
 * no field of it is empty. Each takes its block's own ink a step off (`patchInk`), so it darkens with the hour and the
 * shade. No light in their shapes: they stand still while the hour is dragged, and are kept.
 */

/** How far toward the crest the land lies (perspective: distance against the depth on the picture); the drifts' scale on the land. */
const NEAR = 0.22, ACROSS = 1 / 52, ALONG = 3.2
/** Where each patch is cut in its noise (the dry over, the lush under), and how much of a tier's plane they take. */
const DRY = 0.6, LUSH = 0.37
const TIERS: Readonly<Record<Tier, boolean>> = { near: true, far: false, back: false }
/** The patches' steps from their block's ink (Oklab value, a, b) and how strongly they print over it. */
export const PATCH = {
  dry: { by: 0.05, a: 0.004, b: 0.022 },
  lush: { by: -0.055, a: -0.02, b: 0.006 },
  alpha: 0.7,
} as const
const SEED = 8821

/** The dry and lush patches of a plane, or none. */
export interface Patches { dry: Path2D; lush: Path2D }

const held = kept<Patches | null>(6)

export function patchesOf(t: PlaneTexelCtx, tier: Tier, key: string, seed: number): Patches | null {
  if (!TIERS[tier]) return null
  const { x, y, w, h } = t.bounds
  return held([key, x, y, w, h].join('|'), () => cut(t, tier, seed))
}

function cut(t: PlaneTexelCtx, tier: Tier, seed: number): Patches {
  const { wPx: cols, hPx: rows, bounds, crestY, footY } = t, dry = new Float32Array(cols * rows), lush = new Float32Array(cols * rows)
  // The far plane's land is farther: its drifts are smaller on the picture.
  const across = ACROSS * (tier === 'near' ? 1 : 2.2), along = ALONG * (tier === 'near' ? 1 : 1.6)
  for (let j = 0, n = 0; j < rows; j++) for (let i = 0; i < cols; i++, n++) {
    const px = bounds.x + (i + 0.5) * TEXEL, py = bounds.y + (j + 0.5) * TEXEL
    const u = Math.min(1, Math.max(0, (py - crestY[i]) / Math.max(1, footY[i] - crestY[i]))), far = 1 / (u + NEAR)
    const gx = px * far * across, gz = far * along
    dry[n] = fractal(SEED + seed, gx, gz, 1, 1, 3) * smoothstep(-0.02, 0.08, u)
    lush[n] = 1 - fractal(SEED + seed + 7, gx + 31.7, gz + 5.3, 1, 1, 3)
    lush[n] *= smoothstep(-0.02, 0.08, u)
  }
  const traced = (at: Float32Array, level: number) => {
    const path = new Path2D()
    traceFacets(path, { cols, rows, at }, level, frameOf(t), 5, 1.2)
    return path
  }
  return { dry: traced(dry, DRY), lush: traced(lush, 1 - LUSH) }
}

/** A patch's ink from its block's: a step of value and hue, less of the hue as the light goes. */
export function patchInk(rgb: RGB, { by, a, b }: { by: number; a: number; b: number }): RGB {
  const lab = labOf(rgb), day = smoothstep(0.22, 0.5, lab.l), k = Math.min(1, Math.max(0.35, lab.l / 0.7))
  // A green turn only where the ground is green already: a desert's lush patch is its stone a step darker.
  const leaf = a < 0 ? Math.min(1, Math.max(0, (0.012 - lab.a) / 0.03)) : 1
  return rgbOfLab({ l: Math.min(0.97, Math.max(0, lab.l + by * k)), a: lab.a + a * day * leaf, b: lab.b + b * day })
}
