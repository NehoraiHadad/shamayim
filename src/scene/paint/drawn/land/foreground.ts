import { spanDeg } from '../../../../domain/camera'
import { smoothstep } from '../../../../domain/smoothstep'
import { EXPOSURE_GAMMA } from '../../../model/landRadiance'
import { labOf, rgbOfLab, toSrgb } from '../../../model/tone'
import type { LayerOf, RGB } from '../../../model/types'
import { fractal, rng } from '../../shared/base/core'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import type { ReceiverBrush, ReceiverInk } from '../../shared/land/receiverBrush'
import { carve, type P } from '../kit/carve'
import { CUT_LINE } from '../kit/lines'
import { kept } from '../kit/kept'
import { pigment } from '../kit/palette'
import { linearRgbToSrgb } from '../../../model/landRadiance'
import { dayOf } from './air'
import type { GroundInk, InkAt } from './groundInk'
import { inField } from './fields'
import { cellAt, columnAt, type Ground } from './pots'
import { SHADE as SHADE_LEVEL } from './shadeBlock'

/*
 * The land cover as the print cuts it: shrubs, stones and tufts, each a small printed shape of its own (a body in its
 * own ink, a lit cap over it, a key cut under its foot), set in drifts with bare ground between, and sized by distance:
 * a pinhead under the crest, a hand's breadth at the foot of the near plane, so the ground has a near and a far. What the
 * ground holds is read from its pot: a green ground takes shrubs and tufts, a stony or a desert ground stones and a few
 * dark bushes. Pure: the plane's seed.
 */

/** Clumps per 1000 px² at their densest (at the foot), by tier; marks a clump holds at most and its reach (px at the foot). */
const CLUMPS = { near: 10, far: 6, back: 0 } as const, HELD = 5, REACH = 11
/** A mark's size (px, its width) at the foot and under the crest, and the power of its growth down the plane. */
const SIZE = { foot: 9, crest: 0.9, grow: 1.4 } as const
/** The far plane's marks: their size against the near's at the same depth. */
const FAR_SIZE = 0.38, FAR_STEP = 0.5
/** The drifts: a slow noise's scale (px at the foot, across and down) and the band of it they thin over. */
const DRIFT = { across: 90, down: 30, from: 0.4, to: 0.55 } as const
/** A pot's greenness (Oklab -a) that makes it all green; the least share of green a ground keeps; the value over which a pot is snow. */
export const GREEN = 0.03, SNOW = 0.86
/**
 * The inks, as steps from the ground's: a shrub's body (value, and its turn to leaf: Oklab a, b), its lit cap over the
 * body, its key under the foot; a stone's face and the cut under it; a tuft's blades; a mark's cast on the ground.
 */
const SHRUB = { by: -0.2, a: -0.03, b: 0.012 } as const, CAP = 0.075, KEY = -0.3
const STONE = { by: 0.13 } as const, TUFT = { by: -0.15, a: -0.022, b: 0.02 } as const
/**
 * A mark's cast on the ground, one flat block of the ground's ink a step darker: the step under the whole beam (the share of
 * the ground's light it takes away, as the land's display shows it), and how long the cast runs for a lamp at this height
 * (of its width, `cos / sin`) at the most; the moon's casts against the sun's; the least size (px) of a mark that casts.
 */
const CAST = { by: -0.3, long: 0.95, most: 3.2, moon: 0.7, least: 2.2 } as const
/** A stone's cast run against a shrub's (a stone stands lower). */
const STONE_RUN = 0.4
/** By night: the least size a shrub keeps (px) and the step it takes darker, a silhouette on its ground. */
const NIGHT = { least: 3.2, by: -0.28 } as const
/** The value under which a step is made smaller with the ink's own (as `stepped`). */
const DIM = 0.7, DIMMEST = 0.35
const SEED = 6607

export type Kind = 'shrub' | 'stone' | 'tuft'
/** A mark's parts, each traced into its ink's path. */
export interface Mark { kind: Kind; x: number; y: number; s: number; lean: number; seed: number; at: GroundInk; from: Placed }

const inkOf = ({ ink: [lit, shade] }: GroundInk, by: number, a = 0, b = 0, turn = 0): ReceiverInk => {
  const map = (rgb: RGB) => {
    const lab = labOf(rgb), k = Math.min(1, Math.max(DIMMEST, lab.l / DIM)), day = smoothstep(0.25, 0.5, lab.l)
    return pigment(rgbOfLab({ l: Math.min(0.97, Math.max(0.02, lab.l + by * k)), a: lab.a + a * day, b: lab.b + b * day }), turn, 1.1)
  }
  return [map(lit), shade && map(shade)]
}

export function printCover(brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground, inkAt: InkAt): void {
  const tier = desc.plane, { bounds } = desc
  if (!CLUMPS[tier]) return
  const soft = tier === 'near' ? 1 : FAR_STEP
  // Where the marks stand is the land's, not the hour's: kept, and only their inks read anew.
  const marks = placed([desc.key, bounds.x, bounds.y, bounds.w, bounds.h].join('|'), () => placeMarks(desc, t, ground))
    .map((m): Mark => ({ ...m, at: inkAt(m.x, m.y), from: m }))
  printMarks(brush, desc, marks, soft)
}

/**
 * Prints placed marks in their inks (each part of every mark in one fill an ink), lighter cut on a farther plane (`soft`):
 * the plane's own cover, and the foreground strip's nearer marks under it (`drawn/land/strip.ts`).
 */
export function printMarks(brush: ReceiverBrush, desc: LayerOf<'plane'>, marks: readonly Mark[], soft: number): void {
  const tier = desc.plane
  const turned = (at: GroundInk, by: number, a = 0, b = 0, turn = 0) => inkOf(at, by * soft, a * soft, b * soft, turn)
  const wide = CUT_LINE[tier]
  // By night (the air's own dark, not a dull ground's: rain keeps its marks) the ground's small marks are gone into it:
  // only the larger shrubs stand, as silhouettes a clear step darker.
  const dark = 1 - dayOf(linearRgbToSrgb(desc.light.litField.hazeLin))
  const seen = (m: Mark) => dark < 0.5 || (m.kind === 'shrub' && m.s > NIGHT.least)
  const night = () => Math.max(0, 2 * dark - 1)
  // Their casts on the ground, away from the sun (or the moon), as long as it is low: none in a shade block, where the
  // land itself is out of the beam.
  const beam = beamOf(desc)
  if (beam) {
    const castInk = (m: Mark): ReceiverInk => [turned(m.at, CAST.by * beam.dark)[0], m.at.ink[1] && turned(m.at, 0)[1]]
    layer(brush, 'cast', marks, (m) => m.kind !== 'tuft' && m.s > CAST.least && seen(m) && m.at.level !== SHADE_LEVEL, castInk,
      (path, m) => cast(path, m, beam), false)
  }
  layer(brush, 'shrub', marks, (m) => m.kind === 'shrub' && seen(m),
    (m) => turned(m.at, SHRUB.by + NIGHT.by * night(), SHRUB.a * green01(m), SHRUB.b, -0.4), (path, m) => shrub(path, m))
  layer(brush, 'cap', marks, (m) => m.kind === 'shrub' && m.s > 2.4 && dark < 0.5, (m) => turned(m.at, SHRUB.by + CAP, SHRUB.a * green01(m), SHRUB.b + 0.01, 0.6), (path, m) => cap(path, m))
  layer(brush, 'stone', marks, (m) => m.kind === 'stone' && seen(m), (m) => turned(m.at, STONE.by * daylit(m.at), 0, 0.004, 0.3), (path, m) => stone(path, m))
  layer(brush, 'tuft', marks, (m) => m.kind === 'tuft' && seen(m), (m) => turned(m.at, TUFT.by, TUFT.a, TUFT.b, -0.3), (path, m) => tuft(path, m, wide))
  // The key cuts under the shrubs' feet and the stones', in one ink.
  layer(brush, 'key', marks, (m) => seen(m) && ((m.kind === 'shrub' && m.s > 1.6) || (m.kind === 'stone' && m.s > 1.4)), (m) => turned(m.at, KEY),
    (path, m) => (m.kind === 'shrub' ? foot(path, m, wide) : under(path, m, wide)))
}

export type Placed = Omit<Mark, 'at' | 'from'>
const placed = kept<Placed[]>(6)

/** Where a plane's marks stand, what each is and how large, the far first. */
function placeMarks(desc: LayerOf<'plane'>, t: PlaneTexelCtx, ground: Ground): Placed[] {
  const tier = desc.plane, most = CLUMPS[tier], { bounds } = desc, seed = desc.grain.seed
  const green = ground.pots.map(({ rho }) => {
    const lab = labOf(rho.map(toSrgb) as unknown as RGB)
    return lab.l > SNOW ? -1 : Math.min(1, Math.max(0, (-lab.a + 0.004) / GREEN))
  })
  const r = rng(SEED + seed), marks: Placed[] = [], scale = tier === 'near' ? 1 : FAR_SIZE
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
      const s = scale * (SIZE.crest + (SIZE.foot - SIZE.crest) * deep ** SIZE.grow) * (0.55 + 0.7 * size * size)
      if (s < 0.6) continue
      // The greener the pot, the more shrubs and tufts; a dry one is mostly stones, with a dark bush here and there.
      const kind: Kind = form < 0.1 + 0.55 * g ? 'shrub' : form < 0.2 + 0.68 * g ? 'tuft' : 'stone'
      marks.push({ kind, x, y, s, lean, seed: SEED + n * 7 + k })
    }
  }
  // The far marks first, so the nearer stand over them.
  return marks.sort((a, b) => a.y - b.y)
}

/** How much a mark's ground is in daylight (its value). */
const daylit = ({ ink: [lit] }: GroundInk) => smoothstep(0.3, 0.5, labOf(lit).l)

/** A mark's greenness from its ground's ink: how much leaf its shrub's ink turns to. */
const green01 = ({ at }: Mark) => 0.6 + 0.4 * Math.min(1, Math.max(0, -labOf(at.ink[0]).a / 0.03))

/** One part of every mark that takes it, gathered into one fill an ink. */
function layer(brush: ReceiverBrush, part: string, marks: readonly Mark[], takes: (m: Mark) => boolean, ink: (m: Mark) => ReceiverInk,
  trace: (path: CanvasPath, m: Mark) => void, keep = true) {
  const byInk = new Map<number, Mark[]>()
  for (const m of marks) if (takes(m)) {
    const held = byInk.get(m.at.key)
    if (held) held.push(m)
    else byInk.set(m.at.key, [m])
  }
  for (const group of byInk.values()) {
    const path = brush.path()
    for (const m of group) if (keep) replay(path, traced(m, part, trace))
    else trace(path, m)
    brush.fill(ink(group[0]), 1)
  }
}

/** Each placed mark's parts as traced once (a mark's shape is the land's, not the hour's): moveTo 0, lineTo 1, a curve 2, close 3. */
const shapes = new WeakMap<Placed, Map<string, number[]>>()

function traced(m: Mark, part: string, trace: (path: CanvasPath, m: Mark) => void): number[] {
  let parts = shapes.get(m.from)
  if (!parts) shapes.set(m.from, parts = new Map())
  let ops = parts.get(part)
  if (!ops) {
    const out: number[] = []
    trace({
      moveTo: (x: number, y: number) => { out.push(0, x, y) }, lineTo: (x: number, y: number) => { out.push(1, x, y) },
      quadraticCurveTo: (cx: number, cy: number, x: number, y: number) => { out.push(2, cx, cy, x, y) }, closePath: () => { out.push(3) },
    } as CanvasPath, m)
    parts.set(part, ops = out)
  }
  return ops
}

function replay(path: CanvasPath, ops: readonly number[]) {
  for (let k = 0; k < ops.length; ) {
    const op = ops[k]
    if (op === 0) { path.moveTo(ops[k + 1], ops[k + 2]); k += 3 }
    else if (op === 1) { path.lineTo(ops[k + 1], ops[k + 2]); k += 3 }
    else if (op === 2) { path.quadraticCurveTo(ops[k + 1], ops[k + 2], ops[k + 3], ops[k + 4]); k += 5 }
    else { path.closePath(); k++ }
  }
}

/** How far down the plane a place lies at its column, 0 at the crest … 1 at the foot; none off the land. */
function depthAt(t: PlaneTexelCtx, i: number, y: number): number | null {
  if (y < t.crestY[i] || y > t.footY[i]) return null
  return Math.min(1, (y - t.crestY[i]) / Math.max(1, t.footY[i] - t.crestY[i]))
}

/** A cushion of a shrub: a flat foot and a lumpy crown of three or four lobes, wider than high. */
function shrub(path: CanvasPath, { x, y, s, lean, seed }: Mark) {
  const r = rng(seed), lobes = 3 + Math.floor(r() * 2), w = s / 2, h = s * (0.55 + 0.2 * r())
  path.moveTo(x - w, y)
  for (let k = 0; k < lobes; k++) {
    const u0 = k / lobes, u1 = (k + 1) / lobes, top = h * (0.75 + 0.25 * Math.sin(Math.PI * (u0 + u1) / 2)) * (0.85 + 0.3 * r())
    const xa = x - w + 2 * w * u0, xb = x - w + 2 * w * u1, xm = (xa + xb) / 2 + lean * s * 0.1
    const ya = y - h * 0.55 * Math.sin(Math.PI * u0) - (k ? 0 : h * 0.2)
    if (!k) path.lineTo(xa, ya)
    path.quadraticCurveTo(xm - (xb - xa) * 0.3, y - top * 1.25, xm, y - top)
    path.quadraticCurveTo(xm + (xb - xa) * 0.3, y - top * 1.15, xb, y - h * 0.55 * Math.sin(Math.PI * u1) - (k === lobes - 1 ? h * 0.2 : 0))
  }
  path.lineTo(x + w, y)
  path.closePath()
}

/** The lit cap over a shrub: its crown's upper half toward the light, a flat crescent. */
function cap(path: CanvasPath, { x, y, s, lean }: Mark) {
  const w = s * 0.36, h = s * 0.6, cx = x - s * 0.08 + lean * s * 0.1
  path.moveTo(cx - w, y - h * 0.62)
  path.quadraticCurveTo(cx - w * 0.6, y - h * 1.12, cx + w * 0.2, y - h * 1.08)
  path.quadraticCurveTo(cx + w * 0.8, y - h * 1.02, cx + w * 0.9, y - h * 0.78)
  path.quadraticCurveTo(cx + w * 0.1, y - h * 0.86, cx - w, y - h * 0.62)
  path.closePath()
}

/** The key cut along a shrub's foot. */
function foot(path: CanvasPath, { x, y, s, seed }: Mark, wide: number) {
  carve(path, [[x - s * 0.52, y - s * 0.06], [x, y + s * 0.03], [x + s * 0.52, y - s * 0.06]], Math.max(wide, s * 0.09), seed + 3, 0.6)
}

/** The beam a plane's marks cast by: the way it falls on the screen (x, y a unit of run), its run (of a mark's width), its dark. */
interface Beam { fx: number; fy: number; long: number; dark: number }

/** The lamp over the plane as its marks' casts take it: none under the horizon, or with too little of the light to cast. */
function beamOf(desc: LayerOf<'plane'>): Beam | null {
  const lamp = desc.lamp, { eSun, eMoon, eSky } = desc.light.litField
  if (!lamp || lamp.altitude <= 0) return null
  const own = lamp.body === 'sun' ? eSun[1] : eMoon[1], share = (lamp.body === 'sun' ? 1 : CAST.moon) * own / Math.max(1e-4, own + eSky[1])
  // The beam's share of a ground it reaches at a fair rake (`sin` of its height, a little more on the slopes toward it), gone.
  const alt = lamp.altitude * Math.PI / 180, r = share * Math.min(1, 0.25 + Math.sin(alt)), b = r / Math.max(1e-4, r + 1 - share)
  const dark = 1 - (1 - b) ** EXPOSURE_GAMMA
  if (dark < 0.04) return null
  const turned = (lamp.x - desc.bounds.x - desc.bounds.w / 2) / desc.bounds.w * spanDeg() * Math.PI / 180
  return { fx: -Math.sin(turned), fy: 0.45 * Math.cos(turned), long: Math.min(CAST.most, CAST.long * Math.cos(alt) / Math.max(0.05, Math.sin(alt))), dark }
}

/**
 * A mark's cast on the ground: a flat lens from its foot along the beam's fall, as long as the lamp is low (a long blade
 * across the ground at sunrise, a short pool toward the eye at noon), its tip rounded.
 */
function cast(path: CanvasPath, { x, y, s, kind }: Mark, { fx, fy, long }: Beam) {
  // A stone is low (about a third of a shrub's height): its cast is short and as wide as it is.
  const low = kind === 'stone', half = s * (low ? 0.42 : 0.5), f = Math.hypot(fx, fy), run = s * long * f * (low ? STONE_RUN : 1)
  // Along the fall (screen) and across it, the across width seen at the ground's slant (its depth foreshortened).
  const dx = f > 1e-3 ? fx / f : 0, dy = f > 1e-3 ? fy / f : 1, px = -dy, py = dx, wide = half * Math.hypot(px, 0.45 * py) * (low ? 1.7 : 1.25)
  // From behind its foot (under the mark) to the tip out along the fall: a lens, as the print cuts a shadow.
  const sx = x - dx * half * 0.6, sy = y - dy * half * 0.25, tx = x + dx * (run + half * 0.4), ty = y + dy * (run + half * 0.2)
  const mx = (sx + tx) / 2, my = (sy + ty) / 2
  path.moveTo(sx, sy)
  path.quadraticCurveTo(mx + px * wide, my + py * wide, tx, ty)
  path.quadraticCurveTo(mx - px * wide, my - py * wide, sx, sy)
  path.closePath()
}

/** A stone: a low lozenge, flat-bottomed, a facet higher on one side. */
function stone(path: CanvasPath, { x, y, s, lean, seed }: Mark) {
  const r = rng(seed), w = s * (0.32 + 0.12 * r()), h = s * (0.2 + 0.12 * r()), tilt = lean * h * 0.6
  const pts: P[] = [[x - w, y], [x - w * 0.7, y - h * 0.75 - tilt], [x - w * 0.05, y - h - tilt * 0.3], [x + w * 0.65, y - h * 0.7 + tilt], [x + w, y - h * 0.05], [x + w * 0.2, y + h * 0.18]]
  pts.forEach(([px, py], k) => (k ? path.lineTo(px, py) : path.moveTo(px, py)))
  path.closePath()
}

/** The cut under a stone: its shaded foot. */
function under(path: CanvasPath, { x, y, s, seed }: Mark, wide: number) {
  const w = s * 0.4
  carve(path, [[x - w, y], [x + w * 0.2, y + s * 0.12], [x + w, y - s * 0.02]], Math.max(wide * 0.8, s * 0.08), seed + 5, 0.7)
}

/** A tuft: three to five blades fanned from one foot, the middle the tallest, bent the way the wind took them. */
function tuft(path: CanvasPath, { x, y, s, lean, seed }: Mark, wide: number) {
  const r = rng(seed), blades = 3 + Math.floor(r() * 2), h = s * 0.85
  for (let k = 0; k < blades; k++) {
    const fan = blades > 1 ? k / (blades - 1) - 0.5 : 0, tall = h * (1 - 0.45 * Math.abs(fan) * 2) * (0.8 + 0.4 * r())
    const foot: P = [x + fan * s * 0.35, y], tip: P = [x + fan * s * 0.9 + lean * s * 0.45, y - tall]
    carve(path, [foot, [(foot[0] + tip[0]) / 2 + lean * s * 0.1, (foot[1] + tip[1]) / 2], tip], Math.max(wide * 0.8, s * 0.11), seed + k, 0.9)
  }
}
