import type { LayerOf } from '../../../model/types'
import { css, mix, type Ctx2D } from '../base/hand'

/** Look. How much of the rain's own opacity is laid over the deck by default (the rest of its body is left to the falling
 *  streaks and the far haze; a hand that prints its clouds may lay less, to keep its ink), and how far the rain's light stands from the deck's body toward its lit side: the light under a deck, which the
 *  rain scatters, is that of its base and of its gaps together. */
const LAID = 0.45, LIGHT = 0.15

/**
 * The rain falling on the eye, between it and the deck it rains out of (`desc.rain`, per row): over the deck and over the
 * sky and the higher layers its gaps show, so that a gap in a rain deck is a paler patch in the rain's grey, not a clear
 * glowing hole, and the deck's own contrast falls as the slant through the rain grows. Pure: the desc.
 */
export function paintRainVeil(ctx: Ctx2D, desc: LayerOf<'cloudSheet'>, laid = LAID): void {
  const { rain, xs, ys } = desc
  if (!rain?.some((v) => v > 0.004)) return
  const top = ys[0], bottom = ys[ys.length - 1], span = bottom - top
  if (!(span > 0)) return
  const haze = mix(desc.body, desc.lit, LIGHT)
  const gradient = ctx.createLinearGradient(0, top, 0, bottom)
  for (let row = 0; row < ys.length; row++) gradient.addColorStop((ys[row] - top) / span, css(haze, laid * (rain[row] ?? 0)))
  ctx.save()
  ctx.fillStyle = gradient
  ctx.fillRect(xs[0], top, xs[xs.length - 1] - xs[0], span)
  ctx.restore()
}
