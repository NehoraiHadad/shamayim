import { rng } from '../shared/base/core'
import { css, type Ctx2D } from '../shared/base/hand'
import type { CapInks } from './cloudInks'
import { carve, type P } from './kit/carve'
import type { Grid } from './kit/contour'

/*
 * The small clouds of a broken sheet as the print cuts them: a piece of the cut too small to carry caps of its own is no
 * shape of the model's outline but a cloudlet cut by hand as the large ones' caps are: a hull over its foot, its outline
 * broken into bumps of very uneven width all round it. Most are heaps, their head downwind of the middle so that they lean
 * with the wind; some are flat rolls of low wide cells, the farther the more of them; some small ones are ragged fractus,
 * torn on top and below; the thinnest is a flat band. The foot sags or slants a little. Each is lit on its top over a shaded
 * foot, inside a key line. It stands where its piece of the model's cloud stands, as wide, as tall as its middle (never
 * taller than it is wide). Pure: the cut grid, the air and the seed.
 */

/** A piece is small (a cloudlet) under this height or this area (px, px²), and never over this width (px): a far bank stays the cut's. */
const SMALL_H = 34, SMALL_AREA = 2000, WIDEST = 150
/** A piece taller than this (px) with this many caps on it, each this large (px), is a cloud of the print's own. */
const CAPPED = { tall: 20, caps: 3, r: 4.5 } as const
/** A cloudlet's height against its width at most, and the height under which it is a flat band; the shortest kept (px). */
const SQUAT = 0.5, BAND = 3, LEAST = 1.2
/** Rolls: the width against the height from which a heap may be one, the share that is near and what the far adds; and ragged
 *  ones: under this height (px), the share of them. */
const ROLLS = { aspect: 4, share: 0.16, far: 0.75, wider: 0.6, flat: 0.85 } as const
/** How much taller (of `BAND`) a far piece may be and still be a band; how much flatter a far roll is (of its height). */
const FAR_BAND = 1.2, ROLL_FLAT = 0.3, RAGS = { under: 11, share: 0.3 } as const

/** Each kind's cut: its hull's height (of the cloudlet's), how square its shoulders are and how full its sides (the hull is
 *  (1 − |v|^square)^full), how far its head stands downwind (of the width) and at random; its bumps' mean length (of the height),
 *  how far they bulge (least, more, of their length), and how uneven they are (the share of a long one). */
interface Hand { high: number; square: number; full: number; wind: number; stray: number; bump: number; out: readonly [number, number]; uneven: number }
const HANDS: Record<'heap' | 'roll' | 'rag', Hand> = {
  heap: { high: 0.78, square: 2.2, full: 0.6, wind: 0.18, stray: 0.26, bump: 0.55, out: [0.16, 0.24], uneven: 1.7 },
  roll: { high: 0.72, square: 3, full: 0.45, wind: 0.08, stray: 0.2, bump: 0.85, out: [0.2, 0.14], uneven: 0.8 },
  rag: { high: 0.85, square: 1.5, full: 0.9, wind: 0.25, stray: 0.4, bump: 0.4, out: [0.04, 0.36], uneven: 2.2 },
}
/** A roll's height against a heap's; the least length of a bump (px), the least bumps on a cloudlet, the most. */
const ROLL_TALL = 0.7, BUMP_LEAST = 2.2, FEWEST = 3, MOST = 26
/** Where along a bump its points stand. */
const ALONG = [0, 0.04, 0.12, 0.25, 0.4, 0.6, 0.75, 0.88, 0.96]
/** The foot: how far it sags at most (of the height), how much it slants; a ragged one's jag (of the height) and its step (px). */
const SAG = 0.08, SLANT = 0.1, JAG = 0.2, JAG_STEP = 2.2
/** The lit step down from the top (of the height) and the shaded foot's (from the foot), a roll's; the key line's width (px). */
const LIT = 0.32, FOOT = 0.28, ROLL_LIT = 0.42, KEY = 0.55
/** A carved line along a heap's top as on the large clouds' caps: the height (px) it comes in over, its width (px), its strength,
 *  and the share that run the whole top. */
const CARVED = { from: 4, w: 0.62, alpha: 0.6, whole: 0.3 } as const
/** The bumps' arcs inside a cloudlet: the length (px) of a bump that shows one, and the most (of the height), how far in (of its
 *  length) it stands and its size (of the bump's), how far up a bump must face to show one, their strength against the key line,
 *  and the share left off each end. */
const ARC = { from: 5, most: 0.9, in: 0.36, size: 0.8, up: 0.45, line: 0.7, ends: 0.15 } as const
/** Px between the points along a hull; the cells round a place that count as on a cloudlet. */
const STEP = 0.75, NEAR = 2

/** The air the cloudlets stand in: which way the wind carries them (-1 left … 1 right), and how near a place (px down) is (0 far … 1). */
export interface Air { wind: number; near: (y: number) => number }

type Kind = 'heap' | 'roll' | 'rag' | 'band'

export interface Cloudlet {
  /** Its left and right, its foot and the height of its top over it (px). */
  x0: number; x1: number; foot: number; tall: number
  /** Its middle (px), for its light. */
  x: number; y: number
  /** The outline over the foot, from the foot's left end round to its right; the foot under it, left to right (px). */
  top: P[]; base: P[]
  /** Its bumps, each as its points along the outline. */
  bumps: P[][]
  kind: Kind
  seed: number
}

export interface Cloudlets {
  lets: Cloudlet[]
  /** Whether a place (px) is on a piece that is a cloudlet: nothing else is cut or capped there. */
  on: (x: number, y: number) => boolean
  /** The cut grid with the cloudlets' pieces taken out. */
  rest: Grid
}

/** The cut's small pieces as cloudlets, on a grid laid over the frame `x0, y0` with `sx, sy` px a cell; a piece that carries
 *  `caps` enough of its own stays the cut's. */
export function cloudletsOf(edge: Grid, x0: number, y0: number, sx: number, sy: number, seed: number, caps: readonly { x: number; y: number; r: number }[], air: Air): Cloudlets {
  const { cols, rows, at } = edge, { label, pieces } = piecesOf(edge), rest = Float32Array.from(at)
  const cell = (x: number, y: number) => {
    const i = Math.round((x - x0) / sx), j = Math.round((y - y0) / sy)
    return i < 0 || j < 0 || i >= cols || j >= rows ? -1 : j * cols + i
  }
  const capped = new Int32Array(pieces.length)
  for (const { x, y, r } of caps) {
    const n = r < CAPPED.r ? -1 : cell(x, y)
    if (n >= 0 && label[n] >= 0) capped[label[n]]++
  }
  const small = pieces.map(({ cells, i0, i1, j0, j1 }, id) => {
    const w = (i1 - i0 + 1) * sx, h = (j1 - j0 + 1) * sy, area = cells.length * sx * sy
    // A piece at the grid's foot goes on under the eye's level, and one at its sides on past the frame: the cut's own.
    return (h < SMALL_H || area < SMALL_AREA) && !(h > CAPPED.tall && capped[id] >= CAPPED.caps) && w < WIDEST && j1 < rows - 1 && i0 > 0 && i1 < cols - 1
  })
  const lets: Cloudlet[] = []
  pieces.forEach(({ cells, i0, i1 }, id) => {
    if (!small[id]) return
    for (const n of cells) rest[n] = -Math.max(0.01, at[n])
    const let_ = cloudlet(at, cols, cells, i0, i1, x0, y0, sx, sy, seed + id * 7919, air)
    if (let_) lets.push(let_)
  })
  const on = (x: number, y: number) => {
    const ic = Math.round((x - x0) / sx), jc = Math.round((y - y0) / sy)
    for (let j = Math.max(0, jc - NEAR); j <= Math.min(rows - 1, jc + NEAR); j++) for (let i = Math.max(0, ic - NEAR); i <= Math.min(cols - 1, ic + NEAR); i++) {
      const id = label[j * cols + i]
      if (id >= 0 && small[id]) return true
    }
    return false
  }
  return { lets, on, rest: { cols, rows, at: rest } }
}

/** A piece of the cut: its cells (row-major) and the columns and rows it spans. */
export interface Piece { cells: number[]; i0: number; i1: number; j0: number; j1: number }

/** The cut's pieces (the cells over 0 that touch side by side), and each cell's piece (−1 none). */
export function piecesOf(edge: Grid): { label: Int32Array; pieces: Piece[] } {
  const { cols, rows, at } = edge, label = new Int32Array(cols * rows).fill(-1), pieces: Piece[] = [], stack: number[] = []
  for (let start = 0; start < at.length; start++) {
    if (at[start] <= 0 || label[start] >= 0) continue
    const id = pieces.length, piece = { cells: [] as number[], i0: cols, i1: 0, j0: rows, j1: 0 }
    pieces.push(piece)
    label[start] = id
    stack.push(start)
    while (stack.length) {
      const n = stack.pop()!, i = n % cols, j = (n - i) / cols
      piece.cells.push(n)
      piece.i0 = Math.min(piece.i0, i); piece.i1 = Math.max(piece.i1, i); piece.j0 = Math.min(piece.j0, j); piece.j1 = Math.max(piece.j1, j)
      for (const m of [i ? n - 1 : -1, i < cols - 1 ? n + 1 : -1, j ? n - cols : -1, j < rows - 1 ? n + cols : -1]) {
        if (m >= 0 && at[m] > 0 && label[m] < 0) { label[m] = id; stack.push(m) }
      }
    }
  }
  return { label, pieces }
}

/** A piece's cloudlet: its foot where most of its cloud ends below, its height from the piece's own. */
function cloudlet(at: Float32Array, cols: number, cells: readonly number[], i0: number, i1: number, x0: number, y0: number, sx: number, sy: number, seed: number, air: Air): Cloudlet | null {
  // The crossing of the cut between a cell and the next, so that the cloudlet moves as smoothly as the cut does.
  const cross = (a: number, b: number) => (a > 0 && b <= 0 ? a / (a - b) : 0.5)
  const tops = new Float32Array(i1 - i0 + 1).fill(Infinity), feet = new Float32Array(i1 - i0 + 1).fill(-Infinity)
  let weight = 0, sumX = 0, sumY = 0
  for (const n of cells) {
    const i = n % cols, j = (n - i) / cols, k = i - i0
    const up = j ? cross(at[n], at[n - cols]) : 0.5, down = n + cols < at.length ? cross(at[n], at[n + cols]) : 0.5
    tops[k] = Math.min(tops[k], y0 + (j - up) * sy)
    feet[k] = Math.max(feet[k], y0 + (j + down) * sy)
    weight += at[n]; sumX += at[n] * (x0 + i * sx); sumY += at[n] * (y0 + j * sy)
  }
  const xa = x0 + (i0 - 0.5) * sx, xb = x0 + (i1 + 0.5) * sx, wide = xb - xa
  // The foot: the low edge of the piece where it is thickest.
  const order = [...feet].filter(Number.isFinite).sort((a, b) => a - b), foot = order[Math.floor(0.7 * (order.length - 1))]
  const high = [...tops].filter(Number.isFinite), most = foot - Math.min(...high), whole = Math.min(most, SQUAT * wide)
  if (whole < LEAST || wide < 2 * LEAST) return null
  const random = rng(seed), near = air.near(foot), far = 1 - near, pick = random()
  // Far off, low over the horizon, the small pieces are stratus: flat bands and long low rolls, few heaps.
  const kind: Kind = whole < BAND * (1 + FAR_BAND * far) ? 'band'
    : (wide / whole > ROLLS.aspect * (1 - ROLLS.wider * far) && pick < ROLLS.share + ROLLS.far * far) || pick < ROLLS.flat * far * far ? 'roll'
    : whole < RAGS.under && pick > 1 - RAGS.share ? 'rag' : 'heap'
  const tall = kind === 'roll' ? Math.max(BAND, (ROLL_TALL - ROLL_FLAT * far) * whole) : kind === 'band' ? Math.min(whole, BAND + far) : whole, baseAt = footOf(xa, wide, foot, tall, kind, random)
  const cut = kind === 'band' ? { outline: bandTop(xa, wide, tall, baseAt), bumps: [] } : bumpsOf(hullOf(xa, wide, tall, baseAt, HANDS[kind], air.wind, random), tall, HANDS[kind], random)
  const many = Math.max(4, Math.ceil(wide / STEP)), base = Array.from({ length: many + 1 }, (_, k): P => [xa + (k / many) * wide, baseAt(xa + (k / many) * wide)])
  return { x0: xa, x1: xb, foot, tall, x: weight ? sumX / weight : (xa + xb) / 2, y: weight ? sumY / weight : foot - tall / 2, top: cut.outline, base, bumps: cut.bumps, kind, seed }
}

/** The foot along a cloudlet (px down at a place): sagging or slanting a little, a ragged one's torn. */
function footOf(xa: number, wide: number, foot: number, tall: number, kind: Kind, random: () => number): (x: number) => number {
  const sag = kind === 'band' ? 0 : SAG * tall * (1.5 * random() - 0.4), slant = SLANT * tall * 2 * (random() - 0.5)
  const jags = kind === 'rag' ? Array.from({ length: Math.ceil(wide / JAG_STEP) + 2 }, () => JAG * tall * (1.6 * random() - 0.5)) : []
  return (x) => {
    const u = Math.min(1, Math.max(0, (x - xa) / wide))
    let y = foot + sag * Math.sin(Math.PI * u) + slant * (u - 0.5)
    if (jags.length) {
      const g = (u * wide) / JAG_STEP, k = Math.min(jags.length - 2, Math.floor(g))
      y += jags[k] + (jags[k + 1] - jags[k]) * (g - k)
    }
    return y
  }
}

/** A flat band's top: level, rounded down at its ends. */
function bandTop(xa: number, wide: number, tall: number, baseAt: (x: number) => number): P[] {
  const many = Math.max(4, Math.ceil(wide / STEP)), end = Math.min(0.5, (1.2 * tall) / wide)
  return Array.from({ length: many + 1 }, (_, k): P => {
    const u = k / many, off = Math.max(0, Math.abs(2 * u - 1) - (1 - 2 * end)) / (2 * end), x = xa + u * wide
    return [x, baseAt(x) - tall * Math.sqrt(Math.max(0, 1 - off * off))]
  })
}

/** The hull over the foot, left to right: highest at its head, which stands downwind, so that its downwind side is the steeper. */
function hullOf(xa: number, wide: number, tall: number, baseAt: (x: number) => number, hand: Hand, wind: number, random: () => number): P[] {
  const head = Math.min(0.75, Math.max(0.25, 0.5 + hand.wind * wind + hand.stray * (random() - 0.5)))
  const many = Math.max(8, Math.ceil(wide / STEP)), high = hand.high * tall
  return Array.from({ length: many + 1 }, (_, k): P => {
    const u = k / many, v = u < head ? (head - u) / head : (u - head) / (1 - head), x = xa + u * wide
    return [x, baseAt(x) - high * Math.max(0, 1 - v ** hand.square) ** hand.full]
  })
}

/** The hull broken into bumps of uneven length all along it, each bulging out: the outline, and each bump's points. */
function bumpsOf(hull: readonly P[], tall: number, hand: Hand, random: () => number): { outline: P[]; bumps: P[][] } {
  const gone = [0]
  for (let k = 1; k < hull.length; k++) gone.push(gone[k - 1] + Math.hypot(hull[k][0] - hull[k - 1][0], hull[k][1] - hull[k - 1][1]))
  const total = gone[gone.length - 1], room = Math.max(2, Math.floor(total / BUMP_LEAST))
  const many = Math.min(room, MOST, Math.max(FEWEST, Math.round(total / (hand.bump * tall))))
  const widths = Array.from({ length: many }, () => 0.3 + hand.uneven * random() ** 2), sum = widths.reduce((a, b) => a + b, 0)
  let k = 0, run = 0
  const pointAt = (s: number): P => {
    while (k < gone.length - 2 && gone[k + 1] < s) k++
    const u = Math.min(1, Math.max(0, (s - gone[k]) / Math.max(1e-6, gone[k + 1] - gone[k])))
    return [hull[k][0] + (hull[k + 1][0] - hull[k][0]) * u, hull[k][1] + (hull[k + 1][1] - hull[k][1]) * u]
  }
  const ends: P[] = [hull[0]]
  for (const w of widths) { run += w; ends.push(run >= sum ? hull[hull.length - 1] : pointAt((run / sum) * total)) }
  const bumps = widths.map((_, i) => bump(ends[i], ends[i + 1], hand.out[0] + hand.out[1] * random()))
  return { outline: [...bumps.flatMap((b) => b.slice(0, -1)), ends[ends.length - 1]], bumps }
}

/** One bump from `a` to `b`, round at once at both ends, bulging to the left of the way by `out` of its length. */
function bump([ax, ay]: P, [bx, by]: P, out: number): P[] {
  const dx = bx - ax, dy = by - ay
  return [...ALONG, 1].map((u): P => {
    const up = out * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2))
    return [ax + dx * u + dy * up, ay + dy * u - dx * up]
  })
}

/** The cloudlet's outline: round from its foot's left end to its right, then the foot back; `down` moves all of it. */
function trace(path: CanvasPath, { top, base }: Cloudlet, down = 0): void {
  top.forEach(([x, y], i) => (i ? path.lineTo(x, y + down) : path.moveTo(x, y + down)))
  for (let k = base.length - 1; k >= 0; k--) path.lineTo(base[k][0], base[k][1] + down)
  path.closePath()
}

/** The band `deep` px over the foot, and on down past it. */
function footBand(path: CanvasPath, { base, tall }: Cloudlet, deep: number): void {
  base.forEach(([x, y], i) => (i ? path.lineTo(x, y - deep) : path.moveTo(x, y - deep)))
  for (let k = base.length - 1; k >= 0; k--) path.lineTo(base[k][0], base[k][1] + tall)
  path.closePath()
}

/** The arcs inside a cloudlet that the bumps facing up show of their billows: each a smaller copy of its bump, set in under it. */
function arcs(path: CanvasPath, { bumps, tall }: Cloudlet): void {
  for (const all of bumps) {
    const [a, b] = [all[0], all[all.length - 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), cut = Math.round(ARC.ends * (all.length - 1))
    if (len < ARC.from || len > ARC.most * tall) continue
    const pts = all.slice(cut, all.length - cut)
    const nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len
    if (ny > -ARC.up) continue
    const mx = (a[0] + b[0]) / 2 - nx * ARC.in * len, my = (a[1] + b[1]) / 2 - ny * ARC.in * len
    pts.forEach(([x, y], i) => {
      const px = mx + (x - (a[0] + b[0]) / 2) * ARC.size, py = my + (y - (a[1] + b[1]) / 2) * ARC.size
      if (i) path.lineTo(px, py)
      else path.moveTo(px, py)
    })
  }
}

/** A cloudlet printed: its lit top, its own tone stepped under it, a shaded foot, all inside its key line (`line` its strength,
 *  as the large clouds' outline has it) and, on a heap, a carved line along part of its top (`carved`, as their caps have it). */
export function paintCloudlet(ctx: Ctx2D, c: Cloudlet, ink: CapInks, line: number, carved: number): void {
  const shape = new Path2D()
  trace(shape, c)
  if (line > 0.02) {
    // Its outer half alone: none of it is seen through the print.
    const outside = new Path2D()
    outside.rect(c.x0 - 4 * c.tall - 4, c.foot - 2 * c.tall - 4, c.x1 - c.x0 + 8 * c.tall + 8, 3 * c.tall + 8)
    outside.addPath(shape)
    ctx.save()
    ctx.clip(outside, 'evenodd')
    ctx.strokeStyle = css(ink.key, Math.min(1, line))
    ctx.lineWidth = 2 * KEY
    ctx.lineJoin = 'round'
    ctx.stroke(shape)
    ctx.restore()
  }
  ctx.fillStyle = css(ink.lit)
  ctx.fill(shape)
  ctx.save()
  ctx.clip(shape)
  const step = new Path2D()
  trace(step, c, Math.max(0.6, (c.kind === 'roll' ? ROLL_LIT : LIT) * c.tall))
  ctx.fillStyle = css(ink.local)
  ctx.fill(step)
  if (c.kind !== 'band') {
    const band = new Path2D()
    footBand(band, c, FOOT * c.tall)
    ctx.fillStyle = css(ink.shade)
    ctx.fill(band)
  }
  if (line > 0.02 && c.kind !== 'rag') {
    const inner = new Path2D()
    arcs(inner, c)
    ctx.strokeStyle = css(ink.key, Math.min(1, ARC.line * line))
    ctx.lineWidth = KEY
    ctx.stroke(inner)
  }
  ctx.restore()
  if (c.kind === 'heap' && c.tall > CARVED.from && carved > 0.05) {
    const random = rng(c.seed + 1), last = c.top.length - 1, cut = random() < CARVED.whole ? [0.04, 0.96] : [0.1 + 0.3 * random(), 0.9 - 0.3 * random()]
    const cutLine = new Path2D()
    carve(cutLine, c.top.slice(Math.round(cut[0] * last), Math.round(cut[1] * last)), CARVED.w * Math.min(1.25, 0.6 + c.tall / 26), c.seed, 1)
    ctx.fillStyle = css(ink.key, CARVED.alpha * carved)
    ctx.fill(cutLine)
  }
}
