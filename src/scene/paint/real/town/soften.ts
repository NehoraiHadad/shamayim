import type { OutsideItem } from '../../../model/types'
import type { Ctx2D, PaintEnv } from '../../shared/base/hand'

/*
 * The town's edges as soft as the land it stands on. The land is laid in texels of 3 px, smoothed, so its own edges and
 * tones melt over a px or two; the bodies were cut at the device px, every wall a vector-sharp card over that ground.
 * Their pixels are spread once, as a lens would at their distance, by a small tent (four diagonal taps, summed): a
 * house of 4 px still reads as a house, its silhouette and its foot no longer a cut edge. Over the bodies' extent only
 * (the sea and the open ground beside the town keep their own paint), before the lamps (a lamp is a point of light, not
 * a surface). No `ctx.filter`: copied through a scratch, spread on another, laid back.
 */

/** The tap's reach (scene px): a sixth of a px, a third of a device px at 2×: softer than a cut, never blurred. */
const REACH = .15
/** The margin (scene px) round the bodies that the spread may reach. */
const PAD = 2

/** The bodies' extent (scene px), or null when the place has none. */
function extent(items: readonly OutsideItem[]) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const item of items) {
    if (item.kind === 'box') {
      x0 = Math.min(x0, item.x - item.w / 2); x1 = Math.max(x1, item.x + item.w / 2)
      y0 = Math.min(y0, item.top - 3); y1 = Math.max(y1, item.foot + 2)
    } else if (item.kind === 'tower') {
      x0 = Math.min(x0, item.x - item.w / 2); x1 = Math.max(x1, item.x + item.w / 2)
      y0 = Math.min(y0, item.base - item.h - 3); y1 = Math.max(y1, item.base + 2)
    }
  }
  return x0 < x1 ? { x0: x0 - PAD, x1: x1 + PAD, y0: y0 - PAD, y1: y1 + PAD } : null
}

/** Spreads the town's pixels painted so far on `ctx` by `REACH` (its bodies' extent). */
export function softenTown(ctx: Ctx2D, items: readonly OutsideItem[], env: PaintEnv): void {
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null
  const e = extent(items)
  if (!m || !e || !ctx.canvas) return
  const canvas = ctx.canvas as { width: number; height: number }
  const ox = Math.max(0, Math.floor(m.e + e.x0 * m.a)), oy = Math.max(0, Math.floor(m.f + e.y0 * m.d))
  const w = Math.min(canvas.width, Math.ceil(m.e + e.x1 * m.a)) - ox, h = Math.min(canvas.height, Math.ceil(m.f + e.y1 * m.d)) - oy
  if (w <= 0 || h <= 0) return
  const d = REACH * m.a, k = Math.ceil(d) + 1
  // The copy reaches `k` past the region on every side, so every tap inside it lands on paint (no seam at its edge).
  const sx = Math.max(0, ox - k), sy = Math.max(0, oy - k)
  const sw = Math.min(canvas.width, ox + w + k) - sx, sh = Math.min(canvas.height, oy + h + k) - sy
  const copy = env.canvas(sw, sh), spread = env.canvas(w, h)
  copy.ctx.save()
  copy.ctx.setTransform(1, 0, 0, 1, 0, 0)
  copy.ctx.globalCompositeOperation = 'copy'
  copy.ctx.drawImage(ctx.canvas as CanvasImageSource, sx, sy, sw, sh, 0, 0, sw, sh)
  copy.ctx.restore()
  // The four taps summed (premultiplied, a quarter each) on a scratch of the region alone, then laid back over it whole:
  // the town's own pixels are replaced by their spread, and a pass that lays none of the copy leaves them as they were.
  spread.ctx.save()
  spread.ctx.setTransform(1, 0, 0, 1, 0, 0)
  spread.ctx.clearRect(0, 0, w, h)
  spread.ctx.globalCompositeOperation = 'lighter'
  spread.ctx.globalAlpha = .25
  spread.ctx.imageSmoothingEnabled = true
  for (const [dx, dy] of [[-d, -d], [d, -d], [-d, d], [d, d]]) spread.ctx.drawImage(copy.canvas as CanvasImageSource, sx - ox + dx, sy - oy + dy)
  spread.ctx.restore()
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  ctx.rect(ox, oy, w, h)
  ctx.clip()
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(spread.canvas as CanvasImageSource, ox, oy)
  ctx.restore()
}
