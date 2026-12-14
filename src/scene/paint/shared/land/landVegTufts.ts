import { plantInk, TUFT_TONE_STRIDE } from '../../../model/canopyTones'
import type { PlantWind } from '../../../model/landWind'
import type { CanopyVegetation } from '../../../model/types'
import { TONE } from '../../../model/vegSample'
import { plantVisible } from '../../../model/plantVisibility'
import type { ReceiverBrush, ReceiverInk } from './receiverBrush'
import { TUFT_CROWN_BEND, tuftBend } from './landVegPose'
import { h01 } from './vegInk'

/** A tuft's glyph height (of its radius). */
const TUFT_HIGH = 0.9
/** The least share of its glyph's height a tuft keeps, and the least blade (px) drawn. */
export interface TuftStand { least: number; blade: number }
const TRUE_STAND: TuftStand = { least: 0.25, blade: 0.9 }

/** Scattered scrub cushions (WorldCover 20) and grass tufts (WorldCover 30), clearly readable at 375 px. */
export function paintVegTufts(brush: ReceiverBrush, veg: CanopyVegetation, wind?: PlantWind, time = 0, ink?: Uint8Array, shadeInk?: Uint8Array,
  stand = TRUE_STAND): void {
  const { tufts, tuftMeta, tones, seed } = veg
  const count = tufts.length / 4
  if (!count || !tones.length) return
  for (let i = 0; i < count; i++) {
    const o = i * 4, x = tufts[o], y = tufts[o + 1], r = tufts[o + 2], alpha = tufts[o + 3]
    if (!plantVisible(alpha)) continue
    const kind = tuftMeta[i * 2], index = tuftMeta[i * 2 + 1]
    const highlight = kind === 1 ? TONE.GRASS_LIT : TONE.SHRUB_LIT
    const offset = i * TUFT_TONE_STRIDE
    const rgb: ReceiverInk = [ink ? plantInk(ink, offset) : tones[index] ?? tones[0], shadeInk && plantInk(shadeInk, offset)]
    const lit: ReceiverInk = [ink ? plantInk(ink, offset + 3) : tones[highlight] ?? rgb[0], shadeInk && plantInk(shadeInk, offset + 3)]

    const bend = tuftBend(seed, x, y, kind, r, alpha, wind, time)
    const crownX = x + bend * TUFT_CROWN_BEND
    // How far its glyph stands up (of its drawn height): a far drift's stand is as low as its true height there.
    const rise = veg.tuftRise?.[i], k = rise === undefined ? 1 : Math.min(1, Math.max(stand.least, rise / (TUFT_HIGH * r)))
    const ry = (v: number, least: number) => Math.max(least * k, r * v * k)

    // Grounded soft shadow under each tuft (its contact with the ground), proportional to tuft visibility so faded tufts
    // disappear cleanly.
    let ctx = brush.path()
    ctx.ellipse(x + r * 0.14, y + r * 0.24 * k, r * 1.05, Math.max(0.30, r * 0.28 * k), 0, 0, Math.PI * 2)
    brush.fill([[0, 0, 0]], 0.26 * alpha)

    if (kind === 1) {
      // Grass / steppe tuft: low organic tussock mound + soft short curved blades (illustrated hand, never stiff sticks).
      const lean = (h01(seed, x, y, 23) - 0.5) * r * 0.55
      const dx = (h01(seed, x, y, 31) - 0.5) * r * 0.75
      ctx = brush.path()
      ctx.ellipse(x, y - r * 0.06 * k, r * 1.05, ry(0.48, 0.42), 0, 0, Math.PI * 2)
      ctx.moveTo(crownX + dx + r * 0.72, y - r * 0.18 * k)
      ctx.ellipse(crownX + dx, y - r * 0.18 * k, r * 0.72, ry(0.40, 0.36), 0, 0, Math.PI * 2)
      brush.fill(rgb, alpha * 0.88)

      ctx = brush.path()
      ctx.ellipse(crownX - r * 0.22, y - r * 0.26 * k, r * 0.56, ry(0.30, 0.28), 0, 0, Math.PI * 2)
      brush.fill(lit, alpha * 0.58)

      // Its blades only where they stand a px and more.
      if (k * r * 0.84 >= stand.blade) {
        ctx = brush.path()
        ctx.moveTo(x - r * 0.35, y - r * 0.1 * k); ctx.quadraticCurveTo(x - r * 0.65 + bend * 0.35, y - r * 0.55 * k, x - r * 0.82 + lean + bend, y - r * 0.72 * k)
        ctx.moveTo(x + r * 0.05, y - r * 0.12 * k); ctx.quadraticCurveTo(x + lean * 0.5 + bend * 0.35, y - r * 0.58 * k, x + lean * 0.9 + bend, y - r * 0.84 * k)
        ctx.moveTo(x + r * 0.40, y - r * 0.08 * k); ctx.quadraticCurveTo(x + r * 0.68 + bend * 0.35, y - r * 0.48 * k, x + r * 0.80 + lean + bend, y - r * 0.64 * k)
        brush.stroke(lit, alpha * 0.72, Math.max(0.45, r * 0.26))
      }
    } else {
      // Scrub cushion: 2-lobe organic garrigue bush + lighter upper-left crown dab.
      const dx = (h01(seed, x, y, 29) - 0.5) * r * 0.78
      ctx = brush.path()
      ctx.ellipse(x, y - r * 0.12 * k, r * 1.16, ry(0.68, 0), 0, 0, Math.PI * 2)
      ctx.moveTo(crownX + dx + r * 0.78, y - r * 0.34 * k)
      ctx.ellipse(crownX + dx, y - r * 0.34 * k, r * 0.78, ry(0.54, 0), 0, 0, Math.PI * 2)
      brush.fill(rgb, alpha * 0.94)

      ctx = brush.path()
      ctx.ellipse(crownX - r * 0.26, y - r * 0.38 * k, r * 0.58, ry(0.36, 0), 0, 0, Math.PI * 2)
      brush.fill(lit, alpha * 0.62)
    }
  }
}
