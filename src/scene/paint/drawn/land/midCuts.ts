import { labOf, toSrgb } from '../../../model/tone'
import type { LayerOf, RGB } from '../../../model/types'
import { hash01 } from '../../shared/land/midNoise'
import { midFormOf, type MidField } from '../../shared/land/midForm'
import type { Ctx2D } from '../../shared/base/hand'
import { stripBelow } from '../../shared/land/midStrip'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import type { ReceiverBrush } from '../../shared/land/receiverBrush'
import { carve, type P } from '../kit/carve'
import { kept } from '../kit/kept'
import { CUT_LINE } from '../kit/lines'
import { inField } from './fields'
import { GREEN, SNOW } from './foreground'
import { stepped, type GroundInk, type InkAt } from './groundInk'
import { cellAt, type Ground } from './pots'
import { SHADE } from './shadeBlock'

/*
 * The ground's middle-scale form (`midForm.ts`, the same the real hand paints) as the print cuts it: the rills of a slope
 * as graver lines down their creases, following each crease as the form runs (never a stamped stroke), longer and bolder
 * near, a few short flicks on a far ridge; and the rock benches as a dark riser cut along each ledge's lip with a lit lip
 * over it, as the terraces are cut (`groundMarks.ts`). Their places are the form's, so a hillside's cuts are its own; each
 * takes the ink it lies in, a step darker or lighter. The scrub's clumps are the cover's own marks (`cover.ts`).
 */

/** A crease's least strength to start a cut and to go on; its longest run (px) by plane, and its least. */
const CREASE = { start: 0.74, keep: 0.42 } as const, LONGEST = { near: 16, far: 8, back: 5 } as const, SHORTEST = 4
/** Where the cuts start, every this many px across and down (each nudged by its own hash). */
const EVERY = { across: 5, down: 3 } as const
/** A crease cut's value step from its ground; a riser's and a lip's; a riser's least and most width (px). */
const RILL = -0.15, RISER = -0.22, LIP = 0.08, RISE = [0.55, 1.6] as const
/**
 * The shortest ledge cut (px), how face-on (`MidField.steep`) its slope must lie on the mean, and the share of benches the
 * graver cuts (it states the rock, it does not survey every ledge).
 */
const LEDGE_LEAST = 6, LEDGE_FACE = 0.45, LEDGE_KEPT = 0.65
/** The share of each plane's cuts printed, and their alpha. */
const ALPHA = { near: 0.85, far: 0.6, back: 0.45 } as const
/** How much of a rill's cut a lit block keeps. */
const LIT_RILL = 0.55
const SEED = 9173

interface Cut { pts: P[]; wide: number; by: number; seed: number }

const placed = kept<Cut[]>(6)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (lo: number, hi: number, v: number) => { const k = clamp01((v - lo) / (hi - lo)); return k * k * (3 - 2 * k) }

/** The drawn hand's ground under a css px: its pot's green, a dry pale ground's rock, open where no field nor snow. */
function coverOf(t: PlaneTexelCtx, ground: Ground, desc: LayerOf<'plane'>) {
  const pots = ground.pots.map(({ rho }) => {
    const lab = labOf(rho.map(toSrgb) as unknown as RGB)
    return { snow: lab.l > SNOW, green: clamp01((-lab.a + 0.004) / GREEN), pale: smooth(0.45, 0.75, lab.l) }
  })
  return (x: number, y: number, out: Float32Array) => {
    const pot = pots[ground.label[cellAt(t, x, y)]] ?? pots[0]
    out[0] = (1 - pot.green) * (0.15 + 0.45 * pot.pale); out[1] = pot.green; out[2] = pot.green
    out[3] = pot.snow ? 0.3 : 1
    out[4] = inField(desc.vegetation.fields, x, y) ? 1 : 0
  }
}

/** How dry a plane's ground is (0 green … 1 a desert), as the real hand reads it (`groundForm.ts`). */
function aridOf(ground: Ground): number {
  let dry = 0, all = 0
  for (const { rho, count } of ground.pots) {
    const lab = labOf(rho.map(toSrgb) as unknown as RGB)
    dry += count * (1 - clamp01((-lab.a + 0.004) / GREEN)); all += count
  }
  return smooth(0.3, 0.62, all ? dry / all : 1)
}

/** The plane's middle-scale form, from its own ground; the near plane's on down its strip (`midStrip.ts`). */
function fieldOf(t: PlaneTexelCtx, desc: LayerOf<'plane'>, ground: Ground): MidField {
  const plane = coverOf(t, ground, desc), strip = desc.strip
  const under = strip ? stripBelow(strip.near, strip.top, t.bounds.x, t.bounds.w, plane) : { cover: plane }
  return midFormOf({ plane: desc.plane, bounds: t.bounds, crestY: t.crestY, footY: t.footY, texel: t.texel, metres: desc.metres,
    seed: desc.grain.seed ^ 0x5bd1e995, arid: aridOf(ground), ...under })
}

/** The cuts of a plane's middle-scale form (its strip's too), the land's: kept. */
function cutsAt(desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground): Cut[] {
  const { bounds } = desc
  return placed([desc.key, bounds.x, bounds.y, bounds.w, bounds.h, desc.strip?.top ?? ''].join('|'), () => cutsOf(fieldOf(t, desc, ground), desc))
}

/** The cuts of a plane's middle-scale form over its own ground (above its strip), printed in the inks they lie in. */
export function printMidCuts(brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground, inkAt: InkAt): void {
  const top = desc.strip?.top ?? Infinity
  printCuts(brush, desc.plane, cutsAt(desc, t, ground).filter((cut) => cut.pts.some(([, y]) => y < top)), inkAt)
}

/**
 * The cuts that run on down the near plane's strip (the plane's `desc` with its whole bounds), clipped to it, in the
 * strip's inks (`inkAt`): the foot's rills and benches carry on under it.
 */
export function printStripCuts(targets: readonly Ctx2D[], brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground,
  inkAt: InkAt, from: number): void {
  const strip = desc.strip
  if (!strip) return
  const { bounds } = desc, bottom = bounds.y + bounds.h
  const cuts = cutsAt({ ...desc, bounds: { ...bounds, h: strip.top - bounds.y } }, t, ground).filter((cut) => cut.pts.some(([, y]) => y >= from))
  if (!cuts.length) return
  for (const ctx of targets) { ctx.save(); ctx.beginPath(); ctx.rect(bounds.x, from, bounds.w, bottom - from); ctx.clip() }
  printCuts(brush, desc.plane, cuts, inkAt)
  for (const ctx of targets) ctx.restore()
}

function printCuts(brush: ReceiverBrush, tier: LayerOf<'plane'>['plane'], cuts: readonly Cut[], inkAt: InkAt): void {
  const inks = new Map<string, { at: GroundInk; by: number; cuts: Cut[] }>()
  for (const cut of cuts) {
    const [x, y] = cut.pts[cut.pts.length >> 1], at = inkAt(x, y), key = `${at.key}:${cut.by}`
    let ink = inks.get(key)
    if (!ink) inks.set(key, ink = { at, by: cut.by, cuts: [] })
    ink.cuts.push(cut)
  }
  for (const { at, by, cuts } of inks.values()) {
    const path = brush.path()
    for (const cut of cuts) carve(path, cut.pts, cut.wide, cut.seed, by === RILL ? 0.85 : by > 0 ? 0.5 : 0.35)
    // In a lit block a rill is a fainter cut: the graver works the shade.
    brush.fill(stepped(at, by), ALPHA[tier] * (by > 0 ? 0.8 : 1) * (by === RILL && at.level !== SHADE ? LIT_RILL : 1))
  }
}

function cutsOf(field: MidField, desc: LayerOf<'plane'>): Cut[] {
  const { x0, y0, cols, rows, step, inside, crease, ledge, ledgeH, steep } = field, tier = desc.plane, seed = desc.grain.seed + SEED
  const cuts: Cut[] = [], seen = new Uint8Array(cols * rows), line = CUT_LINE[tier]
  // The rills: from each strong crease down its bed, the strongest of the three nodes below each step.
  for (let j = 0; j < rows - 1; j += EVERY.down) for (let i0 = 0; i0 < cols; i0 += EVERY.across) {
    const i = Math.min(cols - 1, i0 + Math.floor(hash01(seed, i0, j) * EVERY.across)), n = j * cols + i
    if (!inside[n] || seen[n] || crease[n] < CREASE.start) continue
    const pts: P[] = [], longest = LONGEST[tier] * (0.6 + 0.8 * hash01(seed + 1, i, j))
    let x = i, y = j, sum = 0
    while (y < rows - 1 && pts.length * step < longest) {
      const k = y * cols + x
      pts.push([x0 + x * step, y0 + y * step]); sum += crease[k]
      for (let d = -1; d <= 1; d++) if (x + d >= 0 && x + d < cols) seen[k + d] = 1
      let best = -1, bx = x
      for (let d = -1; d <= 1; d++) {
        const q = (y + 1) * cols + x + d
        if (x + d < 0 || x + d >= cols || !inside[q]) continue
        if (crease[q] > best) { best = crease[q]; bx = x + d }
      }
      // A crease that runs into a cut already made ends there: the graver lifts, it does not branch.
      if (best < CREASE.keep || seen[(y + 1) * cols + bx]) break
      x = bx; y++
    }
    if (pts.length * step < SHORTEST) continue
    cuts.push({ pts: eased(pts), wide: line * (0.7 + 0.7 * sum / pts.length), by: RILL, seed: seed + n })
  }
  // The ledges: along each lip (rock over the node, open ground under it), across while the next column has a lip near.
  const lip = (i: number, j: number) => {
    if (j < 0 || j >= rows - 1) return false
    const n = j * cols + i
    return inside[n] && inside[n + cols] && ledge[n] > 0 && ledge[n + cols] <= 0
  }
  seen.fill(0)
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols; i++) {
    if (seen[j * cols + i] || !lip(i, j)) continue
    const pts: P[] = []
    let x = i, y = j, high = 0, face = 0
    while (x < cols) {
      const n = y * cols + x, below = ledge[n + cols], f = ledge[n] / Math.max(1e-3, ledge[n] - below)
      pts.push([x0 + x * step, y0 + (y + f) * step]); seen[n] = 1; high += ledgeH[n]; face += steep[n]
      const next = [y, y - 1, y + 1].find((r) => x + 1 < cols && lip(x + 1, r) && !seen[r * cols + x + 1])
      if (next === undefined) break
      x++; y = next
    }
    // The print cuts a bench where the rock stands out of a slope; on gentle ground its form is the ground's own block.
    if (pts.length * step < LEDGE_LEAST || face / pts.length < LEDGE_FACE || hash01(seed + 5, i, j) > LEDGE_KEPT) continue
    const rise = Math.min(RISE[1], Math.max(RISE[0], 0.6 * high / pts.length)) * (tier === 'near' ? 1 : 0.75)
    cuts.push({ pts: eased(pts).map(([px, py]): P => [px, py + rise / 2]), wide: rise, by: RISER, seed: seed + 7 * (j * cols + i) })
    cuts.push({ pts: eased(pts).map(([px, py]): P => [px, py - 0.45]), wide: 0.7 * line, by: LIP, seed: seed + 7 * (j * cols + i) + 3 })
  }
  // The far first, so the nearer cut over them.
  return cuts.sort((a, b) => a.pts[0][1] - b.pts[0][1])
}

/** A cut's line eased (a three-point mean), so it runs as a hand's stroke and not the grid's steps. */
function eased(pts: P[]): P[] {
  if (pts.length < 3) return pts
  return pts.map(([x, y], k) => {
    if (!k || k === pts.length - 1) return [x, y]
    return [(pts[k - 1][0] + 2 * x + pts[k + 1][0]) / 4, (pts[k - 1][1] + 2 * y + pts[k + 1][1]) / 4]
  })
}
