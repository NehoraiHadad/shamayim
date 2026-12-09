import type { LayerOf, Pt } from '../../../model/types'
import type { Ctx2D } from '../base/hand'
import { rng } from '../base/core'

/*
 * Where land in front hides the water (the model's `shore` 0 along a band's near edge), the edge is that land's brow, not
 * the water's: the land stands before the water, so its own crest cuts the surface. Drawn as the water's own straight
 * polygon edge, the hill in front read as a wedge of water with nothing in front of it. The brow is taken out of the water
 * (`destination-out`, so the land under it shows): the hill's slow swell along it and the scrub and stones standing on its
 * crest against the water. Pure: the band and its seed.
 */

type Band = LayerOf<'water'>['bands'][number]
/** A brow's look: its swell (px, of its wavelength px), the bumps on it (px between, their least and most height), and how
 *  far past the band's foot its cut runs down. */
export interface BrowHand { swell: number; wave: number; apart: readonly [number, number]; high: readonly [number, number]; round: number }

/** The runs of a band's near edge that are land in front, as points (left to right), above the picture's own bottom. */
export function browRuns(band: Band): Pt[][] {
  const near = band.points.slice(band.far.length).slice().sort((a, b) => a[0] - b[0]), shore = band.shore
  if (!shore || near.length < 2) return []
  // `shore` runs along the near edge in the points' order (right to left); sorted, read it back the same way.
  const order = band.points.slice(band.far.length)
  const hidden = (p: Pt) => {
    const i = order.indexOf(p)
    return (shore[i] ?? 1) < 0.5
  }
  const edge = band.bottom - 0.4, runs: Pt[][] = []
  let run: Pt[] = []
  for (const p of near) {
    if (hidden(p) && p[1] < edge) run.push(p)
    else {
      if (run.length > 1) runs.push(run)
      run = []
    }
  }
  if (run.length > 1) runs.push(run)
  return runs
}

/** The brow's line over a run (px), sampled every `step` px: the edge raised by its swell and its bumps. */
export function browLine(run: readonly Pt[], hand: BrowHand, seed: number, step = 0.5): Pt[] {
  const r = rng(seed), x0 = run[0][0], x1 = run[run.length - 1][0], out: Pt[] = []
  const bumps: [number, number, number][] = []
  for (let x = x0 + r() * hand.apart[1]; x < x1; x += hand.apart[0] + r() * (hand.apart[1] - hand.apart[0])) {
    const h = hand.high[0] + r() * (hand.high[1] - hand.high[0])
    bumps.push([x, h, h * (0.9 + 0.9 * r()) * hand.round])
  }
  let k = 0
  const yAt = (x: number) => {
    while (k < run.length - 2 && run[k + 1][0] < x) k++
    const [ax, ay] = run[k], [bx, by] = run[k + 1]
    return bx === ax ? ay : ay + ((by - ay) * (x - ax)) / (bx - ax)
  }
  for (let x = x0; x <= x1 + 1e-6; x += step) {
    // The swell: a slow wave of the hill's own form, never below the model's edge (the land stands only higher).
    const swell = hand.swell * (0.5 + 0.5 * Math.sin((x * 2 * Math.PI) / hand.wave + seed) * Math.sin((x * Math.PI) / (1.7 * hand.wave) + 0.3 * seed))
    let bump = 0
    for (const [bx, h, w] of bumps) {
      const d = (x - bx) / w
      if (d > -1 && d < 1) bump = Math.max(bump, h * Math.sqrt(1 - d * d))
    }
    // Eased in at the run's ends, where the land in front gives way to the water's own shore.
    const end = Math.min(1, (x - x0) / 3, (x1 - x) / 3)
    out.push([x, yAt(x) - end * (swell + bump)])
  }
  return out
}

/** Takes the brow out of the water (the land beneath shows): its line, closed a little under the band's edge. */
export function cutBrows(ctx: Ctx2D, band: Band, hand: BrowHand, seed: number): Pt[][] {
  const lines = browRuns(band).map((run, i) => browLine(run, hand, seed + 97 * i))
  if (!lines.length) return lines
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = '#000'
  ctx.beginPath()
  for (const line of lines) {
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    const [lx] = line[line.length - 1], [fx] = line[0]
    ctx.lineTo(lx, band.bottom + 2)
    ctx.lineTo(fx, band.bottom + 2)
    ctx.closePath()
  }
  ctx.fill()
  ctx.restore()
  return lines
}
