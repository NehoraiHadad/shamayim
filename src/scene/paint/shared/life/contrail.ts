import { smoothstep } from '../../../../domain/smoothstep'
import { trailAt, type LaidPuff } from '../../../model/contrailMotion'
import type { LayerOf, Pt } from '../../../model/types'
import { css, type Ctx2D } from '../base/hand'

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** One piece of the ribbon in one colour and width: a line, or a curve through `via` (a puff) between two midpoints. */
function piece(ctx: Ctx2D, from: Pt, via: Pt | null, to: Pt, width: number, colour: string) {
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(from[0], from[1])
  if (via) ctx.quadraticCurveTo(via[0], via[1], to[0], to[1])
  else ctx.lineTo(to[0], to[1])
  ctx.stroke()
}

/**
 * A soft ribbon composed at the supplied phase. Each emission keeps its own deterministic width variation. The trail is its
 * plane's path on the dome (`model/contrail.ts`), which bows over the panorama: drawn as a smooth curve through its puffs
 * (a quadratic through each puff between the midpoints of its two runs), never a chain of kinked chords.
 */
export function paintContrail(ctx: Ctx2D, layer: LayerOf<'contrail'>, phase: number, still: boolean, dpr: number) {
  const puffs = trailAt(layer, phase, still)
  if (puffs.length < 2) return
  const { bounds, rgb, shade } = layer
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.lineCap = 'butt'
  const n = puffs.length - 1
  // Pieces: the first run's start to its middle, a curve round each inner puff, the last run's middle to its end.
  for (let i = 0; i <= n; i++) {
    const at = puffs[i]
    const from = i === 0 ? at.point : mid(puffs[i - 1].point, at.point)
    const to = i === n ? at.point : mid(at.point, puffs[i + 1].point)
    if (from === to) continue
    // The style of the runs this piece spans, as the runs between two puffs were drawn.
    const near: LaidPuff[] = [puffs[Math.max(0, i - 1)], at, puffs[Math.min(n, i + 1)]]
    const alpha = (near[0].alpha + 2 * at.alpha + near[2].alpha) / 4
    if (alpha < 0.001) continue
    const width = (near[0].width + 2 * at.width + near[2].width) / 4
    const pad = 1.55 * width + 1
    const xs = [from[0], at.point[0], to[0]], ys = [from[1], at.point[1], to[1]]
    if (Math.max(...xs) < -pad || Math.min(...xs) > bounds.w + pad || Math.max(...ys) < -pad || Math.min(...ys) > bounds.h + pad) continue
    const lump = 0.9 + 0.2 * (((at.seed ?? near[0].seed ?? 0) >>> 0) % 1000) / 1000
    const via = i === 0 || i === n ? null : at.point
    const down = width * 0.3
    const veil = smoothstep(2.4, 2.6, width)
    if (veil > 0) piece(ctx, from, via, to, width * 2.8 * lump, css(rgb, alpha * 0.08 * veil))
    piece(ctx, [from[0], from[1] + down], via && [via[0], via[1] + down], [to[0], to[1] + down], width * 1.3 * lump, css(shade, alpha * 0.18))
    piece(ctx, from, via, to, width * 1.7 * lump, css(rgb, alpha * 0.22))
    piece(ctx, from, via, to, width * 1.1 * lump, css(rgb, alpha * 0.3))
    piece(ctx, from, via, to, width * 0.55 * lump, css(rgb, alpha * 0.45))
  }
  ctx.restore()
}
