import { TEXEL } from '../../../model/planeBands'
import type { LayerOf } from '../../../model/types'
import { displace, rng, sample, tube } from '../../shared/base/core'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import type { ReceiverBrush } from '../../shared/land/receiverBrush'
import { carve, type P } from '../kit/carve'
import { CUT_LINE } from '../kit/lines'
import { columnAt } from './pots'
import { SHADE } from './shadeBlock'
import { stepped, type GroundInk, type InkAt } from './groundInk'

/* The hand's marks on the ground: the gullies, terraces and fields the model gives as clean cuts, and the graver's cuts along the slope. */

/** A clean cut's value from the ground's. */
const CUT = -0.24, SEED = 5501
/** A terrace's cut (px wide), how strongly it prints, its lit lip's step of value. */
const TERRACE = { wide: 0.75, alpha: 0.85, lip: 0.07 } as const

export function groundLines(brush: ReceiverBrush, desc: LayerOf<'plane'>, inkAt: InkAt): void {
  const cut = ([x, y]: readonly [number, number]) => stepped(inkAt(x, y), CUT)

  desc.gullies.forEach((gully, i) => {
    const line = displace(sample(gully.points, false, 5), 1.1, 0.3, 2, desc.grain.seed + i * 13)
    if (line.length < 2) return
    const path = brush.path()
    tube(line, gully.w * 0.6, gully.w * 0.1, false).forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)))
    path.closePath()
    brush.fill(cut(line[line.length >> 1]), gully.alpha * 1.1)
  })
  // A terrace is a contour cut: its wall's shadow under the step, a carved line along the slope, and the lit lip over it.
  desc.terraces.forEach((run, i) => {
    if (run.length < 2) return
    const at = run[run.length >> 1]
    carve(brush.path(), run.map(([x, y]): P => [x, y + 0.5]), TERRACE.wide, SEED + 17 * i, 0.5)
    brush.fill(cut(at), TERRACE.alpha)
    carve(brush.path(), run.map(([x, y]): P => [x, y - 0.4]), TERRACE.wide * 0.7, SEED + 17 * i + 5, 0.6)
    brush.fill(stepped(inkAt(at[0], at[1]), TERRACE.lip), TERRACE.alpha * 0.8)
  })
}

/** A field's edge (px), how much darker than the ground, how strong; the numbers a field takes in the desc. */
const FIELD = { wide: 0.6, dark: -0.12, alpha: 0.7, stride: 9 } as const

/** The fields the model gives, each inside a thin carved edge. */
export function groundFields(brush: ReceiverBrush, fields: Float32Array, inkAt: InkAt): void {
  for (let o = 0; o + FIELD.stride <= fields.length; o += FIELD.stride) {
    const at = [0, 1, 2, 3, 0].map((k): P => [fields[o + k * 2], fields[o + k * 2 + 1]])
    carve(brush.path(), at, FIELD.wide, SEED + o, 0)
    brush.fill(stepped(inkAt((at[0][0] + at[2][0]) / 2, (at[0][1] + at[2][1]) / 2), FIELD.dark), FIELD.alpha * fields[o + 8])
  }
}

/** Hatches a plane takes per 1000 px² of its shade block; a cut's length (px) at the foot, its spread of width; how much darker than the block. */
const HATCH = { near: 40, far: 34, back: 0 } as const
/** A far ridge's hatches: the share of them kept (more toward its foot) and their step of value. */
const FAR_OPEN = 0.6, FAR_DARK = -0.11
const LONG = [4, 16] as const, WIDE = [0.75, 1.1] as const, DARK = -0.11
/** Cuts a hatch holds at most, the px between them at the foot; how far along the crest the contour is read (cells). */
const CUTS = 4, BESIDE = 1.7, REACH = 12
/** How far inside the shade block a hatch's centre line keeps (px). */
const IN = 1.5

interface Dab { x: number; y: number; len: number; dy: number; bow: number; wide: number; deep: number; seed: number; cuts: number }

/**
 * The graver's hand on the ground: hatches cut only in the shade blocks, along the hillside's contour, shorter, closer and
 * thinner uphill where the land lies farther (the cover's own marks are `foreground`). One fill an ink.
 */
export function groundDabs(brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, inkAt: InkAt): void {
  const tier = desc.plane, { bounds } = desc, r = rng(SEED + desc.grain.seed), area = bounds.w * bounds.h
  const inks = new Map<number, { at: GroundInk; dabs: Dab[] }>()
  for (let n = 0, many = Math.round((HATCH[tier] * area) / 1000); n < many; n++) {
    const x = bounds.x + r() * bounds.w, y = bounds.y + r() * bounds.h, long = r(), bow = r() - 0.5, wide = r(), close = r()
    const i = columnAt(t, x), deep = depthAt(t, i, y)
    if (deep === null || y < t.crestY[i] + 2) continue
    const at = inkAt(x, y)
    // A far ridge has no shade block: the graver works its whole face lightly, along its contour, so it is never an empty ink.
    const open = tier === 'far'
    // None where the block is wiped back toward the foot: the graver cuts the wood that prints.
    if (!open && (at.level !== SHADE || close > (0.35 + 0.65 * deep) * at.shown * (1 - 1.4 * (at.wiped ?? 0)))) continue
    if (open && close > FAR_OPEN * (0.4 + 0.6 * deep)) continue
    const len = (LONG[0] + (LONG[1] - LONG[0]) * long * long) * (0.4 + 0.6 * deep)
    let ink = inks.get(at.key)
    if (!ink) inks.set(at.key, ink = { at, dabs: [] })
    const wideness = CUT_LINE[tier] * (WIDE[0] + (WIDE[1] - WIDE[0]) * wide) * (0.55 + 0.45 * deep)
    ink.dabs.push({ x, y, len, dy: len * slopeAt(t, i) * (1 - 0.75 * deep), bow, wide: wideness, deep, seed: SEED + n, cuts: 1 + Math.floor(close * CUTS) })
  }
  // A cut stands wholly inside its block, every point of its centre line at least `IN` px from the block's edge.
  // On a far ridge, inside its land (below its crest, above its foot) is enough.
  const fits = tier === 'far'
    ? (x: number, y: number) => { const i = columnAt(t, x); return y > t.crestY[i] + 1.5 && y < t.footY[i] - 1 }
    : (x: number, y: number, wide: number) => (inkAt(x, y).inside ?? 0) >= IN + wide / 2
  for (const { at, dabs } of inks.values()) {
    const path = brush.path()
    for (const dab of dabs) hatch(path, dab, fits)
    brush.fill(stepped(at, tier === 'far' ? FAR_DARK : DARK), tier === 'far' ? 0.7 : 0.85)
  }
}

/** How far down the plane a place lies at its column, 0 at the crest … 1 at the foot; none off the land. */
function depthAt(t: PlaneTexelCtx, i: number, y: number): number | null {
  if (y < t.crestY[i] || y > t.footY[i]) return null
  return Math.min(1, (y - t.crestY[i]) / Math.max(1, t.footY[i] - t.crestY[i]))
}

/** The crest's slope over a cell, taken over a stretch each way: the hillside's contour runs with it under the crest. */
function slopeAt({ crestY, wPx }: PlaneTexelCtx, i: number): number {
  return (crestY[Math.min(wPx - 1, i + REACH)] - crestY[Math.max(0, i - REACH)]) / (2 * REACH * TEXEL)
}

/** A hatch's cuts, each shortened to stay inside its block (or left out, if half of it would not). */
function hatch(path: CanvasPath, { x, y, len, dy, bow, wide, deep, seed, cuts }: Dab, fits: (x: number, y: number, wide: number) => boolean) {
  for (let k = 0; k < cuts; k++) {
    const below = y + k * BESIDE * (0.5 + 0.5 * deep)
    for (const short of [1 - 0.18 * k, 0.5 - 0.09 * k]) {
      const pts = [-0.5, -0.17, 0.17, 0.5].map((u): P => [x + u * len * short + 1.5 * k * bow, below + u * dy * short + bow * 0.6 * (1 - 4 * u * u)])
      if (!pts.every(([px, py]) => fits(px, py, wide))) continue
      carve(path, pts, wide, seed + k, 0)
      break
    }
  }
}
