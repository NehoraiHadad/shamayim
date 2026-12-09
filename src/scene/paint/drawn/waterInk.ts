import type { LayerOf, RGB } from '../../model/types'
import { rng } from '../shared/base/core'
import { css, mix, outline, type Ctx2D } from '../shared/base/hand'
import { carve, type P } from './kit/carve'
import { skied, valued } from './kit/palette'

/** How much deeper the ink is at the near edge, and how far a wave cut's value goes from it. */
const WIPED = 0.06, WAVE = 0.055
/** The first wave's place and the px to the next, each gap wider by a share; the cuts' strength. */
const FIRST = 1.2, GAP = 1.3, WIDER = 1.16, STRONG = 0.7
/** A cut's points along its length. */
const ALONG = [0, 0.14, 0.28, 0.43, 0.57, 0.71, 0.86, 1]

/** The blocks a body is printed in, how much lighter each is toward the far edge (Oklab value), the bokashi's depth and strength. */
const BLOCKS = 4, STEP = 0.03, WIPE = 0.45, WIPE_STRENGTH = 0.6

/**
 * A body of water: flat blocks of ink stepping lighter toward the far edge, the far one wiped to `far` (the low sky and
 * the clouds it mirrors: bokashi), with long level wave cuts, closer far off.
 */
export function layWater(ctx: Ctx2D, { points, stops, top, bottom }: LayerOf<'water'>['bands'][number], seed: number, far?: RGB): void {
  const xs = points.map(([x]) => x), x0 = Math.min(...xs), x1 = Math.max(...xs), deep = Math.max(1, bottom - top)
  ctx.save()
  outline(ctx, points)
  ctx.clip()
  for (let k = 0; k < BLOCKS; k++) {
    const u = (k / BLOCKS) ** 1.4, y0 = top + u * deep
    const ink = skied(valued(inkAt(stops, u + 0.5 / BLOCKS), STEP * (BLOCKS - 1 - k) - WIPED * (k === BLOCKS - 1 ? 1 : 0)))
    ctx.beginPath()
    ctx.moveTo(x0 - 1, bottom + 1)
    for (let x = x0 - 1; x <= x1 + 6; x += 6) ctx.lineTo(x, k ? y0 + (0.25 + 0.8 * u) * Math.sin(x * 0.06 + k * 1.9) : top - 1)
    ctx.lineTo(x1 + 6, bottom + 1)
    ctx.closePath()
    ctx.fillStyle = css(ink)
    ctx.fill()
  }
  if (far) {
    const wipe = ctx.createLinearGradient(0, top, 0, top + deep * WIPE)
    wipe.addColorStop(0, css(far, WIPE_STRENGTH))
    wipe.addColorStop(1, css(far, 0))
    ctx.fillStyle = wipe
    ctx.fillRect(x0, top - 1, x1 - x0, deep * WIPE + 1)
  }
  for (let y = top + FIRST, gap = GAP, n = 0; y < bottom; y += gap, gap *= WIDER, n++) {
    const r = rng(seed + n * 31), u = (y - top) / Math.max(1, bottom - top), ink = inkAt(stops, u)
    for (const [by, share] of [[-WAVE, 0.65], [WAVE, 0.35]] as const) {
      ctx.beginPath()
      for (let x = x0 - 40 * r(); x < x1;) {
        const long = (10 + 46 * r()) * (0.5 + u)
        if (r() < share) carve(ctx, ALONG.map((k): P => [x + k * long, y + (by > 0 ? gap / 2 : 0) + (0.2 + 0.5 * u) * Math.sin(k * long * 0.5 + n)]), 0.4 + 0.55 * u, n, 0.9)
        x += long * (1.1 + r())
      }
      ctx.fillStyle = css(skied(valued(ink, by), by < 0 ? -0.5 : 0.2), STRONG)
      ctx.fill()
    }
  }
  ctx.restore()
}

function inkAt(stops: readonly (readonly [number, RGB])[], u: number): RGB {
  let n = 1
  while (n < stops.length - 1 && stops[n][0] < u) n++
  const [t0, a] = stops[n - 1], [t1, b] = stops[n] ?? stops[n - 1]
  return mix(a, b, t1 > t0 ? Math.min(1, Math.max(0, (u - t0) / (t1 - t0))) : 0)
}
