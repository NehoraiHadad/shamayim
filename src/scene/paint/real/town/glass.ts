import type { RGB, Shine, Tones } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'

/*
 * A glass curtain wall by day in the real hand (photographs of Tel Aviv's and Ramat Gan's towers): a mirror of the sky
 * behind the eye, not a grey. Its upper floors take the higher, deeper sky, its middle the pale sky over the horizon, its
 * feet the town across the street; a few soft streaks of brighter cloud drift across it (each tower its own, by its
 * seed); and the edge turned to the sun burns a thin bright line down the shaft. All over the shaft's own tones (the
 * model's glass light), fading out with the day. Screen px. Pure: randomness only from the seed.
 */

/** The mirror's strengths: its high sky, its horizon, the town in its feet; where the horizon stands (of the height). */
const HIGH = .5, HORIZON = .42, TOWN = .4, AT = .55
/** The clouds in it: how many at most, their strength, their height (px, at most) and their width (of the shaft's). */
const CLOUDS = 4, CLOUD = .45, CLOUD_H = 2.4, CLOUD_W = [.5, 1.1] as const
/** The sunward edge: its width (px, at most, and of the shaft's) and strength. */
const EDGE_PX = .7, EDGE_SHARE = .1, EDGE = .85

const WHITE: RGB = [1, 1, 1]

/** The sky over a glass front between `x0` and `x1`, from `top` to `foot`; `w0`/`w1` the whole shaft's edges. */
export function glassSheen(ctx: Ctx2D, x0: number, x1: number, top: number, foot: number, w0: number, w1: number, seed: number,
  t: Pick<Tones, 'mist' | 'deep' | 'lit'>, s: Shine) {
  const day = 1 - s.night, h = foot - top, w = x1 - x0
  // Its form by the shaft alone; the day only its strength (the light never moves the geometry).
  if (h < 2 || w < .8) return
  const high = mix(t.mist, t.deep, .25), pale = mix(t.mist, WHITE, .3)
  const g = ctx.createLinearGradient(0, top, 0, foot)
  g.addColorStop(0, css(high, HIGH * day))
  g.addColorStop(AT * .6, css(pale, HORIZON * day * .4))
  g.addColorStop(AT, css(pale, HORIZON * day))
  g.addColorStop(AT + .08, css(t.deep, TOWN * day * .3))
  g.addColorStop(1, css(t.deep, TOWN * day))
  ctx.fillStyle = g
  ctx.fillRect(x0, top, w, h)
  // The clouds drifting over it, each a soft lens clipped to the front.
  const r = rng(seed * 23 + 9), n = Math.min(CLOUDS, Math.floor(h / 5))
  if (n > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0, top, w, h)
    ctx.clip()
    ctx.fillStyle = css(pale, CLOUD * day)
    for (let k = 0; k < n; k++) {
      const cy = top + h * (.08 + .45 * r()), ch = Math.min(CLOUD_H, h * .12) * (.6 + .4 * r())
      const cw = w * (CLOUD_W[0] + (CLOUD_W[1] - CLOUD_W[0]) * r()), cx = x0 + (w - cw) * r() * 1.2 - .1 * w
      ctx.beginPath()
      ctx.ellipse(cx + cw / 2, cy, cw / 2, ch / 2, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
  // The edges, each as far as it is turned to the sun.
  const ew = Math.min(EDGE_PX, (w1 - w0) * EDGE_SHARE), edge = mix(t.lit, WHITE, .4)
  for (const [x, lit] of [[w0, s.faces.left], [w1 - ew, s.faces.right]] as const) {
    ctx.fillStyle = css(edge, EDGE * Math.min(1, 1.6 * lit) * day)
    ctx.fillRect(x, top, ew, h)
  }
}
