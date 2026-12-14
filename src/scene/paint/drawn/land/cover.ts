import { smoothstep } from '../../../../domain/smoothstep'
import { labOf, toSrgb } from '../../../model/tone'
import type { LayerOf, RGB } from '../../../model/types'
import { fractal, rng } from '../../shared/base/core'
import { metresAt } from '../../shared/land/planeMetres'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import type { ReceiverBrush } from '../../shared/land/receiverBrush'
import { kept } from '../kit/kept'
import { inField } from './fields'
import { GREEN, printMarks, SNOW, type Kind, type Mark, type Placed } from './foreground'
import { stepped, type InkAt } from './groundInk'
import { cellAt, columnAt, type Ground } from './pots'

/*
 * The plane's cover as the print cuts it: shrubs, stones and tufts set in drifts with bare ground between (as `foreground`
 * sows them), where the ground's pot holds them. The print stylises their size but not their place: each is cut as wide
 * as its distance allows a woodblock mark (the plane's `metres`: a few px at the near plane's foot, a fleck under the
 * crest and on the far ridge), never the hand's breadth a near strip's mark is; and each is bedded in the ground: a
 * contact shade of the ground's ink under its foot, the mark printed over it (`printMarks`).
 */

/** Clumps per 1000 px² at their densest, by tier; marks a clump holds at most and its reach (px at the foot). */
const CLUMPS = { near: 10, far: 6, back: 0 } as const, HELD = 5, REACH = 11
/**
 * A mark's width (css px) at a metre a px: it shrinks as the root of the distance (a stylised scale, between the true
 * one and none), so 4.7 m a px (the near plane's foot) cuts it about 3 px; its widest and least.
 */
const WIDTH = 6.5, WIDEST = 4, LEAST = 0.6
/** Each kind's width against a shrub's. */
const KIND: Record<Kind, number> = { shrub: 1, stone: 0.8, tuft: 0.85 }
/** The far plane's marks cut lighter. */
const FAR_STEP = 0.5
/** A mark's contact shade: how much darker than its ground, how wide (of its width) and how deep under its foot. */
const BED = { by: -0.16, wide: 0.58, deep: 0.16 } as const
/** Metres a css px spans on a plane that carries no true scale (`PlaneMetres`). */
const FALLBACK_M = { back: 120, far: 45, near: 12 } as const
/** The drifts: a slow noise's scale (px at the foot, across and down) and the band of it they thin over. */
const DRIFT = { across: 90, down: 30, from: 0.4, to: 0.55 } as const
const SEED = 6607

const placed = kept<Placed[]>(6)

export function printPlaneCover(brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground, inkAt: InkAt): void {
  const tier = desc.plane, { bounds } = desc
  if (!CLUMPS[tier]) return
  const marks = placed([desc.key, bounds.x, bounds.y, bounds.w, bounds.h].join('|'), () => placeMarks(desc, t, ground))
    .map((m): Mark => ({ ...m, at: inkAt(m.x, m.y), from: m }))
  bed(brush, marks)
  printMarks(brush, desc, marks, tier === 'near' ? 1 : FAR_STEP)
}

/** The contact shade under each mark's foot, in its ground's ink a step darker: one fill an ink. */
function bed(brush: ReceiverBrush, marks: readonly Mark[]) {
  const byInk = new Map<number, Mark[]>()
  for (const m of marks) {
    const held = byInk.get(m.at.key)
    if (held) held.push(m)
    else byInk.set(m.at.key, [m])
  }
  for (const group of byInk.values()) {
    const path = brush.path()
    for (const { x, y, s } of group) {
      const w = s * BED.wide, h = Math.max(0.35, s * BED.deep)
      path.moveTo(x + w, y + h * 0.3)
      path.ellipse(x, y + h * 0.3, w, h, 0, 0, Math.PI * 2)
    }
    brush.fill(stepped(group[0].at, BED.by), 1)
  }
}

/** How far down the plane a place lies at its column, 0 at the crest … 1 at the foot; none off the land. */
function depthAt(t: PlaneTexelCtx, i: number, y: number): number | null {
  if (y < t.crestY[i] || y > t.footY[i]) return null
  return Math.min(1, (y - t.crestY[i]) / Math.max(1, t.footY[i] - t.crestY[i]))
}

/** Where a plane's marks stand, what each is and how large, the far first. */
function placeMarks(desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground): Placed[] {
  const tier = desc.plane, most = CLUMPS[tier], { bounds } = desc, seed = desc.grain.seed
  const green = ground.pots.map(({ rho }) => {
    const lab = labOf(rho.map(toSrgb) as unknown as RGB)
    return lab.l > SNOW ? -1 : Math.min(1, Math.max(0, (-lab.a + 0.004) / GREEN))
  })
  const r = rng(SEED + seed), marks: Placed[] = []
  for (let n = 0, many = Math.round((most * bounds.w * bounds.h) / 1000); n < many; n++) {
    // Clumps are sown more toward the foot: the eye is nearest the land there and sees most of what grows on it.
    const cx = bounds.x + r() * bounds.w, cy = bounds.y + Math.sqrt(r()) * bounds.h, keep = r(), count = r(), reach = r()
    const ci = columnAt(t, cx), cdeep = depthAt(t, ci, cy)
    if (cdeep === null || cy < t.crestY[ci] + 2) continue
    const p0 = ground.label[cellAt(t, cx, cy)], g = green[p0]
    if (g < 0) continue
    // Uphill the land lies farther: its drifts are smaller on the picture, and the marks thin toward the crest.
    const far = 0.3 + 0.7 * cdeep, drift = fractal(SEED + seed, cx, cy, 1 / (DRIFT.across * far), 1 / (DRIFT.down * far), 2)
    if (keep > smoothstep(DRIFT.from, DRIFT.to, drift) * (0.3 + 0.7 * cdeep)) continue
    for (let k = 0, held = 1 + Math.floor(count * HELD); k < held; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * REACH * far * (0.4 + reach), size = r(), lean = r() - 0.5, form = r()
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.4, i = columnAt(t, x), deep = depthAt(t, i, y)
      if (deep === null || y < t.crestY[i] + 2 || ground.label[cellAt(t, x, y)] !== p0) continue
      // A field is its own block with its rows: no scrub or stones in it.
      if (inField(desc.vegetation.fields, x, y)) continue
      // The greener the pot, the more shrubs and tufts; a dry one is mostly stones, with a dark bush here and there.
      const kind: Kind = form < 0.1 + 0.55 * g ? 'shrub' : form < 0.2 + 0.68 * g ? 'tuft' : 'stone'
      const metres = metresAt(desc.metres, bounds, x, deep, FALLBACK_M[tier])
      const s = Math.min(WIDEST, WIDTH * KIND[kind] / Math.sqrt(metres)) * (0.7 + 0.5 * size * size)
      if (s < LEAST) continue
      marks.push({ kind, x, y, s, lean, seed: SEED + n * 7 + k })
    }
  }
  // The far marks first, so the nearer stand over them.
  return marks.sort((a, b) => a.y - b.y)
}
