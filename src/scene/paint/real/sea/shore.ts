import type { SeaDesc, Shine } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'
import { along, ribbon } from '../../shared/land/water'
import { crest } from './waves'

/*
 * The sea's shore, along the model's own coast: shallows the sand shows through, a wet edge where the ruled line stood, and
 * thin broken foam, all wider toward the eye. Seeded, of the model's shore tone.
 */

const none = () => 0

/** The shallows, on the water (the caller keeps them to it). */
export function layShallows(ctx: Ctx2D, s: SeaDesc): void {
  const at = along(s, 6)
  ctx.fillStyle = css(mix(s.stops[s.stops.length - 1][1], s.shore, 0.45), 0.2)
  for (const wide of [6.5, 3.6, 1.6]) ribbon(ctx, at, none, ({ near }) => 0.3 + wide * near)
}

/** The wet sand, the surf's unbroken line and the foam, over both. */
export function layShore(ctx: Ctx2D, s: SeaDesc, shine: Shine): void {
  const at = along(s, 1.7), light = (0.45 + 0.35 * Math.min(1, shine.direct)) * (1 - 0.45 * shine.night), foam = mix(s.shore, [1, 1, 1], 0.55 * (1 - shine.night))
  // The surf the wind raises: a calm sea's wash is a thin line, a gale's breakers wide broken foam.
  const surf = s.surf ?? 1, reach = 0.35 + 0.65 * surf
  // The sand the last wave wet: darker, a band up the beach, wider toward the eye.
  ctx.fillStyle = css(mix(mix(s.shore, s.stops[s.stops.length - 1][1], 0.55), [0, 0, 0], 0.2), 0.5 * light)
  ribbon(ctx, at, (p) => -0.3 - (0.8 + 2.6 * p.near) * (0.7 + 0.3 * Math.sin(p.x * 0.29)), (p) => 0.1 + 0.3 * p.near)
  // The surf's line where the water runs up: unbroken, bright.
  ctx.fillStyle = css(foam, (0.3 + 0.4 * surf) * light)
  ribbon(ctx, at, (p) => -0.15 - 0.2 * p.near, (p) => 0.2 + reach * (0.35 + 0.9 * p.near) * (0.75 + 0.25 * Math.sin(p.x * 0.53 + 1)))
  const r = rng(19)
  for (const [off, share, alpha] of [[0.6, 0.8, 0.9], [2.6, 0.45, 0.6], [5, 0.25, 0.4]] as const) {
    // The rows farther out break only in a stronger wind.
    if (surf < off / 8) continue
    ctx.fillStyle = css(foam, alpha * light * Math.min(1, 0.3 + surf))
    ctx.beginPath()
    for (const p of at) {
      const u = r(), v = r(), w = (1.2 + 3.4 * p.near) * (0.5 + v)
      if (u > share * (0.75 + 0.35 * Math.sin(p.x * 0.17 + p.y * 0.23 + off))) continue
      const out = off * (0.3 + p.near) + (v - 0.4) * 0.9 * p.near
      crest(ctx, p.x + p.nx * out - p.tx * w / 2, p.y + p.ny * out - p.ty * w / 2, w, 0.45 + 0.9 * p.near * (0.5 + u), p.tx, p.ty)
    }
    ctx.fill()
  }
}
