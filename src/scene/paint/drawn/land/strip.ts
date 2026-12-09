import { labOf, toSrgb } from '../../../model/tone'
import type { LayerOf, RGB } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, type Ctx2D } from '../../shared/base/hand'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import { mapInk, type ReceiverBrush, type ReceiverInk } from '../../shared/land/receiverBrush'
import { carve, type P } from '../kit/carve'
import { CUT_LINE } from '../kit/lines'
import { kept } from '../kit/kept'
import type { Grain } from '../kit/printGrain'
import { GREEN, printMarks, SNOW, type Kind, type Mark, type Placed } from './foreground'
import { stepped, type GroundInk, type InkAt } from './groundInk'
import { PATCH, patchInk } from './patches'
import { cellAt, type Ground } from './pots'

/*
 * The foreground strip under the modelled land (`sceneBox.ts`) as the print cuts a foreground: the plane's own blocks
 * carried on down to the eye's feet, in the inks the foot was printed in (each pot's block where the foot has it, its
 * edges opening toward the eye as the ground's lines do), a few broad drifts of the patchwork's two inks, the graver's
 * long cuts of the ground's swells, a few bold marks of what the foot grows (shrubs, stones, tufts, larger than any on
 * the plane), and the bokashi deepening the block toward the paper's edge. Its inks are the foot's at the hour (lit and
 * shade block, night, snow); nothing is added that the plane does not hold. Pure: seeded by the plane.
 */

/** Where along the foot its inks are read (px apart), and how many of those each side a block's run must hold to stand. */
const READ = 3, HOLD = 6
/** How far the blocks' edges open toward the eye: an edge at the top `dx` from the middle stands `dx × OPEN` at the bottom. */
const OPEN = 1.7
/** The drifts: how many over the width (per 100 px), their size (px) at the top and their growth toward the bottom. */
const DRIFTS = 2.6, DRIFT = { w: [50, 150], h: [4, 12] } as const
/** The drifts' steps of value from their block's ink (a dry drift paler, a lush one darker), and how strongly they print. */
const DRIFT_STEP = { dry: 0.055, lush: -0.065, alpha: 0.9 } as const
/** The graver's cuts of the swells: how many per 100 px, their length (px), their ink's step. */
const SWELLS = 2.2, SWELL = [24, 80] as const, SWELL_DARK = -0.15
/** The marks: per 100 px of width at most, their size (px, a mark's width) at the top and at the bottom. */
const MARKS = 7, SIZE = [9, 24] as const
/** The bokashi: from how far down the strip it starts, and its step of value at the bottom. */
const BOKASHI = { from: 0.15, by: -0.13, alpha: 1 } as const
const SEED = 7121

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** The strip's run of one block: from x0 to x1 along the foot, in that place's ink. */
interface Run { x0: number; x1: number; at: GroundInk }

/** Prints the strip under the near plane's foot (`desc.strip`) on the targets, from the plane's printed ground. */
export function printStrip(targets: readonly Ctx2D[], brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground,
  inkAt: InkAt, grain?: Grain): void {
  const strip = desc.strip
  if (!strip) return
  const { bounds } = desc, top = strip.top, bottom = bounds.y + bounds.h, H = bottom - top
  if (H < 1) return
  const cx = bounds.x + bounds.w / 2, footY = top - 1.2, seed = desc.grain.seed + SEED
  const spread = (x: number, z: number) => cx + (x - cx) * (1 + (OPEN - 1) * z)
  const runs = runsOf(bounds.x, bounds.x + bounds.w, (x) => inkAt(x, footY))
  // The blocks: each run's ink from the foot down, its sides opening toward the eye.
  for (const run of runs) {
    const path = brush.path(), shape = new Path2D()
    // A run at the figure's side keeps to it; between runs the edge opens toward the eye.
    const atLeft = run.x0 <= bounds.x + 0.5, atRight = run.x1 >= bounds.x + bounds.w - 0.5
    const left = atLeft ? bounds.x - 1 : run.x0, right = atRight ? bounds.x + bounds.w + 1 : run.x1
    const pts: P[] = [[left, top - 0.6], [right, top - 0.6], [atRight ? right : spread(right, 1), bottom + 1], [atLeft ? left : spread(left, 1), bottom + 1]]
    for (const p of [path, shape]) { pts.forEach(([x, y], k) => (k ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath() }
    brush.fill(run.at.ink, 1)
    targets.forEach((ctx) => grain?.(ctx, { x: bounds.x, y: top - 1, w: bounds.w, h: H + 2 }, shape, run.at.key))
  }
  const main = runs.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a)).at
  const inkOfX = (x: number) => (runs.find((r) => x >= r.x0 && x < r.x1) ?? runs.at(-1)!).at
  const r = rng(seed)
  // The drifts of the patchwork's two inks, broad and flat, larger toward the eye.
  for (let n = 0, many = Math.round(DRIFTS * bounds.w / 100); n < many; n++) {
    const x = bounds.x + r() * bounds.w, z = 0.1 + 0.85 * r(), y = top + z * H, at = inkOfX(x)
    const lush = r() < greenOf(ground, t, x, footY) * 0.8 + 0.1
    const w = DRIFT.w[0] + (DRIFT.w[1] - DRIFT.w[0]) * z * (0.6 + 0.8 * r()), h = DRIFT.h[0] + (DRIFT.h[1] - DRIFT.h[0]) * z * (0.7 + 0.6 * r())
    const path = brush.path()
    lens(path, x, y, w, h, seed + n)
    const ink = mapInk(at.ink, (rgb) => patchInk(rgb, lush ? PATCH.lush : PATCH.dry))
    brush.fill(stepped({ ...at, ink }, lush ? DRIFT_STEP.lush : DRIFT_STEP.dry), DRIFT_STEP.alpha)
  }
  // The graver's long cuts of the ground's swells, bowed, in the block's own ink a step darker.
  for (let n = 0, many = Math.round(SWELLS * bounds.w / 100); n < many; n++) {
    const x = bounds.x + r() * bounds.w, z = 0.12 + 0.8 * r(), y = top + z * H, long = SWELL[0] + (SWELL[1] - SWELL[0]) * (0.4 + 0.6 * z) * r()
    const bow = (r() - 0.3) * (1.5 + 3 * z), tilt = (x - cx) / bounds.w * 6 * z
    const pts: P[] = [[x - long / 2, y + tilt], [x, y - bow], [x + long / 2, y - tilt]]
    const path = brush.path()
    carve(path, pts, CUT_LINE.near * (1.4 + 2 * z), seed + 101 * n, 0.8)
    brush.fill(stepped(inkOfX(x), SWELL_DARK), 0.85)
  }
  // The bokashi: the block deepened toward the paper's edge, as the printer wipes a gradation on the plank.
  bokashi(targets, main, bounds.x, bounds.w, top + BOKASHI.from * H, bottom)
  // The bold marks of what the foot grows, in the foot's inks, the farther first.
  const marks = placedMarks([desc.key, bounds.x, bounds.w, top, bottom].join('|'), () => placeMarks(t, ground, bounds.x, bounds.w, top, H, footY, seed))
    .map((m): Mark => ({ ...m, at: inkOfX(m.x), from: m }))
  printMarks(brush, desc, marks, 1)
}

/** The foot's blocks as runs along it: each place's ink, a run too short to stand taken into its neighbour. */
function runsOf(x0: number, x1: number, at: (x: number) => GroundInk): Run[] {
  const reads: GroundInk[] = []
  for (let x = x0 + READ / 2; x < x1; x += READ) reads.push(at(x))
  // The block most held about each place (a short run of another is the plane's small patch, not a block of the strip).
  const keys = reads.map((_, i) => {
    const count = new Map<number, number>()
    for (let k = Math.max(0, i - HOLD); k <= Math.min(reads.length - 1, i + HOLD); k++) count.set(reads[k].key, (count.get(reads[k].key) ?? 0) + 1)
    let best = reads[i].key, most = -1
    for (const [key, n] of count) if (n > most || (n === most && key === reads[i].key)) { best = key; most = n }
    return best
  })
  const runs: Run[] = []
  keys.forEach((key, i) => {
    const x = x0 + i * READ, last = runs.at(-1)
    if (last && last.at.key === key) last.x1 = x + READ
    else runs.push({ x0: x, x1: x + READ, at: reads.find((g, k) => g.key === key && Math.abs(k - i) <= HOLD) ?? reads[i] })
  })
  if (runs.length) { runs[0].x0 = x0; runs.at(-1)!.x1 = x1 }
  return runs
}

/** How green the foot's ground is at x (its pot's Oklab −a, 0 … 1), or −1 under snow. */
function greenOf(ground: Ground, t: PlaneTexelCtx, x: number, y: number): number {
  const pot = ground.pots[ground.label[cellAt(t, x, y)]]
  if (!pot) return 0
  const lab = labOf(pot.rho.map(toSrgb) as unknown as RGB)
  return lab.l > SNOW ? -1 : clamp01((-lab.a + 0.004) / GREEN)
}

const placedMarks = kept<Placed[]>(4)

/** Where the strip's marks stand, what each is and how large: sown by the foot's green, the nearer larger. */
function placeMarks(t: PlaneTexelCtx, ground: Ground, x0: number, w: number, top: number, H: number, footY: number, seed: number): Placed[] {
  const r = rng(seed + 17), out: Placed[] = []
  for (let n = 0, many = Math.round(MARKS * w / 100); n < many; n++) {
    const x = x0 + r() * w, z = Math.pow(r(), 1.2), y = top + 3 + z * (H - 3), size = r(), lean = r() - 0.5, form = r(), keep = r()
    const g = greenOf(ground, t, x, footY)
    // Snow covers the foot's small things; a green ground holds more plants than a bare one, a bare one its stones.
    if (g < 0) continue
    const kind: Kind = form < 0.15 + 0.5 * g ? 'shrub' : form < 0.3 + 0.6 * g ? 'tuft' : 'stone'
    if (keep > (kind === 'stone' ? 0.75 : 0.45 + 0.55 * g)) continue
    const s = (SIZE[0] + (SIZE[1] - SIZE[0]) * z) * (0.6 + 0.6 * size * size) * (kind === 'stone' ? 0.8 : 1)
    out.push({ kind, x, y, s, lean, seed: seed + n * 7 })
  }
  return out.sort((a, b) => a.y - b.y)
}

/** A flat lens of a drift, its edges cut a little unevenly. */
function lens(path: CanvasPath, x: number, y: number, w: number, h: number, seed: number) {
  const r = rng(seed), a = 0.3 + 0.4 * r(), b = 0.3 + 0.4 * r()
  path.moveTo(x - w / 2, y)
  path.quadraticCurveTo(x - w * (0.5 - a) / 2, y - h * (0.9 + 0.3 * r()), x + w * 0.1, y - h * 0.6)
  path.quadraticCurveTo(x + w * (0.5 - b) / 2 + w * 0.2, y - h * 0.4, x + w / 2, y)
  path.quadraticCurveTo(x, y + h * (0.35 + 0.2 * r()), x - w / 2, y)
  path.closePath()
}

/** The bokashi: the main block's ink a step darker, from nothing at `from` to its full at the bottom, on each target. */
function bokashi(targets: readonly Ctx2D[], at: GroundInk, x: number, w: number, from: number, bottom: number) {
  const ink: ReceiverInk = stepped(at, BOKASHI.by)
  targets.forEach((ctx, k) => {
    const rgb = (k ? ink[1] ?? ink[0] : ink[0])
    const g = ctx.createLinearGradient(0, from, 0, bottom)
    g.addColorStop(0, css(rgb, 0))
    g.addColorStop(1, css(rgb, BOKASHI.alpha))
    ctx.fillStyle = g
    ctx.fillRect(x, from, w, bottom - from + 1)
  })
}
