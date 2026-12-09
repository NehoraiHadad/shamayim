import { smoothstep } from '../../../domain/smoothstep'
import { hashId } from '../../../data/landmarks/hash'
import { rowValues } from '../../model/rowValues'
import type { LayerOf, RGB } from '../../model/types'
import { carryDown, rowsBelow } from '../shared/cloud/belowEye'
import { css, type Ctx2D, type PaintEnv } from '../shared/base/hand'
import { capTop, paintCap, traceCap, traceTop } from './cloudCaps'
import { billows } from './billows'
import { capInks, printed } from './cloudInks'
import { traceOver, type Frame, type Grid } from './kit/contour'
import { sheetCaps } from './sheetCaps'
import { onGrid, sizeAt } from './sheetCap'
import { cloudletsOf, paintCloudlet } from './sheetCloudlets'
import { cutOf, nearAt, type Cut, type Eased } from './sheetEdge'
import { levelFeet } from './sheetFoot'
import { fieldAt, type SheetField } from './sheetField'
import { sheetLight, type SheetLight } from './sheetLight'
import { moonlit, moonOf, nightLight, nightSteps, stepped } from './sheetNight'

/*
 * A broken sheet as a print: the model's cloud as one block with capped edges and a scalloped foot, its light wiped over the
 * whole of it, each cap lit on its top, inside a key line. Where the cloud is, how much of it and every tone are the model's. Pure: the desc and
 * the scratch surface from `env`.
 */

type Sheet = LayerOf<'cloudSheet'>
/** How opaque the print lies at a place of the field's grid, the air before it counted. */
type Opaque = (gx: number, gy: number) => number

/** The print's opacity over its thin and its thick cloud. */
const THIN = 0.86, THICK = 0.95
/** Sky px per cell of its light, and how far (px) out from the edge that is laid: over what its caps reach. */
const WASH = 6, REACH = 30
/** The key line (px, half of it behind the block), its strength, and what of it a far cloud keeps. */
const LINE = 1.1, STRONG = 0.5, FAR = 0.15
/** How far in (of its size) a cap no longer reaches over the edge. */
const OUTER = 1.4
/** Where in its mass a cloudlet's light is read (1 top … −1 foot). */
const LET_SIDE = 0.25
/** The wind's speed (px/s) a cloudlet leans with wholly. */
const BLOWS = 4
/** The shade band along every underside of the cut: the strength of its shade ink over the block's own, how deep it is against the
 *  hand's size there (least and most, px), what of the field's foot it keeps clear of and how far (px) past that the cut is read
 *  as going on, how wide the cone under it that must be clear (px across a px down), and the nearness (`nearAt`) it comes in over. */
const UNDER = { strong: 0.3, deep: 0.5, least: 2, most: 8, clear: 3, past: 40, cone: 1.1, far: [0.15, 0.4] } as const
/** By night, the step along the tops: the brightest channel of a sheet's light under which it is all night's and over which it
 *  is day's, its depth against the hand's size, its strength and what the moon adds to it; how far the mass's
 *  own billows move its light, their size (of the hand's own), and what of that their shaded sides take; the light (as a block
 *  stands for it) under which a cap's top is dimmed, and to what share. */
const MOONLIT = { dark: [0.42, 0.7], deep: 0.7, strong: 0.35, moon: 0.45, relief: 0.6, size: 0.7, calm: 0.35, heads: 0.7, dim: 0.3 } as const
/** How much calmer the night's wash is under its steps. */
const NIGHT_CALM = 0.6
/** The steps of the key line's fade down the sky. */
const STEPS = 12

/** Prints it at its share (`open`); `beneath` lays what is not printed, over the key line and under the print. */
export function printSheet(ctx: Ctx2D, desc: Sheet, read: Eased, env: PaintEnv, open: number, beneath: () => void): void {
  const { f } = read, seed = hashId(desc.id)
  const cut = cutOf(read, seed)
  if (!cut.edge.at.some((v) => v > 0)) return beneath()
  const all = sheetCaps(desc, read, cut, seed), { cols, rows } = cut.edge
  const sx = f.width / (cols - 1), sy = f.height / (rows - 1)
  const lets = cloudletsOf(cut.edge, f.x0, f.y0, sx, sy, seed, all, { wind: windOf(desc), near: (y) => nearAt(f, onGrid(f, 0, y).gy) })
  const feet = levelFeet(lets.rest, f.x0, f.y0, sx, sy)
  const dark = 1 - smoothstep(MOONLIT.dark[0], MOONLIT.dark[1], Math.max(...desc.lit)), moon = dark > 0.02 ? moonOf(desc) : 0
  // By night the moon's light on the tops is cut a step paler: every ink of the print takes it, the caps' too.
  const lit0 = sheetLight(desc, read), light = moon ? { ...lit0, t: moonlit(lit0.t, moon, dark) } : lit0, { t } = light, caps = all.filter((cap) => !lets.on(cap.x, cap.y) && !feet.gone(cap.x, cap.y))
  const tops = caps.map(capTop), key = new Path2D()
  const air = desc.through ? rowValues(desc.ys, desc.through, 1) : () => 1
  const opaque: Opaque = (gx, gy) => air(f.y0 + (gy / (f.rows - 1)) * f.height) * (THIN + (THICK - THIN) * Math.min(1, fieldAt(read.alpha, f.cols, f.rows, gx, gy)))
  const { grid, frame } = outline(f, feet.grid, desc.below)
  traceOver(key, grid, 0, frame)
  const block = new Path2D(key)
  // The cut as it would go on past the field's foot: where the field ends, a piece has no underside of its own.
  const past = outline(f, feet.grid, (desc.below ?? 0) + UNDER.past)
  caps.forEach((cap, i) => {
    if (cut.inside(cap.x, cap.y) > OUTER * cap.r) return
    traceCap(block, cap, tops[i])
    traceTop(key, tops[i])
  })
  const alpha = ctx.globalAlpha * open
  ctx.save()
  ctx.strokeStyle = keyOf(ctx, f, (near, y) => css(t.key, THICK * air(y) * STRONG * open * t.line * (FAR + (1 - FAR) * near)))
  ctx.lineWidth = LINE
  ctx.stroke(key)
  // The line is the mass's outline alone: none of it is seen through a thin print.
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fill(block)
  ctx.restore()
  beneath()
  // What the level feet took off goes from under the print too: no soft leg is left hanging under a thin one.
  if (feet.legs) {
    const legs = new Path2D()
    traceOver(legs, feet.legs, 0, { x: f.x0, y: f.y0, w: f.width, h: f.height })
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fill(legs)
    ctx.restore()
  }
  ctx.save()
  ctx.globalAlpha = alpha
  // By night the mass's own billows step its light broadly, so that a dark deck still reads as cloud.
  const head = dark > 0.02 ? billows(seed) : null
  const relief = head ? (x: number, y: number) => {
    // The shaded side kept calm: a moonlit top over a dark foot, never a stain.
    const lift = head((x - f.x0) / MOONLIT.size, (y - f.y0) / MOONLIT.size).light
    return MOONLIT.relief * dark * (lift > 0 ? lift : MOONLIT.calm * lift)
  } : undefined
  // By night the light the blocks are cut from; the wash under them is calm, the blocks carry the light.
  const night = relief ? nightLight(f, cut, (x, y) => { const at = onGrid(f, x, y); return light.at(at.gx, at.gy, cut.sideAt(x, y)) }, relief) : null
  /** The light of what lies over the block at a px: by night its block's, flat. */
  const over = (x: number, y: number, own: number) => (night && dark > 0.5 ? stepped(night(x, y), moon) : own)
  /** How far a cap's top stands in the light: by night a cap in the shaded blocks is barely lit, so no row of lit heads freckles the dark. */
  const crestOf = (u: number) => (night && dark > 0.5 && u < MOONLIT.heads ? MOONLIT.dim * light.crest : light.crest)
  const wash = blockOf(read, cut, light, opaque, env, desc.below, undefined, 1 - NIGHT_CALM * dark), ink = ctx.createPattern(wash as CanvasImageSource, 'no-repeat')
  if (ink) {
    const a = f.width / (wash.width - 1), d = f.height / (washRows(f) - 1)
    ink.setTransform({ a, d, e: f.x0 - 0.5 * a, f: f.y0 - 0.5 * d })
    ctx.fillStyle = ink
    ctx.fill(block)
    // A soft half-tone step of the shade along the undersides, over the block's own ink, as the large clouds' foot shade is.
    ctx.globalAlpha = alpha * UNDER.strong
    edgeBand(ctx, block, f, past, css(t.shade), 1, UNDER.deep)
    if (night) {
      // By night the light is cut in a few flat blocks of value, and the moon's along the tops.
      nightSteps(ctx, block, desc, read, cut, t, night, moon, alpha * dark)
      ctx.globalAlpha = alpha * dark * (MOONLIT.strong + MOONLIT.moon * moon)
      edgeBand(ctx, block, f, past, css(t.lit), -1, MOONLIT.deep, true)
    }
    ctx.globalAlpha = alpha
  }
  for (const c of lets.lets) {
    const at = onGrid(f, c.x, c.y), u = over(c.x, c.y, light.at(at.gx, at.gy, LET_SIDE)), inks = capInks(t, u, crestOf(u)), under = (rgb: RGB) => light.under(rgb, at.gx, at.gy)
    ctx.globalAlpha = alpha * air(c.foot) * THICK
    const near = nearAt(f, at.gy)
    paintCloudlet(ctx, c, { lit: under(inks.lit), local: under(inks.local), shade: under(inks.shade), key: inks.key }, STRONG * t.line * (FAR + (1 - FAR) * near), t.line * near)
  }
  caps.forEach((cap, i) => {
    if (!cap.lit) return
    const u = over(cap.x, cap.y, light.at(cap.gx, cap.gy, cap.side)), inks = capInks(t, u, crestOf(u)), under = (rgb: RGB) => light.under(rgb, cap.gx, cap.gy)
    ctx.globalAlpha = alpha * cap.lit * opaque(cap.gx, cap.gy)
    paintCap(ctx, cap, tops[i], { lit: under(inks.lit), local: under(inks.local), shade: under(inks.shade), key: inks.key }, t.line * nearAt(f, cap.gy))
  })
  ctx.restore()
}

/** The cut's grid and where it lies, gone on `below` px under eye level as it is there. */
function outline(f: SheetField, edge: Grid, below?: number): { grid: Grid; frame: Frame } {
  const { cols, rows } = edge, more = rowsBelow(below, f.height, rows), frame = { x: f.x0, y: f.y0, w: f.width, h: f.height + (more * f.height) / (rows - 1) }
  if (!more) return { grid: edge, frame }
  const at = new Float32Array(cols * (rows + more))
  at.set(edge.at)
  carryDown(at, cols, rows, more)
  return { grid: { cols, rows: rows + more, at }, frame }
}

/** Which way the wind carries the sheet (-1 left … 1 right), and how hard. */
function windOf({ speeds }: Sheet): number {
  const mean = speeds?.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0
  return Math.max(-1, Math.min(1, mean / BLOWS))
}

const washRows = (f: SheetField) => Math.ceil(f.height / WASH) + 1

/** The key line's ink down the sky. */
function keyOf(ctx: Ctx2D, f: SheetField, ink: (near: number, y: number) => string) {
  const down = ctx.createLinearGradient(0, f.y0, 0, f.y0 + f.height)
  for (let n = 0; n <= STEPS; n++) down.addColorStop(n / STEPS, ink(nearAt(f, (n / STEPS) * (f.rows - 1)), f.y0 + (n / STEPS) * f.height))
  return down
}

/** Where the cut ends below (`up` 1), or above (−1), a band of `ink` `deep` of the hand's size there, laid inside the block: a
 *  second printing, flat as a cut block's. The band is read off the cut's own grid: a place inside it with none of it that far
 *  below (above), nor that far aslant within a cone, so that a side that slants keeps none. */
function edgeBand(ctx: Ctx2D, block: Path2D, f: SheetField, { grid, frame }: { grid: Grid; frame: Frame }, ink: string, up: 1 | -1, deep: number, open = false) {
  const { cols, rows, at } = grid, sx = frame.w / (cols - 1), sy = frame.h / (rows - 1), band = new Float32Array(at.length).fill(-1)
  const read = (i: number, j: number) => {
    // `open`: the cloud goes on over the field's top (that edge is the picture's, not the cloud's).
    if (j < 0 && open) j = 0
    if (j < 0 || j > rows - 1) return -1
    const i0 = Math.max(0, Math.min(cols - 1, Math.floor(i))), j0 = Math.floor(j), j1 = Math.min(rows - 1, j0 + 1), u = j - j0
    const i1 = Math.min(cols - 1, i0 + 1), v = Math.max(0, Math.min(1, i - i0))
    const top = at[j0 * cols + i0] + (at[j0 * cols + i1] - at[j0 * cols + i0]) * v, foot = at[j1 * cols + i0] + (at[j1 * cols + i1] - at[j1 * cols + i0]) * v
    return top + (foot - top) * u
  }
  let any = false
  for (let j = 0; j < rows; j++) {
    const y = frame.y + j * sy
    if (y > f.y0 + f.height - UNDER.clear) break
    const gy = Math.min(f.rows - 1, Math.max(0, ((y - f.y0) / f.height) * (f.rows - 1)))
    // Far off it thins out: a far row's small holes would be dashes.
    const raw = deep * sizeAt(f, gy) * smoothstep(UNDER.far[0], UNDER.far[1], nearAt(f, gy)), by = raw < 1 ? 0 : Math.min(UNDER.most, Math.max(UNDER.least, raw))
    if (!by) continue
    const down = (up * by) / sy, aside = (UNDER.cone * by) / sx
    for (let i = 0; i < cols; i++) {
      const n = j * cols + i
      if (at[n] <= 0) continue
      band[n] = Math.min(at[n], -Math.max(read(i, j + down), read(i - aside, j + down), read(i + aside, j + down)))
      any ||= band[n] > 0
    }
  }
  if (!any) return
  // On out past the cut, as far again: the caps that hang over its edge take the band too, as far as the block goes.
  const reach = Math.ceil(UNDER.most / sy), held = Float32Array.from(band)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const n = j * cols + i
    for (let k = 1; k <= reach; k++) {
      const m = n - up * k * cols
      if (m >= 0 && m < band.length) held[n] = Math.max(held[n], band[m])
    }
  }
  const shape = new Path2D()
  traceOver(shape, { cols, rows, at: held }, 0, frame)
  ctx.save()
  ctx.clip(block)
  ctx.fillStyle = ink
  ctx.fill(shape)
  ctx.restore()
}

/** The block's one printing of ink, as opaque as it lies at each place, as far out as its caps may reach, and `below` px on;
 *  `relief` moves the light at a place. */
function blockOf({ f }: Eased, { inside, sideAt }: Cut, { at, under, t }: SheetLight, opaque: Opaque, env: PaintEnv, below?: number, relief?: (x: number, y: number) => number, spread = 1) {
  const cols = Math.ceil(f.width / WASH) + 1, rows = washRows(f), more = rowsBelow(below, f.height, rows)
  const { canvas, ctx } = env.canvas(cols, rows + more), image = ctx.createImageData(cols, rows + more)
  for (let j = 0; j < rows; j++) {
    const v = j / (rows - 1), gy = v * (f.rows - 1), y = f.y0 + v * f.height
    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1), gx = u * (f.cols - 1), x = f.x0 + u * f.width, n = (j * cols + i) * 4
      if (inside(x, y) < -REACH) continue
      const rgb = under(printed(t, 0.5 + spread * (at(gx, gy, sideAt(x, y)) - 0.5) + (relief ? relief(x, y) : 0)), gx, gy)
      for (let m = 0; m < 3; m++) image.data[n + m] = Math.round(rgb[m] * 255)
      image.data[n + 3] = Math.round(255 * opaque(gx, gy))
    }
  }
  carryDown(image.data, cols * 4, rows, more)
  ctx.putImageData(image, 0, 0)
  return canvas
}
