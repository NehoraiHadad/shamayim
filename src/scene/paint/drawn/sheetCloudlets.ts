import { rng } from '../shared/base/core'
import { css, type Ctx2D } from '../shared/base/hand'
import type { CapInks } from './cloudInks'
import type { Grid } from './kit/contour'

/*
 * The small clouds of a broken sheet as the print cuts them: a piece of the cut too small to carry caps of its own is no
 * shape of the model's outline but a cloudlet in the hand of the large ones: a few billows on a flat foot, lit on their
 * tops over a shaded foot, inside a key line; the smaller and farther, the fewer billows, and the thinnest a flat band. It
 * stands where its piece of the model's cloud stands, as wide, as tall as its middle (never taller than it is wide).
 * Pure: the cut grid and the seed.
 */

/** A piece is small (a cloudlet) under this height or this area (px, px²), and never over this width (px): a far bank stays the cut's. */
const SMALL_H = 34, SMALL_AREA = 2000, WIDEST = 150
/** A piece taller than this (px) with this many caps on it, each this large (px), is a cloud of the print's own. */
const CAPPED = { tall: 20, caps: 3, r: 4.5 } as const
/** A cloudlet's height against its width at most, and the height under which it is a flat band; the shortest kept (px). */
const SQUAT = 0.5, BAND = 3, LEAST = 1.2
/** Billows: a middle one's radius against the height, an end one's against that, how far apart they stand (of a radius), the most. */
const RADIUS = 0.56, END_R = 0.72, APART = 1.3, MANY = 12
/** How far a billow strays (of the spacing), an end one's height against the middle's, and the least crown (of its radius): a dome, no plate. */
const STRAY = 0.3, LOW = 0.66, DOME = 0.8
/** A billow's width against its height (a radius across of its radius up). */
const OVAL = 1.18
/** The smaller billows on a large one's shoulders: the radius (px) it has them from, the share of shoulders that do, their size
 *  (of its radius), where they stand across (of its half width), how far under its crown they sit and over it they rise (of theirs). */
const SHOULDER = { from: 4.5, share: 0.6, r: 0.42, at: 0.62, under: 0.2, over: 0.55 } as const
/** The lit step down from the top (of the height) and the shaded foot's (from the foot); the key line (px) at most and of the height. */
const LIT = 0.3, FOOT = 0.26, LINE = 0.75, LINE_OF = 0.1
/** The height (px) over which a cloudlet shows its billows' arcs inside it, their strength against the key line, how far (px) in
 *  they must run, the share of a half turn left off each end, and the steps along one. */
const ARCS = 7, ARC_LINE = 0.7, ARC_IN = 0.8, ARC_FROM = 0.12, ARC_STEPS = 24
/** Px between the points along a top; the cells round a place that count as on a cloudlet. */
const STEP = 0.75, NEAR = 2

export interface Cloudlet {
  /** Its left and right, its foot and the height of its top over it (px). */
  x0: number; x1: number; foot: number; tall: number
  /** Its middle (px), for its light. */
  x: number; y: number
  /** The top's points left to right (px); the foot closes it. */
  top: [number, number][]
  /** Its billows: the middle of each across, its radius and how high its crown stands over the foot (px). */
  billows: Billow[]
  band: boolean
}

interface Billow { x: number; r: number; crown: number }

export interface Cloudlets {
  lets: Cloudlet[]
  /** Whether a place (px) is on a piece that is a cloudlet: nothing else is cut or capped there. */
  on: (x: number, y: number) => boolean
  /** The cut grid with the cloudlets' pieces taken out. */
  rest: Grid
}

/** The cut's small pieces as cloudlets, on a grid laid over the frame `x0, y0` with `sx, sy` px a cell; a piece that carries
 *  `caps` enough of its own stays the cut's. */
export function cloudletsOf(edge: Grid, x0: number, y0: number, sx: number, sy: number, seed: number, caps: readonly { x: number; y: number; r: number }[]): Cloudlets {
  const { cols, rows, at } = edge, label = new Int32Array(cols * rows).fill(-1), pieces: { cells: number[]; i0: number; i1: number; j0: number; j1: number }[] = []
  const rest = Float32Array.from(at), stack: number[] = []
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
    const let_ = cloudlet(at, cols, cells, i0, i1, x0, y0, sx, sy, seed + id * 7919)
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

/** A piece's cloudlet: its foot where most of its cloud ends below, its top from the piece's own heights. */
function cloudlet(at: Float32Array, cols: number, cells: readonly number[], i0: number, i1: number, x0: number, y0: number, sx: number, sy: number, seed: number): Cloudlet | null {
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
  // The foot: the low edge of the piece where it is thickest, level.
  const order = [...feet].filter(Number.isFinite).sort((a, b) => a - b), foot = order[Math.floor(0.7 * (order.length - 1))]
  const high = [...tops].filter(Number.isFinite), most = foot - Math.min(...high)
  const tall = Math.min(most, SQUAT * wide)
  if (tall < LEAST || wide < 2 * LEAST) return null
  const random = rng(seed), band = tall < BAND
  const heightAt = (x: number) => {
    const k = Math.min(tops.length - 1, Math.max(0, Math.round((x - xa) / sx - 0.5)))
    return Number.isFinite(tops[k]) ? Math.min(tall, foot - tops[k]) : 0
  }
  const billows = band ? [] : billowsOf(xa, wide, tall, heightAt, random), top = band ? bandTop(xa, wide, tall, foot) : billowTop(billows, foot)
  return { x0: xa, x1: xb, foot, tall, x: weight ? sumX / weight : (xa + xb) / 2, y: weight ? sumY / weight : foot - tall / 2, top, billows, band }
}

/** A flat band's top: level, rounded down at its ends. */
function bandTop(xa: number, wide: number, tall: number, foot: number): [number, number][] {
  const many = Math.max(4, Math.ceil(wide / STEP)), end = Math.min(0.5, (1.2 * tall) / wide)
  return Array.from({ length: many + 1 }, (_, k): [number, number] => {
    const u = k / many, off = Math.max(0, Math.abs(2 * u - 1) - (1 - 2 * end)) / (2 * end)
    return [xa + u * wide, foot - tall * Math.sqrt(Math.max(0, 1 - off * off))]
  })
}

/** A cloudlet's billows: round, across it, the middle ones the tallest, the ends lower and resting on the foot. */
function billowsOf(xa: number, wide: number, tall: number, heightAt: (x: number) => number, random: () => number): Billow[] {
  const rb = RADIUS * tall, re = END_R * rb, many = Math.max(1, Math.min(MANY, 1 + Math.round((wide - 2 * OVAL * re) / (APART * OVAL * rb))))
  const apart = many > 1 ? (wide - 2 * OVAL * re) / (many - 1) : 0
  // Of two, one leads: a cloudlet has a head, never a pair of buns.
  const out: Billow[] = [], lead = Math.floor(random() * 2)
  for (let k = 0; k < many; k++) {
    const u = many > 2 ? k / (many - 1) : many === 2 ? (k === lead ? 0.5 : k) : 0.5
    const middle = 1 - Math.abs(2 * u - 1), end = many > 1 && (k === 0 || k === many - 1) && middle < 1
    const r = Math.max(end ? re : rb, (0.55 * apart) / OVAL) * (end ? 0.9 : 0.8 + 0.4 * middle) * (0.9 + 0.25 * random())
    const x = many > 1 ? xa + OVAL * re + k * apart + (end ? 0 : STRAY * apart * (random() - 0.5)) : xa + wide / 2
    const own = Math.max(0.5 * tall, Math.min(tall, heightAt(x))) * (end ? LOW : 0.72 + 0.28 * middle) * (0.9 + 0.1 * random())
    const crown = Math.min(tall, Math.max(own, DOME * r))
    out.push({ x, r, crown })
    // A large billow's shoulders break into smaller ones, as the large clouds' caps do.
    if (end || r < SHOULDER.from) continue
    for (const side of [-1, 1]) {
      if (random() > SHOULDER.share) continue
      const small = SHOULDER.r * r * (0.8 + 0.4 * random())
      out.push({ x: x + side * SHOULDER.at * OVAL * r, r: small, crown: Math.min(tall, crown - SHOULDER.under * r + SHOULDER.over * small) })
    }
  }
  return out
}

/** The top the billows make together. */
function billowTop(billows: readonly Billow[], foot: number): [number, number][] {
  const from = Math.min(...billows.map((b) => b.x - OVAL * b.r)), to = Math.max(...billows.map((b) => b.x + OVAL * b.r))
  const steps = Math.max(4, Math.ceil((to - from) / STEP)), out: [number, number][] = []
  for (let k = 0; k <= steps; k++) {
    const x = from + ((to - from) * k) / steps
    let h = 0
    for (const b of billows) {
      const dx = x - b.x
      const u = dx / (OVAL * b.r)
      if (u * u < 1) h = Math.max(h, b.crown - b.r + b.r * Math.sqrt(1 - u * u))
    }
    out.push([x, foot - Math.max(0, h)])
  }
  return out
}

/** The cloudlet's outline: its top, then its level foot. */
function trace(path: CanvasPath, { top, foot }: Cloudlet, down = 0): void {
  top.forEach(([x, y], i) => (i ? path.lineTo(x, y + down) : path.moveTo(x, y + down)))
  path.lineTo(top[top.length - 1][0], foot + down)
  path.lineTo(top[0][0], foot + down)
  path.closePath()
}

/** Where a billow's own top runs inside the cloudlet (under the outline): the arcs a large one shows of its billows. */
function arcs(path: CanvasPath, { billows, top, foot }: Cloudlet): void {
  const from = top[0][0], step = (top[top.length - 1][0] - from) / (top.length - 1)
  const outline = (x: number) => top[Math.min(top.length - 1, Math.max(0, Math.round((x - from) / step)))][1]
  for (const { x, r, crown } of billows) {
    const cy = foot - crown + r
    let open = false
    for (let k = 0; k <= ARC_STEPS; k++) {
      const a = Math.PI * (1 + ARC_FROM + ((1 - 2 * ARC_FROM) * k) / ARC_STEPS), px = x + OVAL * r * Math.cos(a), py = cy + r * Math.sin(a)
      const inside = py > outline(px) + ARC_IN && py < foot - ARC_IN
      if (inside && open) path.lineTo(px, py)
      else if (inside) path.moveTo(px, py)
      open = inside
    }
  }
}

/** A cloudlet printed: its lit top, its own tone stepped under it, a level shaded foot, all inside its key line (`line` its strength). */
export function paintCloudlet(ctx: Ctx2D, c: Cloudlet, ink: CapInks, line: number): void {
  const shape = new Path2D()
  trace(shape, c)
  const width = Math.min(LINE, Math.max(0.5, LINE_OF * c.tall + 0.35))
  if (line > 0.02) {
    // Its outer half alone: none of it is seen through the print.
    const outside = new Path2D()
    outside.rect(c.x0 - 4 * c.tall - 4, c.foot - 2 * c.tall - 4, c.x1 - c.x0 + 8 * c.tall + 8, 3 * c.tall + 8)
    outside.addPath(shape)
    ctx.save()
    ctx.clip(outside, 'evenodd')
    ctx.strokeStyle = css(ink.key, Math.min(1, line))
    ctx.lineWidth = 2 * width
    ctx.lineJoin = 'round'
    ctx.stroke(shape)
    ctx.restore()
  }
  ctx.fillStyle = css(ink.lit)
  ctx.fill(shape)
  ctx.save()
  ctx.clip(shape)
  const step = new Path2D()
  trace(step, c, Math.max(0.6, LIT * c.tall))
  ctx.fillStyle = css(ink.local)
  ctx.fill(step)
  if (!c.band) {
    ctx.fillStyle = css(ink.shade)
    ctx.fillRect(c.x0 - c.tall, c.foot - FOOT * c.tall, c.x1 - c.x0 + 2 * c.tall, c.tall)
  }
  if (c.tall > ARCS && line > 0.02) {
    const inner = new Path2D()
    arcs(inner, c)
    ctx.strokeStyle = css(ink.key, Math.min(1, ARC_LINE * line))
    ctx.lineWidth = width
    ctx.stroke(inner)
  }
  ctx.restore()
}
