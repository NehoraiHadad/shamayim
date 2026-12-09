import type { OutsideItem, SeaDesc } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, outline, type Ctx2D } from '../../shared/base/hand'
import { paintPass } from '../../shared/base/paintPass'
import { litStand, type NightLight } from './nightTown'

/** How far above the water's far edge a light may stand and still lie on it, px. */
const SHORE = 14

/** Where the water's far edge lies at `x`; null off the sea. */
function farEdge({ points }: SeaDesc, x: number): number | null {
  let top: number | null = null
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[j], [bx, by] = points[i]
    if (ax <= x === bx <= x) continue
    const y = ay + (by - ay) * (x - ax) / (bx - ax)
    if (top === null || y < top) top = y
  }
  return top
}

/** A column's reach down the water (px: least, and more by its seed), the px between its dashes, its dashes' strength and its glow's. */
const REACH = [10, 26] as const, STEP = [0.8, 0.6] as const, DASH = 0.5, GLOW = 0.09

/**
 * The lit streets beyond the water and near it, drawn down it as a photograph of a night shore has them: under each a
 * long vertical column of broken level dashes, wider and sparser as they come toward the eye, swaying side to side as
 * the swell passes and shimmering over the strip's loop (`t` 0…1), over a faint glow of the same light.
 */
export function paintNightWater(ctx: Ctx2D, sea: SeaDesc, items: readonly OutsideItem[], light: NightLight, t: number): void {
  const near = items.flatMap((item) => {
    const stand = litStand(item), top = stand && farEdge(sea, stand.x)
    return top !== null && stand!.foot >= top - SHORE && stand!.foot <= top + 2 ? [{ ...stand!, top }] : []
  })
  if (!near.length) return
  paintPass(ctx, 'emission', () => {
    ctx.save()
    outline(ctx, sea.points)
    ctx.clip()
    ctx.globalCompositeOperation = 'lighter'
    for (const b of near) {
      const r = rng(b.seed ^ 0x3e5)
      if (r() < .15) continue
      const x = b.x + (r() - .5) * b.w, reach = REACH[0] + REACH[1] * r(), top = Math.max(b.top, b.foot), k = light.street * (.55 + .45 * r())
      const glow = ctx.createLinearGradient(0, top, 0, top + reach)
      glow.addColorStop(0, css(light.rgb, GLOW * k))
      glow.addColorStop(1, css(light.rgb, 0))
      ctx.fillStyle = glow
      ctx.fillRect(x - 1.2, top, 2.4, reach)
      for (let y = top + .2, n = 0; y < top + reach; y += STEP[0] + STEP[1] * r() * (1 + (y - top) / reach), n++) {
        const down = (y - top) / reach, fade = (1 - down) ** .8, w = .7 + 3.2 * down * (.4 + .6 * r())
        const on = .5 + .5 * Math.sin(2 * Math.PI * (t + r())), sway = 1.1 * down * Math.sin(y * .9 + 2 * Math.PI * t + b.seed)
        if (on < .2 && r() < .6) continue
        ctx.fillStyle = css(light.rgb, DASH * k * fade * (.35 + .65 * on))
        ctx.fillRect(x - w / 2 + sway, y, w, .5 + .25 * down)
      }
    }
    ctx.restore()
  })
}
