import type { RGB } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'

/*
 * What stands on a flat roof in an Israeli town, too small to draw as things: the white drum of a water tank or a
 * heater's tank, the dark slant of its collector, the stair head's little box. At a few px wide each is a mark of a
 * fraction of a px, a pale or a dark tick on the roof line, so the line of roofs over the next row's walls is broken and
 * lived in, not a CG box's edge. The marks are the body's own (their own draw of its seed), never the light's; their
 * tones are the body's: its sky-lit roof, a little brighter, for the tank, its wall's deep for the collector, its front for the stair head.
 * Screen px. Pure.
 */

/** The least roof (px) that carries a mark, and a mark's spacing (px of roof to each). */
const LEAST = 2.4, EACH = 3.2

export interface ClutterTones { tank: RGB; panel: RGB; head: RGB }

export function roofClutter(ctx: Ctx2D, x: number, top: number, w: number, seed: number, tones: ClutterTones, detail: number) {
  if (w < LEAST || detail <= 0) return
  const r = rng(seed * 89 + 3)
  const n = Math.min(4, Math.floor(r() * (w / EACH + .8)))
  for (let i = 0; i < n; i++) {
    const at = x + .4 + r() * (w - 1.3), kind = r(), size = .7 + .5 * r()
    if (kind < .45) {
      // A water tank: a pale drum, its dark foot.
      ctx.fillStyle = css(tones.tank, detail)
      ctx.fillRect(at, top - .55 * size, .55 * size, .55 * size)
    } else if (kind < .8) {
      // A collector on its frame: a dark slant toward the sun's side, a pale tank at its head.
      ctx.fillStyle = css(tones.panel, .85 * detail)
      ctx.beginPath()
      ctx.moveTo(at, top); ctx.lineTo(at + .9 * size, top - .45 * size); ctx.lineTo(at + .9 * size, top)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = css(tones.tank, detail)
      ctx.fillRect(at + .7 * size, top - .75 * size, .45 * size, .3 * size)
    } else if (w > 4) {
      // The stair head: a little box of the wall's own plaster.
      ctx.fillStyle = css(tones.head, detail)
      ctx.fillRect(at, top - .9 * size, 1.1 * size, .9 * size + .1)
    }
  }
}

/** The clutter's tones from a body's own: its roof lifted (the tanks' white, as lit as the roof), its wall's deep, its front. */
export function clutterTones(roof: RGB, front: RGB, deep: RGB): ClutterTones {
  return { tank: roof.map((c) => Math.min(1, c * 1.18)) as unknown as RGB, panel: mix(deep, roof, .25), head: mix(front, roof, .3) }
}
