import { COVER } from '../../../../data/land/grid'
import { linearRgbToSrgb } from '../../../model/landRadiance'
import type { NearStripForm } from '../../../model/nearStrip'
import { shadowBeam } from '../../../model/planeField'
import { labOf, rgbOfLab, toLinear, toSrgb } from '../../../model/tone'
import type { LayerOf, RGB } from '../../../model/types'
import { fractal, rng } from '../../shared/base/core'
import { css, type Ctx2D, type PaintEnv } from '../../shared/base/hand'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import { mapInk, type ReceiverBrush, type ReceiverInk } from '../../shared/land/receiverBrush'
import { stripMarks, type StripMark } from '../../shared/land/stripMarks'
import { footSnow, modelGround, smoothed, stripShade } from '../../shared/land/stripShade'
import { carve, type P } from '../kit/carve'
import { CUT_LINE } from '../kit/lines'
import { kept } from '../kit/kept'
import { pigment } from '../kit/palette'
import type { Grain } from '../kit/printGrain'
import { dayOf } from './air'
import { stepped, type GroundInk, type InkAt } from './groundInk'
import { printStripCuts } from './midCuts'
import { PATCH, patchInk } from './patches'
import type { Ground } from './pots'

/*
 * The foreground strip under the modelled land (`sceneBox.ts`) as the print cuts a foreground: the ground at the eye's
 * feet as the line of sight meets it (`model/nearStrip.ts`), a block for each cover the ground holds there (a field, a
 * scrub, a built yard, bare rock, water), its edges where the cover's edges fall on the ground, so they open and close
 * with the ground's own perspective; each block in two or three inks of the ground's light on its slopes (a hillside in
 * front of the eye in its lit or shade ink); a few broad drifts of the patchwork's inks on the ground, as large as the
 * ground they cover; and the marks the cover holds (shrubs, stones, tufts) at their true size, each cut into the ground it
 * stands in: a key under its foot, the ground's ink over its base, its cast laid from its foot along the ground. The inks
 * are the foot's (the hand's look at the plane's foot), so the strip meets the plane in its own colours. Nothing is added
 * that the cover does not hold. Pure: seeded by the plane.
 */

/** Over how many px of the plane above the strip blends in (as the model's grid starts: `STRIP_SEAM`). */
const SEAM = 4
/** Across, how far (texel columns) each side the hand's look at the foot is smoothed, and the most it turns a channel. */
const WIDE = 14, LOOK = 1.35
/**
 * The receding bands the strip is cut in, their edges down it (a share of its height: thin far, broad near), how far an
 * edge wanders (px, at the top and the bottom) and over what length (px), and the bands' alternate step of value.
 */
const BANDS = [0, 0.07, 0.17, 0.31, 0.5, 0.74, 1] as const, WANDER = [0.8, 4] as const, WANDER_PX = 46, BAND_STEP = 0.035
/** How much of each band is the foot's own ink (the first is the foot carried on; then its ground's own). */
const FOOT_SHARE = [1, 0.45, 0.12] as const
/** How far (strip columns) each side a band's ink is smoothed across, twice: covers give way softly along the band. */
const ACROSS = 4
/** The drifts: how many per 100 px of width at most, their size on the ground (m, across) and flattening, their steps of value. */
const DRIFTS = 3, DRIFT_M = [5, 14] as const, DRIFT_STEP = { dry: 0.05, lush: -0.06, alpha: 0.85 } as const
/** The bokashi: from how far down the strip it starts, and its step of value at the bottom. */
const BOKASHI = { from: 0.2, by: -0.1, alpha: 1 } as const
/**
 * The marks' inks as steps of their ground's (value, and a turn toward leaf for a shrub); a shrub's lit cap; the key under a
 * foot; a cast's step under the whole beam.
 */
const SHRUB = { by: -0.2, green: 0.03 } as const, CAP = 0.075, KEY = -0.28, STONE = 0.12, TUFT = -0.14, CAST = -0.24
/** How high each kind stands (of its radius): its cast runs that far for a lamp at 45°. */
const TALL = { scrub: 1.2, stone: 0.55, tuft: 1.6, gravel: 0.3 } as const
/** By night only shrubs this large (px) stand, as silhouettes. */
const NIGHT_LEAST = 2.5
const SEED = 7121

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const ground = (ink: ReceiverInk, key: number): GroundInk => ({ key, ink, level: 0, air: 0, light: 1, shown: 1 })

/** A place's ink on the strip: its cover, its inks (lit, shade), the key the plank grain and the marks' inks know it by. */
interface Block { cover: number; ink: ReceiverInk; key: number }

/** Prints the strip under the near plane's foot (`desc.strip`) on the targets, from its ground and the plane's printed foot. */
export function printStrip(targets: readonly Ctx2D[], brush: ReceiverBrush, desc: LayerOf<'plane'>, t: PlaneTexelCtx, plane: Ground,
  inkAt: InkAt, env: PaintEnv, grain?: Grain): void {
  const strip = desc.strip, lit = desc.light.litField.strip
  if (!strip || !lit || lit.cols !== strip.near.cols || lit.rows !== strip.near.rows) return
  const { bounds } = desc, top = strip.top, bottom = bounds.y + bounds.h, form = strip.near
  if (bottom - top < 1) return
  const seed = desc.grain.seed + SEED, white = footSnow(t)
  const column = (x: number) => Math.max(0, Math.min(t.wPx - 1, Math.floor((x - t.bounds.x) / t.texel)))
  const model = stripShade(form, desc.light.litField, lit.grid, bounds.x, bounds.w, (x) => white[column(x)])
  const look = footLook(t, inkAt, top)
  const bands = bandsOf(form, model, look, t, inkAt, bounds.x, bounds.w, top, bottom, seed)
  // The bands, each its ground's inks along it, laid as one image a target.
  printBands(targets, env, bands, bounds.x, bounds.w, top, bottom)
  const blockAt = (x: number, y: number) => bands.blockAt(x, y)
  const main = blockAt(bounds.x + bounds.w / 2, (top + bottom) / 2)
  targets.forEach((ctx) => grain?.(ctx, { x: bounds.x, y: top - SEAM, w: bounds.w, h: bottom - top + SEAM }, null, main.key))
  drifts(brush, form, blockAt, bounds.x, bounds.w, top, bottom, seed)
  bokashi(targets, ground(main.ink, main.key), bounds.x, bounds.w, top + BOKASHI.from * (bottom - top), bottom)
  // The foot's rills and rock benches carried on down the strip, in its inks (`midCuts.ts`).
  printStripCuts(targets, brush, desc, t, plane, (x, y) => { const b = blockAt(x, y); return ground(b.ink, b.key) }, top - SEAM)
  // The marks the cover holds, true to their size, the farther first.
  const placed = placedMarks([desc.key, bounds.x, bounds.w, top, bottom].join('|'),
    () => stripMarks(form, 0, (x) => white[column(x)], bounds.x, bounds.w, top, seed, ['tuft', 'stone', 'scrub']))
  printMarks(brush, desc, form, placed, blockAt, bounds.x, bounds.w)
}

/**
 * The hand's look at the plane's foot, by texel column: the ink the foot was printed in against the model's colour of the
 * same ground under the same light, per channel in linear light (lit, and on the shade target), smoothed wide.
 */
function footLook(t: PlaneTexelCtx, inkAt: InkAt, top: number) {
  const cols = t.wPx, lit = new Float32Array(cols * 3).fill(1), shade = new Float32Array(cols * 3).fill(1), diffuse = shadowBeam(t.litField)
  const ratio = (a: number, b: number) => Math.min(LOOK, Math.max(1 / LOOK, toLinear(a) / Math.max(1e-4, toLinear(b))))
  for (let i = 0; i < cols; i++) {
    const x = t.bounds.x + (i + 0.5) * t.texel, y = Math.min(top, t.footY[i]) - 1.2
    const [inkLit, inkShade] = inkAt(x, y).ink, ma = modelGround(t, i, x, y), mb = modelGround(t, i, x, y, diffuse)
    for (let c = 0; c < 3; c++) { lit[i * 3 + c] = ratio(inkLit[c], ma[c]); shade[i * 3 + c] = ratio((inkShade ?? inkLit)[c], mb[c]) }
  }
  return { lit: smoothed(lit, cols, 3, WIDE), shade: smoothed(shade, cols, 3, WIDE) }
}

/** The node nearest a css px of the strip. */
function nodeAt(form: NearStripForm, x0: number, width: number, x: number, y: number) {
  const c = Math.max(0, Math.min(form.cols - 1, Math.round((x - x0) / width * (form.cols - 1))))
  const r = Math.max(0, Math.min(form.rows - 1, Math.round((y - form.y0) / form.dy)))
  return r * form.cols + c
}

/** The strip's bands: their inks (sRGB 0…1, lit and shade, by band and strip column) and where their edges run. */
interface Bands {
  cols: number; lit: Float32Array[]; shade: Float32Array[]
  /** The y of band `b`'s top edge at x (b ≥ 1; band 0 starts at the seam). */
  edge: (b: number, x: number) => number
  blockAt: (x: number, y: number) => Block
}

/**
 * The strip cut in receding bands, as the print cuts a foreground: each band, along it, in its ground's colour there (the
 * model's under the ground's light, turned by the foot's look; a cover giving way to the next softly along the band), the
 * first the foot's own inks carried on, the bands a step lighter and darker in turn. Its edges wander a little, as a
 * knife follows the ground's lie.
 */
function bandsOf(form: NearStripForm, model: { lit: Float32Array; shade: Float32Array }, look: { lit: Float32Array; shade: Float32Array },
  t: PlaneTexelCtx, inkAt: InkAt, x0: number, width: number, top: number, bottom: number, seed: number): Bands {
  const { cols, rows } = form, H = bottom - top, B = BANDS.length - 1, step = width / Math.max(1, cols - 1)
  const texelOf = (c: number) => Math.max(0, Math.min(t.wPx - 1, Math.floor((x0 + c * step - t.bounds.x) / t.texel)))
  const foot = [new Float32Array(cols * 3), new Float32Array(cols * 3)]
  for (let c = 0; c < cols; c++) {
    const ink = inkAt(x0 + c * step, top - 1.2).ink
    for (let ch = 0; ch < 3; ch++) { foot[0][c * 3 + ch] = toLinear(ink[0][ch]); foot[1][c * 3 + ch] = toLinear((ink[1] ?? ink[0])[ch]) }
  }
  const lit: Float32Array[] = [], shade: Float32Array[] = []
  for (let b = 0; b < B; b++) {
    const ya = top + BANDS[b] * H, yb = top + BANDS[b + 1] * H
    let r0 = Math.max(0, Math.ceil((ya - form.y0) / form.dy)), r1 = Math.min(rows - 1, Math.floor((yb - form.y0) / form.dy))
    if (r1 < r0) r0 = r1 = Math.max(0, Math.min(rows - 1, Math.round(((ya + yb) / 2 - form.y0) / form.dy)))
    const share = FOOT_SHARE[b] ?? 0, by = 1 + (b % 2 ? BAND_STEP : -BAND_STEP) * (b ? 1 : 0)
    const out = [lit, shade].map((_, target) => {
      const from = target ? model.shade : model.lit, part = target ? look.shade : look.lit, mean = new Float32Array(cols * 3)
      for (let c = 0; c < cols; c++) {
        const i = texelOf(c)
        for (let r = r0; r <= r1; r++) for (let ch = 0; ch < 3; ch++) mean[c * 3 + ch] += toLinear(from[(r * cols + c) * 3 + ch]) * part[i * 3 + ch] / (r1 - r0 + 1)
      }
      const soft = smoothed(smoothed(mean, cols, 3, ACROSS), cols, 3, ACROSS), ink = new Float32Array(cols * 3)
      for (let c = 0; c < cols; c++) {
        const rgb = [0, 1, 2].map((ch) => toSrgb((soft[c * 3 + ch] * (1 - share) + foot[target][c * 3 + ch] * share) * by)) as unknown as RGB
        const own = share >= 1 ? rgb : pigment(rgb)
        for (let ch = 0; ch < 3; ch++) ink[c * 3 + ch] = own[ch]
      }
      return ink
    })
    lit.push(out[0]); shade.push(out[1])
  }
  const edge = (b: number, x: number) => {
    const z = BANDS[b], wander = WANDER[0] + (WANDER[1] - WANDER[0]) * z
    return top + z * H + wander * 2 * (fractal(seed + 31 * b, x, 0.5, 1 / WANDER_PX, 1, 2) - 0.5)
  }
  const bandOf = (x: number, y: number) => {
    let b = 0
    while (b < B - 1 && y >= edge(b + 1, x)) b++
    return b
  }
  const blocks = new Map<number, Block>()
  const blockAt = (x: number, y: number): Block => {
    const b = bandOf(x, y), c = Math.max(0, Math.min(cols - 1, Math.round((x - x0) / step))), bucket = Math.round(c / 3), key = SEED + b * 4096 + bucket
    let block = blocks.get(key)
    if (!block) {
      const cc = Math.min(cols - 1, bucket * 3), at = (a: Float32Array) => [a[cc * 3], a[cc * 3 + 1], a[cc * 3 + 2]] as unknown as RGB
      const r = Math.max(0, Math.min(rows - 1, Math.round((y - form.y0) / form.dy)))
      blocks.set(key, block = { cover: form.cover[r * cols + cc], ink: [at(lit[b]), at(shade[b])], key })
    }
    return block
  }
  return { cols, lit, shade, edge, blockAt }
}

/** The bands printed as one image a target at the device px: each px its band's ink along it (read between columns), the seam's rows fading in over the foot. */
function printBands(targets: readonly Ctx2D[], env: PaintEnv, bands: Bands, x0: number, width: number, top: number, bottom: number) {
  const scale = Math.max(1, Math.min(2, Math.round(env.scale)))
  const y0 = Math.floor(top) - SEAM, W = Math.ceil(width) * scale, H = Math.ceil(bottom - y0) * scale
  if (W < 1 || H < 1) return
  const { cols } = bands, B = bands.lit.length, step = width / Math.max(1, cols - 1)
  const scratches = targets.map(() => env.canvas(W, H)), images = scratches.map((sc) => sc.ctx.createImageData(W, H))
  const edges = Array.from({ length: B }, (_, b) => {
    const e = new Float32Array(W)
    for (let xx = 0; xx < W; xx++) e[xx] = b ? bands.edge(b, x0 + (xx + 0.5) / scale) : -Infinity
    return e
  })
  for (let xx = 0; xx < W; xx++) {
    const x = x0 + (xx + 0.5) / scale, gx = Math.min(cols - 1.001, Math.max(0, (x - x0) / step)), c = Math.floor(gx), tx = gx - c
    let b = 0
    for (let jj = 0; jj < H; jj++) {
      const y = y0 + (jj + 0.5) / scale
      while (b < B - 1 && y >= edges[b + 1][xx]) b++
      const alpha = 255 * clamp01((y - (top - SEAM)) / SEAM), o = (jj * W + xx) * 4
      for (let target = 0; target < images.length; target++) {
        const ink = target ? bands.shade[b] : bands.lit[b], data = images[target].data
        for (let ch = 0; ch < 3; ch++) data[o + ch] = 255 * (ink[c * 3 + ch] + (ink[c * 3 + 3 + ch] - ink[c * 3 + ch]) * tx)
        data[o + 3] = alpha
      }
    }
  }
  targets.forEach((ctx, target) => {
    scratches[target].ctx.putImageData(images[target], 0, 0)
    ctx.drawImage(scratches[target].canvas as CanvasImageSource, x0, y0, W / scale, H / scale)
  })
}

/**
 * The drifts of the patchwork's inks on the ground, broad and flat: each laid where the ground is open (not a yard, a field
 * or water), as large as the ground it covers there (metres across, its depth foreshortened as the ground's is).
 */
function drifts(brush: ReceiverBrush, form: NearStripForm, blockAt: (x: number, y: number) => Block, x0: number, width: number, top: number, bottom: number, seed: number) {
  const r = rng(seed)
  for (let n = 0, many = Math.round(DRIFTS * width / 100); n < many; n++) {
    const x = x0 + r() * width, y = top + 2 + r() * (bottom - top - 2), block = blockAt(x, y), lush = r() < 0.5, size = r(), shape = seed + n
    const name = COVER[block.cover]
    if (name === 'crop' || name === 'water' || name === 'none') continue
    const k = nodeAt(form, x0, width, x, y), m = Math.max(0.5, form.dist[k]), mx = m * form.radPerPx
    const below = form.dist[Math.min(form.cols * form.rows - 1, k + form.cols)], my = Math.max(mx, Math.abs(m - below) / form.dy)
    const wM = DRIFT_M[0] + (DRIFT_M[1] - DRIFT_M[0]) * size, w = wM / mx, h = wM * 0.45 / my
    if (w < 6 || h < 0.8) continue
    const path = brush.path()
    lens(path, x, y, Math.min(w, width * 0.6), Math.min(h, 14), shape)
    const ink = mapInk(block.ink, (rgb) => patchInk(rgb, lush ? PATCH.lush : PATCH.dry))
    brush.fill(stepped(ground(ink, block.key), lush ? DRIFT_STEP.lush : DRIFT_STEP.dry), DRIFT_STEP.alpha)
  }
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

const placedMarks = kept<ReturnType<typeof stripMarks>>(4)

/** The beam the marks cast by: across and toward the eye (a unit of the cast's run), its run for a unit of height, its dark. */
function beamOf(desc: LayerOf<'plane'>): { across: number; toward: number; run: number; dark: number } | null {
  const lamp = desc.lamp, { eSun, eMoon, eSky } = desc.light.litField
  if (!lamp || lamp.altitude <= 2) return null
  const own = lamp.body === 'sun' ? eSun[1] : 0.7 * eMoon[1], share = own / Math.max(1e-4, own + eSky[1])
  if (share < 0.15) return null
  // Where the lamp stands across the view: straight ahead, the casts fall toward the eye; to a side, across it.
  const turned = (lamp.x - desc.bounds.x - desc.bounds.w / 2) / Math.max(1, desc.bounds.w) * Math.PI * 1.2
  const alt = lamp.altitude * Math.PI / 180
  return { across: -Math.sin(turned), toward: Math.cos(turned), run: Math.min(4, Math.cos(alt) / Math.sin(alt)), dark: Math.min(1, share * 1.2) }
}

/**
 * The marks, each part of every mark in one fill an ink: its cast on the ground from its foot (foreshortened as the ground
 * is), the key under its foot where it meets the ground, its body (a shrub's crown, a stone's dome, a tuft's blades), a
 * shrub's lit cap, and the ground's own ink over its base, so it stands in the ground rather than on it.
 */
function printMarks(brush: ReceiverBrush, desc: LayerOf<'plane'>, form: NearStripForm, placed: ReturnType<typeof stripMarks>,
  blockAt: (x: number, y: number) => Block, x0: number, width: number) {
  const dark = 1 - dayOf(linearRgbToSrgb(desc.light.litField.hazeLin)), beam = dark < 0.5 ? beamOf(desc) : null, wide = CUT_LINE.near
  const all: { kind: 'tuft' | 'stone' | 'scrub'; m: StripMark }[] = []
  for (const kind of ['tuft', 'stone', 'scrub'] as const) for (const m of placed.get(kind) ?? []) {
    if (dark >= 0.5 && !(kind === 'scrub' && m.r > NIGHT_LEAST)) continue
    all.push({ kind, m })
  }
  all.sort((a, b) => a.m.y - b.m.y)
  // Gathered by ink: each part over all the marks on one block.
  const groups = new Map<number, typeof all>()
  for (const mark of all) {
    const key = blockAt(mark.m.x, mark.m.y).key
    const g = groups.get(key)
    if (g) g.push(mark)
    else groups.set(key, [mark])
  }
  for (const group of groups.values()) {
    const block = blockAt(group[0].m.x, group[0].m.y), at = ground(block.ink, block.key)
    const fill = (part: (path: CanvasPath, kind: string, m: StripMark) => boolean, ink: ReceiverInk) => {
      const path = brush.path()
      let any = false
      for (const { kind, m } of group) any = part(path, kind, m) || any
      if (any) brush.fill(ink, 1)
    }
    if (beam) fill((path, kind, m) => {
      if (kind === 'tuft' || m.r < 1) return false
      const k = nodeAt(form, x0, width, m.x, m.y), mx = Math.max(0.05, form.dist[k] * form.radPerPx)
      const below = form.dist[Math.min(form.cols * form.rows - 1, k + form.cols)], my = Math.max(mx, Math.abs(form.dist[k] - below) / form.dy)
      castOf(path, m, TALL[kind as 'scrub' | 'stone'] * beam.run, beam.across, beam.toward * mx / my, kind === 'stone')
      return true
    }, stepped(at, CAST * beam.dark))
    fill((path, kind, m) => { if (kind === 'tuft') return false; seatOf(path, m, kind === 'stone'); return true }, stepped(at, KEY))
    const shrubInk = mapInk(stepped(at, SHRUB.by + (dark > 0.5 ? -0.25 : 0)), (rgb) => leaf(rgb, group[0].m.green))
    fill((path, kind, m) => { if (kind !== 'scrub') return false; shrub(path, m); return true }, shrubInk)
    if (dark < 0.5) fill((path, kind, m) => { if (kind !== 'scrub' || m.r < 1.6) return false; cap(path, m); return true },
      mapInk(stepped(at, SHRUB.by + CAP), (rgb) => leaf(rgb, group[0].m.green)))
    fill((path, kind, m) => { if (kind !== 'stone') return false; stone(path, m); return true }, stepped(at, STONE))
    fill((path, kind, m) => { if (kind !== 'tuft') return false; tuft(path, m, wide); return true }, stepped(at, TUFT, -0.3))
    // The ground's own ink over the base of each crown and stone: it stands in the ground.
    fill((path, kind, m) => { if (kind === 'tuft' || m.r < 1.2) return false; lip(path, m, kind === 'stone'); return true }, block.ink)
  }
}

/** An ink turned toward leaf by its ground's green. */
function leaf(rgb: RGB, green: number): RGB {
  const lab = labOf(rgb), k = SHRUB.green * (0.5 + 0.5 * green)
  return pigment(rgbOfLab({ l: lab.l, a: lab.a - k, b: lab.b + k * 0.4 }), -0.4)
}

/**
 * A mark's cast on the ground: a flat pool from under its foot out along the beam, `run` its run (of its radius) across
 * and toward the eye, foreshortened as the ground is (`toward` already so), as wide as the mark across.
 */
function castOf(path: CanvasPath, { x, y, r }: StripMark, run: number, across: number, toward: number, low: boolean) {
  const dx = across * run * r, dy = toward * run * r, half = r * (low ? 0.8 : 0.9)
  const cx = x + dx / 2, cy = y + dy / 2 - r * 0.08, rx = half + Math.abs(dx) / 2, ry = Math.max(r * 0.14, Math.abs(dy) / 2 + r * 0.1)
  path.moveTo(cx + rx, cy)
  path.quadraticCurveTo(cx + rx, cy + ry, cx, cy + ry)
  path.quadraticCurveTo(cx - rx, cy + ry, cx - rx, cy)
  path.quadraticCurveTo(cx - rx, cy - ry, cx, cy - ry)
  path.quadraticCurveTo(cx + rx, cy - ry, cx + rx, cy)
  path.closePath()
}

/** The key where a mark meets the ground: a thin lens under its foot, as wide as it. */
function seatOf(path: CanvasPath, { x, y, r }: StripMark, low: boolean) {
  const w = r * (low ? 0.75 : 0.95), h = Math.max(0.5, r * 0.16)
  path.moveTo(x - w, y)
  path.quadraticCurveTo(x, y - h, x + w, y)
  path.quadraticCurveTo(x, y + h * 1.4, x - w, y)
  path.closePath()
}

/** The ground's ink over a mark's base: a low, ragged lens across its foot (grass and soil about it). */
function lip(path: CanvasPath, { x, y, r, s }: StripMark, low: boolean) {
  const rand = rng(s + 11), w = r * (low ? 0.8 : 1.02), h = r * (low ? 0.1 : 0.16)
  path.moveTo(x - w, y + h * 0.2)
  path.quadraticCurveTo(x - w * 0.5, y - h * (0.6 + 0.6 * rand()), x - w * 0.1, y - h * 0.3)
  path.quadraticCurveTo(x + w * 0.4, y - h * (0.6 + 0.6 * rand()), x + w, y + h * 0.2)
  path.quadraticCurveTo(x, y + h * 0.9, x - w, y + h * 0.2)
  path.closePath()
}

/** A shrub: a lumpy crown of three or four lobes, wider than high, its foot round and low (no flat box's base). */
function shrub(path: CanvasPath, { x, y, r, s }: StripMark) {
  const rand = rng(s), lobes = 3 + Math.floor(rand() * 2), w = r, h = r * (1.05 + 0.35 * rand())
  path.moveTo(x - w, y - h * 0.05)
  for (let k = 0; k < lobes; k++) {
    const u0 = k / lobes, u1 = (k + 1) / lobes, peak = h * (0.75 + 0.25 * Math.sin(Math.PI * (u0 + u1) / 2)) * (0.85 + 0.3 * rand())
    const xa = x - w + 2 * w * u0, xb = x - w + 2 * w * u1, xm = (xa + xb) / 2
    path.quadraticCurveTo(xm - (xb - xa) * 0.35, y - peak * 1.2, xm, y - peak)
    path.quadraticCurveTo(xm + (xb - xa) * 0.35, y - peak * 1.1, xb, y - h * 0.45 * Math.sin(Math.PI * u1) - (k === lobes - 1 ? h * 0.05 : 0))
  }
  path.quadraticCurveTo(x + w * 0.6, y + r * 0.08, x, y + r * 0.06)
  path.quadraticCurveTo(x - w * 0.6, y + r * 0.08, x - w, y - h * 0.05)
  path.closePath()
}

/** The lit cap over a shrub: its crown's upper part toward the light, a flat crescent. */
function cap(path: CanvasPath, { x, y, r }: StripMark) {
  const w = r * 0.62, h = r * 1.15, cx = x - r * 0.12
  path.moveTo(cx - w, y - h * 0.62)
  path.quadraticCurveTo(cx - w * 0.6, y - h * 1.12, cx + w * 0.2, y - h * 1.06)
  path.quadraticCurveTo(cx + w * 0.8, y - h * 1.0, cx + w * 0.9, y - h * 0.78)
  path.quadraticCurveTo(cx + w * 0.1, y - h * 0.86, cx - w, y - h * 0.62)
  path.closePath()
}

/** A stone: a low dome bedded in the ground, a facet higher on one side. */
function stone(path: CanvasPath, { x, y, r, s, tone }: StripMark) {
  const rand = rng(s), w = r * (0.85 + 0.3 * tone), h = r * (0.45 + 0.25 * rand()), tilt = (rand() - 0.5) * h * 0.5
  const pts: P[] = [[x - w, y], [x - w * 0.75, y - h * 0.6 - tilt], [x - w * 0.1, y - h - tilt * 0.3], [x + w * 0.6, y - h * 0.75 + tilt], [x + w, y - h * 0.05]]
  pts.forEach(([px, py], k) => (k ? path.lineTo(px, py) : path.moveTo(px, py)))
  path.quadraticCurveTo(x, y + h * 0.12, x - w, y)
  path.closePath()
}

/** A tuft: three to five blades fanned from one foot, the middle the tallest, bent the way the wind took them. */
function tuft(path: CanvasPath, { x, y, r, s }: StripMark, wide: number) {
  const rand = rng(s), blades = 3 + Math.floor(rand() * 3), h = r * 1.7, lean = rand() - 0.5
  for (let k = 0; k < blades; k++) {
    const fan = blades > 1 ? k / (blades - 1) - 0.5 : 0, tall = h * (1 - 0.45 * Math.abs(fan) * 2) * (0.8 + 0.4 * rand())
    const foot: P = [x + fan * r * 0.5, y], tip: P = [x + fan * r * 1.4 + lean * r * 0.6, y - tall]
    carve(path, [foot, [(foot[0] + tip[0]) / 2 + lean * r * 0.15, (foot[1] + tip[1]) / 2], tip], Math.max(wide * 0.8, r * 0.16), s + k, 0.9)
  }
}
