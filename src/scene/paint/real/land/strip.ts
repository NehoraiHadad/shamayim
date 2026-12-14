import { COVER_WATER } from '../../../../data/land/grid'
import type { NearStripForm } from '../../../model/nearStrip'
import { shadowBeam } from '../../../model/planeField'
import { toLinear, toSrgb } from '../../../model/tone'
import type { LayerOf, PlaneLitField, RGB } from '../../../model/types'
import { fractal } from '../../shared/base/core'
import type { Ctx2D, PaintEnv, Scratch } from '../../shared/base/hand'
import { samplePlaneTexel, shadeTexelSrgb, type OwnGround, type PlaneTexelCtx } from '../../shared/land/planeTexel'
import type { GroundForm } from './groundForm'
import { castDark, type MarkLight } from './marks'
import { paintStripMid } from './midLight'
import { footSnow, modelGround, smoothed, stripShade } from '../../shared/land/stripShade'
import { FORMS, holdsOf, stripMarks, type StripKind, type StripMark } from '../../shared/land/stripMarks'

/*
 * The foreground strip under the modelled land (`sceneBox.ts`): the ground at the eye's feet as the line of sight meets it
 * (`model/nearStrip.ts`), each column a bearing and each row a distance, from the near ground's own heights and cover. Its
 * colour is that ground's (its cover's albedo there, lit by its own slope as the plane's ground is lit, the hand's look
 * carried over from the plane's foot in each column), so a field, a scrub, a built yard or bare rock shows as it lies and
 * a hillside in front of the eye is near and steep where a plain recedes flat. Over it, the ground's small form at its true
 * size (patches, mottle, the swells the sun rakes, all fixed to the ground and so seen in perspective), and the marks its
 * cover holds (stones, scrub, tufts of grass), each as large as it is at its distance and sitting in the ground: a tight
 * dark where it meets it, its cast laid from its foot. Snow lies over it as it lies at the foot. Nothing is added that the
 * cover does not hold. Pure: seeded by the plane.
 *
 * Painted as the plane's marks are (`marks.ts`): the ground's colour (a small image a frame, from the strip's grid), and
 * over it two images of the ground's own form at the device px, an overlay (its patches, grit, the swells the sun rakes,
 * the marks' lit sides) and a multiply (the marks' bodies, their casts, the bare ground under thin snow). Those are the
 * land's and the light's, not the frame's: built for the strip's ground once, then for each step of the light (`Step`).
 */

/** How many px over the land's foot the strip blends in (the seam: `STRIP_SEAM` in the model), the foot rows (texels) the hand's look is read from, and every how many columns. */
const SEAM = 4, FOOT_ROWS = 2, FOOT_STEP = 5
/** Across, how far (texel columns) each side the hand's look at the foot is smoothed (a look, not a column of the foot drawn down). */
const WIDE = 14
/** The foot's painted colour: smoothed across this many texel columns each side, and carried this many css px down the strip. */
const FOOT_SPREAD = 4, FOOT_BLEND = 14
/** The most the hand's look may turn a channel from the model's colour (either way). */
const LOOK = 1.35
/** The most the hand's look turns a channel about its mean (its hue). */
const LOOK_HUE = 1.08
/** The ground's small form, sized on the ground (m): its soil patches, the lay of grass and stone in them, its mottle, its swells and a snow drift's. */
const PATCH_M = 3.2, LAY_M = 1.5, MOTTLE_M = 0.45, SWELL_M = 1.6, DRIFT_M = 3.5, BARE_M = 0.6
/** The patches of green and of bare soil in the ground (m), and the turn of a channel by a unit of them (+ greener). */
const VEG_M = 1.1, GREENER: RGB = [-0.35, 0.2, -0.55], BARER: RGB = [0.3, 0.1, -0.25]
/** A unit of `GREENER` as the foot's green is measured (g − (r + b)/2, a share of the value). */
const HUE_GREEN = 0.2 + 0.45
/** The foot's texture: its last texel rows read, the columns each side its spread is taken over. */
const TEX_ROWS = 6, TEX_SPREAD = 8
/** The strip's first rows (css px, below the seam) its texture is matched on, the most it is turned, how much it grows to the eye. */
const TOP_ROWS = 6, GAIN_MOST = 2.6, HUE_MOST = 1.6, NEARER_GROW = 0.35
/** How much deeper than wide a px of the ground is drawn at the strip's top and at its bottom. */
const FLAT = [2.0, 1.15] as const
/**
 * A form shows whole as far as it is larger than this many px; smaller, only `GRAIN_PART` of it, as the ground's grain (a
 * far ground still has a grain at the screen's px, but its patches no longer read as patches).
 */
const RESOLVED = [0.8, 2.6] as const, GRAIN_PART = 0.35
/** The patches' strength (a share of the ground's value), the grit's (at the screen's px), and its size (device px). */
const PATCHY = 0.16, GRIT = 0.15, GRIT_PX = 0.8
/** The salt and pepper of the ground (its pale grit, as the plane's detail lays it): how much of it, how strong; its dark crumbs fewer and softer. */
const SPECKS = 0.24, SPECKED = 0.2, CRUMBS = 0.3, CRUMBED = 0.14
/** The mottle's strength and the scrub's dark blots in it. */
const MOTTLED = 0.16, BLOT = 0.3
/** The swells' slope gain (a unit of their height over their size) and the sun's rake of them, a drift's more. */
const SWELL_GAIN = 0.035, SWELL_RAKE = 15, DRIFT_RAKE = 2
/** How much the sky's light shows the swells' hollows (by their cupping), on bare ground and under snow; the most a swell turns its light. */
const CUP = 0.8, CUP_SNOW = 1.6, TURN_MOST = 0.32
/** How much of the ground's small form an even sky shows (of the sun's). */
const EVEN = 0.55
/** The share of the ground's light the sky gives (what a swell turned from the sun keeps). */
const SKY_PART = 0.4
/** A snow hollow's shade is the sky's: bluer (per channel, of the darkening it takes). */
const SNOW_SHADE: RGB = [1, 0.92, 0.72]
/** Thin snow: the bare ground showing (a factor on the mean of snow and ground), and the snow round it lifted by this. */
const BARE_TINT: RGB = [0.56, 0.5, 0.42], SNOW_LIFT = 0.45
/** The tints (of the ground's own) of soil, dry grass and bare stone, as in the plane's form (`groundForm.ts`). */
const SOIL: RGB = [1.07, 0.97, 0.88], GRASS: RGB = [1.06, 1.07, 0.86], BARE: RGB = [0.94, 0.94, 0.95]

/** A scrub crown's tints (its body's multiply) where green and where dry, how far its lit leaves come back, its sky-lit top. */
const CROWN: RGB = [0.34, 0.44, 0.3], CROWN_DRY: RGB = [0.44, 0.44, 0.38], LEAF_LIT = 1.3, CROWN_SKY = 0.18
/** A lit leaf's lift (an overlay over its crown's dark: a share of the ground's value), a tuft's dark foot. */
const LEAF_LIFT = 0.55, TUFT_FOOT = 0.4
/** How much of the marks' dark an even sky leaves (of the sun's). */
const QUIET = 0.6
/** A stone's lit top (an overlay lift), its sunny face, its shaded side's dark (multiply), the soft dark of its contact with the ground. */
const STONE_TOP = 0.5, STONE_SKY = 0.16, STONE_SHADE = 0.42, CONTACT = 0.45
/** The dark where a crown or a tuft meets the ground (under it, as wide as its foot and a sliver deep): what it stands in. */
const SEATED = 0.5
/**
 * A cast shadow's length (of a mark's radius) for the sun's own `long`, how much of the sun it takes, its longest (of
 * `long`); the casts' image laid at this much of the beam's dark (`castDark`); its blue kept this share more (the sky's).
 */
const CAST_LONG = 1.6, CAST = 0.62, CAST_MOST = 4.5, CAST_LAY = 1.45, CAST_BLUE = 0.9
const SEED = 4421

/** The light's steps the marks' casts are built for: the shadows' bearing (deg), length and fall. */
const STEP = { deg: 12, long: 1 / 3, fall: 1 / 10 } as const
/** The sun's fall across the screen the marks' lit sides are laid for (between two, each at its share). */
const FACES = [-1, -0.5, 0, 0.5, 1] as const
/** The slope overlays' gain: 2·S − 1 is this times the slope. */
const SLOPE = SWELL_RAKE * (1 - SKY_PART)
/** The rake's tint on bare ground: a sunlit side's lift warm (the sun's colour on soil), a shaded side's dark cooler (the sky's fill). */
const SUNNY: RGB = [1.15, 1, 0.7], SHADY: RGB = [1.08, 1, 0.85]

type Body = StripMark

/** The strip's ground, the land's and not the hour's (kept with the plane's ground form). */
interface Land {
  /** The strip's box in css px (from `x0`, `y0`, `w` × `h`) and its images' (`W` × `H` device px, `d` a css px). */
  x0: number; y0: number; w: number; h: number; W: number; H: number; d: number
  /** The ground's own factor on its colour per channel at each device px, and the seam's alpha by device row. */
  tone: Float32Array; alpha: Uint8ClampedArray
  /** The swells' slope (across, along) and cupping at each device px, and the snow's share there. */
  slope: Float32Array; snowAt: Float32Array
  /** Where thin snow leaves the ground bare (0 … 1) at each device px, and the snow there. */
  bare: Float32Array; white: Float32Array
  /** The marks placed on the ground. */
  marks: Map<StripKind, Body[]>
  /** The px the marks' bodies cover (no cast falls over its own mark). */
  owned: Uint8Array
  /** The ground's own form's images, the marks' built for steps of the light, their casts', and the colour image. */
  fixed?: Fixed; casts: Map<string, Scratch>; base?: { scratch: Scratch; image: ImageData }
}
interface Fixed { tone: Scratch; slope: [Scratch, Scratch, Scratch, Scratch]; cup: Scratch; bare?: Scratch; marks: Scratch
  /** The marks' lit sides: under the sky, under the sun, and toward a sun at each of `FACES` (its fall across). */
  sky: Scratch; sun: Scratch; faces: Scratch[] }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth01 = (lo: number, hi: number, v: number) => { const k = clamp01((v - lo) / (hi - lo)); return k * k * (3 - 2 * k) }
function hash(a: number, b: number): number {
  let h = Math.imul(a * 374761393 + b * 668265263, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Paints the strip under the near plane's foot on each target (the shade target in its beam), from its ground
 * (`desc.strip.near`), its light (`litField.strip`), the plane's painted foot (`t`, `own`: the hand's look) and its marks' light.
 */
export function paintRealStrip(ctx: Ctx2D, desc: LayerOf<'plane'>, env: PaintEnv, t: PlaneTexelCtx, own: OwnGround, ground: GroundForm, light: MarkLight): void {
  const strip = desc.strip, lit = desc.light.litField.strip
  if (!strip || !lit || lit.cols !== strip.near.cols || lit.rows !== strip.near.rows) return
  const top = strip.top, bottom = desc.bounds.y + desc.bounds.h
  if (bottom - top < 1) return
  const d = Math.max(1, Math.min(2, Math.round(env.scale)))
  const form = strip.near, white = footSnow(t)
  const land = landOf(form, t, own, ground, top, bottom, d, desc.grain.seed, white)
  const look = handLook(t, own)
  const colour = stripColour(form, t, desc.light.litField, lit.grid, look, white, top)
  const targets = env.shade ? [[ctx, false], [env.shade, true]] as const : [[ctx, false]] as const
  for (const [target, shaded] of targets) {
    paintBase(target, env, form, land, shaded ? colour.shade : colour.lit, top, desc.bounds.w)
    paintForm(target, env, land, light, shaded)
  }
  // The foot's middle-scale form carried on down the strip (`midLight.ts`).
  paintStripMid(targets, t, desc, ground, light, env, Math.min(1, env.hand.grain))
}

/**
 * The hand's look at the plane's foot, by texel column: how the hand's painted colour there (its own ground, lit) stands
 * to the model's colour of the same ground under the same light, per channel in linear light (lit, and in the shade's
 * beam), smoothed wide. The strip's own colour is turned by it, so it meets the foot in the hand's colour.
 */
function handLook(t: PlaneTexelCtx, own: OwnGround) {
  const { wPx: cols, hPx: rows, bounds, texel, footY } = t, diffuse = shadowBeam(t.litField)
  const lit = new Float32Array(cols * 3).fill(1), shade = new Float32Array(cols * 3).fill(1), rho: [number, number, number] = [0, 0, 0]
  const footLit = new Float32Array(cols * 3), footShade = new Float32Array(cols * 3)
  const ratio = (a: number, b: number) => Math.min(LOOK, Math.max(1 / LOOK, toLinear(a) / Math.max(1e-4, toLinear(b))))
  for (let i = 0; i < cols; i = i + FOOT_STEP < cols || i === cols - 1 ? i + FOOT_STEP : cols - 1) {
    const x = bounds.x + (i + 0.5) * texel
    const l: number[] = [0, 0, 0], s: number[] = [0, 0, 0]
    for (let k = 0; k < FOOT_ROWS; k++) {
      const y = footY[i] - (k + 0.5) * texel, j = Math.max(0, Math.min(rows - 1, Math.floor((y - bounds.y) / texel))), n = j * cols + i
      own.rho(n, rho)
      const hand = samplePlaneTexel(t, i, x, y, rho), turned = own.turn(n, i, hand)
      const a = shadeTexelSrgb(t, hand, turned), b = shadeTexelSrgb(t, hand, Math.min(1, turned), diffuse)
      // The model's own colour of that ground: its palette cell, under the field's light alone.
      const ma = modelGround(t, i, x, y), mb = modelGround(t, i, x, y, diffuse)
      for (let c = 0; c < 3; c++) {
        l[c] += ratio(a[c], ma[c]) / FOOT_ROWS; s[c] += ratio(b[c], mb[c]) / FOOT_ROWS
        footLit[i * 3 + c] += toLinear(a[c]) / FOOT_ROWS; footShade[i * 3 + c] += toLinear(b[c]) / FOOT_ROWS
      }
    }
    for (let c = 0; c < 3; c++) { lit[i * 3 + c] = l[c]; shade[i * 3 + c] = s[c] }
  }
  for (let i = 0; i < cols - 1; i++) {
    if (i % FOOT_STEP === 0) continue
    const l = i - (i % FOOT_STEP), r = Math.min(cols - 1, l + FOOT_STEP), k = (i - l) / (r - l)
    for (let c = 0; c < 3; c++) {
      lit[i * 3 + c] = lit[l * 3 + c] + (lit[r * 3 + c] - lit[l * 3 + c]) * k
      shade[i * 3 + c] = shade[l * 3 + c] + (shade[r * 3 + c] - shade[l * 3 + c]) * k
      footLit[i * 3 + c] = footLit[l * 3 + c] + (footLit[r * 3 + c] - footLit[l * 3 + c]) * k
      footShade[i * 3 + c] = footShade[l * 3 + c] + (footShade[r * 3 + c] - footShade[l * 3 + c]) * k
    }
  }
  return { lit: hueHeld(smoothed(lit, cols, 3, WIDE)), shade: hueHeld(smoothed(shade, cols, 3, WIDE)),
    footLit: smoothed(footLit, cols, 3, FOOT_SPREAD), footShade: smoothed(footShade, cols, 3, FOOT_SPREAD) }
}

/**
 * The hand's look kept to its value and a little of its hue: the foot's ground is not the strip's (a green hillside's
 * foot over a town's yards), so its hue turns the strip's colour by at most `LOOK_HUE` a channel about its mean.
 */
function hueHeld(look: Float32Array): Float32Array {
  for (let i = 0; i < look.length; i += 3) {
    const mean = (look[i] + look[i + 1] + look[i + 2]) / 3
    for (let c = 0; c < 3; c++) look[i + c] = mean * Math.min(LOOK_HUE, Math.max(1 / LOOK_HUE, look[i + c] / mean))
  }
  return look
}

/** The strip's colour at each node (sRGB bytes, four a node), lit and in the shade's beam: the model's, turned by the hand's look at the foot. */
function stripColour(form: NearStripForm, t: PlaneTexelCtx, f: PlaneLitField, grid: Uint8Array, look: ReturnType<typeof handLook>, white: Float32Array, top: number) {
  const column = (x: number) => Math.max(0, Math.min(t.wPx - 1, Math.floor((x - t.bounds.x) / t.texel)))
  const model = stripShade(form, f, grid, t.bounds.x, t.bounds.w, (x) => white[column(x)])
  const { cols, rows } = form, n = cols * rows, lit = new Uint8ClampedArray(n * 4), shade = new Uint8ClampedArray(n * 4)
  for (let c = 0; c < cols; c++) {
    const i = column(t.bounds.x + (cols > 1 ? c / (cols - 1) : 0.5) * t.bounds.w)
    for (let r = 0; r < rows; r++) {
      const k = r * cols + c, y = form.y0 + r * form.dy
      // Its first rows the foot's own painted colour, giving way to its own ground's below (the seam is no edge).
      const z = clamp01((y - top) / FOOT_BLEND), w = 1 - z * z * (3 - 2 * z)
      for (const [into, from, part, foot] of [[lit, model.lit, look.lit, look.footLit], [shade, model.shade, look.shade, look.footShade]] as const) {
        for (let ch = 0; ch < 3; ch++) into[k * 4 + ch] = 255 * toSrgb(toLinear(from[k * 3 + ch]) * part[i * 3 + ch] * (1 - w) + foot[i * 3 + ch] * w)
        into[k * 4 + 3] = 255
      }
    }
  }
  return { lit, shade }
}

/** The strip's colour: its grid's small image, drawn smoothed over the strip (its first rows, over the foot, fading in). */
function paintBase(target: Ctx2D, env: PaintEnv, form: NearStripForm, land: Land, pixels: Uint8ClampedArray, top: number, width: number) {
  const { cols, rows, y0, dy } = form
  if (land.base?.image.width !== cols || land.base.image.height !== rows) {
    const scratch = env.canvas(cols, rows)
    land.base = { scratch, image: scratch.ctx.createImageData(cols, rows) }
  }
  const { scratch, image } = land.base
  image.data.set(pixels)
  for (let r = 0; r < rows; r++) {
    const y = y0 + r * dy
    if (y >= top) break
    for (let c = 0, o = r * cols * 4 + 3; c < cols; c++, o += 4) image.data[o] = 255 * clamp01((y - (top - SEAM)) / SEAM)
  }
  scratch.ctx.putImageData(image, 0, 0)
  const step = width / Math.max(1, cols - 1)
  target.save()
  target.beginPath()
  target.rect(land.x0, top - SEAM, land.w, land.h)
  target.clip()
  target.imageSmoothingEnabled = true
  target.drawImage(scratch.canvas as CanvasImageSource, land.x0 - step / 2, y0 - dy / 2, cols * step, rows * dy)
  target.restore()
}

const lands = new WeakMap<GroundForm, Map<string, Land>>()

/** The strip's ground for a plane's ground form, its box and its snow: built once, kept with the form. */
function landOf(form: NearStripForm, t: PlaneTexelCtx, own: OwnGround, ground: GroundForm, top: number, bottom: number, d: number, seed: number, white: Float32Array): Land {
  let snowSum = 0
  for (const v of white) snowSum += v
  let held = lands.get(ground)
  if (!held) lands.set(ground, held = new Map())
  const key = `${top}:${bottom}:${d}:${t.bounds.x}:${t.bounds.w}:${seed}:${Math.round(snowSum * 100)}`
  const had = held.get(key)
  if (had) return had
  if (held.size > 3) held.clear()
  const made = makeLand(form, t, ground, top, bottom, d, seed, white, footTexture(t, own))
  held.set(key, made)
  return made
}

/** The strip's grid read at a css px (bilinear between its nodes). */
function gridReader(form: NearStripForm, x0: number, width: number) {
  const { cols, rows, y0, dy } = form, step = width / Math.max(1, cols - 1)
  return (x: number, y: number, field: Float32Array) => {
    const gx = Math.min(cols - 1.001, Math.max(0, (x - x0) / step)), gy = Math.min(rows - 1.001, Math.max(0, (y - y0) / dy))
    const c = Math.floor(gx), r = Math.floor(gy), tx = gx - c, ty = gy - r, k = r * cols + c
    const a = field[k] + (field[k + 1] - field[k]) * tx, b = field[k + cols] + (field[k + cols + 1] - field[k + cols]) * tx
    return a + (b - a) * ty
  }
}

/**
 * How textured the hand painted the plane's foot, by texel column: the spread of its value (a share of its mean) and of
 * its green against its red and blue (the same share), over its last rows and a few columns each side. The strip's own
 * texture is laid to the same strength where it meets the foot, so the one carries on as the other.
 */
function footTexture(t: PlaneTexelCtx, own: OwnGround) {
  const { wPx: cols, hPx: rows, bounds, texel, footY } = t, rho: [number, number, number] = [0, 0, 0]
  const value = new Float32Array(cols * TEX_ROWS), green = new Float32Array(cols * TEX_ROWS)
  for (let i = 0; i < cols; i++) {
    const x = bounds.x + (i + 0.5) * texel
    for (let k = 0; k < TEX_ROWS; k++) {
      const y = footY[i] - (k + 0.5) * texel, j = Math.max(0, Math.min(rows - 1, Math.floor((y - bounds.y) / texel))), n = j * cols + i
      own.rho(n, rho)
      const hand = samplePlaneTexel(t, i, x, y, rho), a = shadeTexelSrgb(t, hand, own.turn(n, i, hand))
      value[i * TEX_ROWS + k] = (a[0] + a[1] + a[2]) / 3; green[i * TEX_ROWS + k] = a[1] - (a[0] + a[2]) / 2
    }
  }
  const sigL = new Float32Array(cols), sigG = new Float32Array(cols)
  for (let i = 0; i < cols; i++) {
    const lo = Math.max(0, i - TEX_SPREAD), hi = Math.min(cols - 1, i + TEX_SPREAD)
    let sv = 0, sg = 0, count = 0
    for (let q = lo * TEX_ROWS; q < (hi + 1) * TEX_ROWS; q++) { sv += value[q]; sg += green[q]; count++ }
    const mv = sv / count, mg = sg / count
    let dv = 0, dg = 0
    for (let q = lo * TEX_ROWS; q < (hi + 1) * TEX_ROWS; q++) { dv += Math.abs(value[q] - mv); dg += Math.abs(green[q] - mg) }
    sigL[i] = 1.25 * dv / count / Math.max(0.02, mv); sigG[i] = 1.25 * dg / count / Math.max(0.02, mv)
  }
  return { sigL: smoothed(sigL, cols, 1, TEX_SPREAD), sigG: smoothed(sigG, cols, 1, TEX_SPREAD) }
}

function makeLand(form: NearStripForm, t: PlaneTexelCtx, ground: GroundForm, top: number, bottom: number, d: number, seed0: number, white: Float32Array,
  foot: { sigL: Float32Array; sigG: Float32Array }): Land {
  const { bounds, texel } = t, seed = t.seed + SEED
  const x0 = bounds.x, w = Math.max(1, Math.ceil(bounds.w)), y0 = Math.floor(top) - SEAM, h = Math.max(1, Math.ceil(bottom) - y0)
  const W = w * d, H = h * d, { cols, rows } = form, n = cols * rows
  // The cover's form at each node (scrub, stone, grass, green, cleared), read between nodes as the ground's own.
  const forms = Array.from({ length: FORMS }, () => new Float32Array(n)), water = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    const held = holdsOf(form.cover[k])
    for (let f = 0; f < FORMS; f++) forms[f][k] = held.form[f]
    water[k] = form.cover[k] === COVER_WATER ? 1 : 0
  }
  const read = gridReader(form, x0, bounds.w)
  const column = (x: number) => Math.max(0, Math.min(t.wPx - 1, Math.floor((x - x0) / texel)))
  // The ground under each css px: where on it (m across, m out from the eye) and how many m a px spans there.
  const U = new Float32Array(w * h), V = new Float32Array(w * h), F = new Float32Array(w * h), L = new Float32Array(w * h)
  for (let j = 0; j < h; j++) {
    const y = y0 + j + 0.5
    for (let x = 0; x < w; x++) {
      const px = x0 + x + 0.5, m = Math.max(0.5, read(px, y, form.dist)), k = j * w + x
      // Across, the ground's own metres; down, a px of it seen `FLAT` times deeper than wide (the plane's foot draws its
      // ground so: the true foreshortening at the strip's top would draw every form out into a streak along it).
      const a = m * form.radPerPx, flat = FLAT[0] + (FLAT[1] - FLAT[0]) * clamp01((y - top) / Math.max(1, bottom - top))
      // On the screen's own px (from the middle; down, `flat` a row), and the ground's scale there (log2 of m a px).
      U[k] = px - x0 - bounds.w / 2; V[k] = j ? V[k - w] + flat : 0
      L[k] = Math.log2(Math.max(1e-3, a))
      F[k] = a * flat
    }
  }
  const shown = (size: number, f: number) => GRAIN_PART + (1 - GRAIN_PART) * smooth01(RESOLVED[0], RESOLVED[1], size / Math.max(1e-4, f))
  const TURN_C = Math.cos(0.47), TURN_S = Math.sin(0.47)
  const turned = (sd: number, u: number, v: number, size: number, oct: number) =>
    fractal(sd, TURN_C * u - TURN_S * v, TURN_S * u + TURN_C * v, 1 / size, 1 / size, oct) - 0.5
  /*
   * The ground's forms at their size in metres, read on the screen's px scaled by the ground's scale there: between the
   * two powers of two about it (each a plain zoom of the screen, so no line of the ground converges anywhere), eased
   * between them as the ground nears, at an even variance. A mapping that follows the ground's perspective (with its
   * depth flattened as the foot's) drew every form out into lines radiating from the eye.
   */
  let at0 = 0
  const noise = (sd: number, _u: number, _v: number, size: number, oct: number, du = 0, dv = 0) => {
    const l = L[at0], lo = Math.floor(l), f = l - lo, s0 = Math.pow(2, lo), s1 = s0 * 2
    const a = turned(sd + 7 * lo, U[at0] * s0 + du, V[at0] * s0 + dv, size, oct), b = turned(sd + 7 * lo + 7, U[at0] * s1 + du, V[at0] * s1 + dv, size, oct)
    return (a * (1 - f) + b * f) / Math.sqrt((1 - f) * (1 - f) + f * f)
  }
  // The broad fields (patches, mottle, swells) at the css px, read at each device px between them.
  const patch = new Float32Array(w * h), lay = new Float32Array(w * h), mottle = new Float32Array(w * h), slopes = new Float32Array(w * h * 3), height = new Float32Array(w * h)
  const fine = new Float32Array(w * h), veg = new Float32Array(w * h)
  for (let j = 0; j < h; j++) {
    for (let x = 0; x < w; x++) {
      const k = j * w + x, u = 0, v = 0, f = F[k], snow = white[column(x0 + x + 0.5)]
      at0 = k
      patch[k] = noise(seed, u, v, PATCH_M, 3) * shown(PATCH_M, f)
      lay[k] = noise(seed + 3, u, v, LAY_M, 1) * shown(LAY_M, f)
      veg[k] = noise(seed + 21, u, v, VEG_M, 3) * shown(VEG_M, f) + 0.6 * noise(seed + 23, u, v, MOTTLE_M * 1.5, 2) * shown(MOTTLE_M * 1.5, f)
      mottle[k] = noise(seed + 9, u, v, MOTTLE_M, 1) * shown(MOTTLE_M, f)
      fine[k] = snow > 0.02 && snow < 0.98 ? noise(seed + 15, u, v, BARE_M, 3) * shown(BARE_M, f) : 0
      // The swells: a height on the ground (a drift's under snow, broader), its slope across and along (a unit of it
      // over its size) and its cupping (hollows < 0), as much as it is seen at this distance.
      const size = SWELL_M + (DRIFT_M - SWELL_M) * Math.min(1, snow * 1.5), seen = shown(size, f), e = size * 0.15
      const hAt = (du: number, dv: number) => noise(seed + 11, u, v, size, 2, du, dv)
      const h0 = hAt(0, 0), around = (hAt(-0.7 * size, 0) + hAt(0.7 * size, 0) + hAt(0, -0.7 * size) + hAt(0, 0.7 * size)) / 4
      slopes[k * 3] = (hAt(e, 0) - hAt(-e, 0)) / (2 * e) * size * SWELL_GAIN * seen
      // Along: the ground nearer the eye is lower on the screen, so a rise away from the eye faces it.
      slopes[k * 3 + 1] = (hAt(0, -e) - hAt(0, e)) / (2 * e) * size * SWELL_GAIN * seen
      slopes[k * 3 + 2] = (h0 - around) * seen
      height[k] = h0 * seen
    }
  }
  const tone = new Float32Array(W * H * 3), slope = new Float32Array(W * H * 3), snowAt = new Float32Array(W * H), bareAt = new Float32Array(W * H), whiteAt = new Float32Array(W * H)
  const cover = new Float32Array(FORMS), dev = new Float32Array(W * H), hue = new Float32Array(W * H), tint = new Float32Array(W * H * 3)
  for (let jj = 0; jj < H; jj++) {
    const fy = Math.max(0, Math.min(h - 1, (jj + 0.5) / d - 0.5)), j = Math.floor(fy), j1 = Math.min(h - 1, j + 1), ty = fy - j, gy = y0 + (jj + 0.5) / d
    for (let xx = 0; xx < W; xx++) {
      const n = jj * W + xx, px = x0 + (xx + 0.5) / d
      const fx = Math.max(0, Math.min(w - 1.001, (xx + 0.5) / d - 0.5)), x = Math.floor(fx), tx = fx - x
      const p = j * w + x, p1 = p + 1, p2 = p + (j1 - j) * w, p3 = p2 + 1
      const at = (a: Float32Array, k = 1, c = 0) => {
        const top = a[p * k + c] + (a[p1 * k + c] - a[p * k + c]) * tx, low = a[p2 * k + c] + (a[p3 * k + c] - a[p2 * k + c]) * tx
        return top + (low - top) * ty
      }
      for (let f = 0; f < FORMS; f++) cover[f] = read(px, gy, forms[f])
      const wet = read(px, gy, water), dry = 1 - wet
      const bush = cover[0], stone = cover[1], grass = cover[2], open = 1 - cover[4], snow = white[column(px)] * dry
      // Thin snow's bare ground: in the hollows the wind leaves and on the ridges it scours.
      const pat = at(patch), ridge = 0.35 * at(height) + 0.2 * pat + 0.8 * at(fine)
      const bare = snow > 0.02 && snow < 0.98 ? clamp01((ridge - 0.42 * snow + 0.18) * 14) : snow >= 0.98 ? 0 : 1
      const covered = snow * (1 - bare)
      snowAt[n] = covered; bareAt[n] = snow > 0.02 ? bare : 0; whiteAt[n] = snow
      // A town's yard is levelled ground: its swells mostly gone.
      for (let c = 0; c < 3; c++) slope[n * 3 + c] = at(slopes, 3, c) * dry * (1 - 0.7 * cover[4])
      const soil = Math.max(-1, Math.min(1, 4 * pat)), q = at(lay)
      const grassy = clamp01(4 * q) * grass * open, rocky = clamp01(-4 * q) * stone
      const g = fractal(seed + 7, px * d, gy * d, 1 / GRIT_PX, 1 / GRIT_PX, 3) - 0.5, grit = g * 2 * GRIT * (0.6 + 0.4 * open)
      const speck = (g > 0 ? SPECKED * clamp01((g - SPECKS) * 12) : -CRUMBED * clamp01((-g - CRUMBS) * 12)) * (0.5 + 0.5 * stone) * (1 - 0.5 * cover[4])
      const m = at(mottle), blot = BLOT * clamp01((-m - 0.22 + 0.25 * bush) * 8) * (0.3 + 0.7 * bush) * open
      // Under snow the ground's grit and tints are gone; its swells stay (raked by the light), its mottle a soft unevenness.
      const shows = (1 - covered) * dry, lift = snow > 0.02 && snow < 0.98 ? covered * SNOW_LIFT * (1 - snow) : 0
      dev[n] = (PATCHY * soil * (0.5 + 0.5 * open) + grit + speck) * shows + MOTTLED * 2 * m * (1 - 0.7 * covered) * dry - blot * shows
      hue[n] = at(veg) * shows * (1 - 0.6 * cover[4])
      tone[n * 3] = lift
      for (let c = 0; c < 3; c++) tint[n * 3 + c] = 1 + (Math.max(0, soil) * 0.5 * (SOIL[c] - 1) + grassy * (GRASS[c] - 1) + rocky * (BARE[c] - 1)) * shows
    }
  }
  // The texture's strength by device column: where the strip meets the foot, the foot's own (value and green), its
  // forms then growing toward the eye as they resolve. Measured on the strip's first rows, in blocks of columns.
  const BLOCK = 8 * d, blocks = Math.ceil(W / BLOCK), gainL = new Float32Array(blocks), gainG = new Float32Array(blocks)
  const rowsTop = Math.min(H, Math.round((SEAM + TOP_ROWS) * d))
  for (let b = 0; b < blocks; b++) {
    let sl = 0, sh = 0, ml = 0, mh = 0, count = 0
    for (let jj = Math.round(SEAM * d); jj < rowsTop; jj++) for (let xx = b * BLOCK; xx < Math.min(W, (b + 1) * BLOCK); xx++) { ml += dev[jj * W + xx]; mh += hue[jj * W + xx]; count++ }
    ml /= Math.max(1, count); mh /= Math.max(1, count)
    for (let jj = Math.round(SEAM * d); jj < rowsTop; jj++) for (let xx = b * BLOCK; xx < Math.min(W, (b + 1) * BLOCK); xx++) { sl += Math.abs(dev[jj * W + xx] - ml); sh += Math.abs(hue[jj * W + xx] - mh) }
    const i = column(x0 + ((b + 0.5) * BLOCK) / d), own = 1.25 * sl / Math.max(1, count), ownH = 1.25 * sh / Math.max(1, count) * HUE_GREEN
    gainL[b] = Math.min(GAIN_MOST, Math.max(1 / GAIN_MOST, foot.sigL[i] / Math.max(1e-3, own)))
    gainG[b] = Math.min(HUE_MOST, foot.sigG[i] / Math.max(1e-3, ownH))
  }
  const gl = smoothed(gainL, blocks, 1, 2), gg = smoothed(gainG, blocks, 1, 2)
  for (let jj = 0; jj < H; jj++) {
    const z = clamp01(((jj + 0.5) / d - SEAM) / Math.max(1, h - SEAM)), grow = 1 + NEARER_GROW * z
    for (let xx = 0; xx < W; xx++) {
      const n = jj * W + xx, bf = Math.min(blocks - 1.001, Math.max(0, xx / BLOCK - 0.5)), b = Math.floor(bf), tb = bf - b
      const kL = (gl[b] + (gl[b + 1] - gl[b]) * tb) * grow, kG = (gg[b] + (gg[b + 1] - gg[b]) * tb) * grow
      const value = 1 + dev[n] * kL + tone[n * 3], hv = hue[n] * kG
      const toward = hv > 0 ? GREENER : BARER
      for (let c = 0; c < 3; c++) tone[n * 3 + c] = value * tint[n * 3 + c] * (1 + Math.abs(hv) * toward[c])
    }
  }
  const alpha = new Uint8ClampedArray(H)
  for (let jj = 0; jj < H; jj++) alpha[jj] = 255 * clamp01((y0 + (jj + 0.5) / d - (top - SEAM)) / SEAM)
  const marks = stripMarks(form, ground.arid, (x) => white[column(x)], x0, bounds.w, top, seed0)
  return { x0, y0, w, h, W, H, d, tone, alpha, slope, snowAt, bare: bareAt, white: whiteAt, marks, owned: new Uint8Array(W * H), casts: new Map() }
}

const q = (v: number, by: number) => Math.round(v / by) * by

const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
const WHITE = 0xffffffff, MID = LITTLE ? 0xff808080 : 0x808080ff

/** An image of the strip's size, filled (`fill`), laid by `lay` into its px, with the seam's alpha; put on a scratch. */
function imageOf(env: PaintEnv, land: Land, fill: number, lay: (data: Uint8ClampedArray) => void): Scratch {
  const { W, H } = land, scratch = env.canvas(W, H), image = scratch.ctx.createImageData(W, H), data = image.data
  new Uint32Array(data.buffer, data.byteOffset, W * H).fill(fill)
  lay(data)
  for (let jj = 0; jj < H; jj++) {
    const a = land.alpha[jj]
    if (a === 255) continue
    for (let xx = 0, o = jj * W * 4 + 3; xx < W; xx++, o += 4) data[o] = a
  }
  scratch.ctx.putImageData(image, 0, 0)
  return scratch
}

/**
 * The ground's own form, the land's and not the hour's, as overlays (each a factor `2·S` on a dark ground): its tone
 * (patches, grit, specks), its swells' slope across and along at each sign (the sun's rake, laid at the alpha of the
 * sun's fall along it), their cupping (the sky's light, its hollows sky-blue under snow); thin snow's bare ground and the
 * marks' bodies, multiplies (and the marks' lit px, recorded for `liftOf`).
 */
function fixedOf(env: PaintEnv, land: Land): Fixed {
  if (land.fixed) return land.fixed
  const { W, H, tone, slope, snowAt, bare, white } = land, N = W * H
  const toneImg = imageOf(env, land, MID, (R) => {
    for (let n = 0; n < N; n++) for (let c = 0; c < 3; c++) R[n * 4 + c] = 255 * clamp01(0.5 + (tone[n * 3 + c] - 1) / 2)
  })
  // The slope's overlay: 2·S − 1 = ±SLOPE·slope (a drift's swells more), so at alpha α its factor is 1 ± α·SLOPE·slope.
  const slopeImg = (axis: 0 | 1, sign: 1 | -1) => imageOf(env, land, MID, (R) => {
    for (let n = 0; n < N; n++) {
      const by = sign * SLOPE * slope[n * 3 + axis] * (1 + (DRIFT_RAKE - 1) * snowAt[n]) / 2, tint = by > 0 ? SUNNY : SHADY
      for (let c = 0; c < 3; c++) R[n * 4 + c] = 255 * clamp01(0.5 + by * (1 + (tint[c] - 1) * (1 - snowAt[n])))
    }
  })
  const cupImg = imageOf(env, land, MID, (R) => {
    for (let n = 0; n < N; n++) {
      const white = snowAt[n], turn = Math.max(-TURN_MOST, Math.min(TURN_MOST, slope[n * 3 + 2] * (CUP + (CUP_SNOW - CUP) * white)))
      // A hollow under snow keeps the sky's blue: less of its darkening in blue.
      for (let c = 0; c < 3; c++) R[n * 4 + c] = 255 * clamp01(0.5 + (turn < 0 ? turn * (1 + (SNOW_SHADE[c] - 1) * white) : turn) / 2)
    }
  })
  let anyBare = false
  for (let n = 0; n < N && !anyBare; n++) anyBare = bare[n] > 0
  const bareImg = anyBare ? imageOf(env, land, WHITE, (B) => {
    for (let n = 0; n < N; n++) {
      const b = bare[n]
      if (b <= 0) continue
      // The ground under thin snow: darker than the mean of snow and ground the foot's colour is, as much as the snow is.
      for (let c = 0; c < 3; c++) B[n * 4 + c] = 255 * (1 - b * white[n] * (1 - BARE_TINT[c]))
    }
  }) : undefined
  let lit!: Lit
  const marks = imageOf(env, land, WHITE, (B) => { lit = layMarks(land, B) })
  // The lit sides, each an overlay of one term of their lift: `c0 + c2` (laid at the day's share), `c1` (at the sun's), and
  // `c3·facing` toward a sun falling at each of `FACES` (the two about the sun's own laid at their shares of its).
  const liftImg = (by: (k: number) => number) => imageOf(env, land, MID, (R) => {
    for (let k = 0; k < lit.count; k++) {
      const v = 127.5 * by(k), warm = lit.warm[k], o = lit.n[k] * 4
      if (v !== 0) { R[o] += v; R[o + 1] += v * (1 - 0.15 * warm); R[o + 2] += v * (0.92 - 0.5 * warm) }
    }
  })
  const sky = liftImg((k) => lit.c[k * 4] + lit.c[k * 4 + 2]), sun = liftImg((k) => lit.c[k * 4 + 1])
  const faces = FACES.map((fx) => {
    const lx = -fx, ly = -0.75, ln = Math.hypot(lx, ly), sx = lx / ln, sy = ly / ln
    return liftImg((k) => lit.c[k * 4 + 3] * Math.min(1, Math.max(0, -(lit.nx[k] * sx + lit.ny[k] * sy))))
  })
  return land.fixed = { tone: toneImg, slope: [slopeImg(0, 1), slopeImg(0, -1), slopeImg(1, 1), slopeImg(1, -1)], cup: cupImg, bare: bareImg, marks, sky, sun, faces }
}

/** Lays the strip's form and marks over its foot's colour on `target`, for the light (none of the sun's in the shade target). */
function paintForm(target: Ctx2D, env: PaintEnv, land: Land, light: MarkLight, shaded: boolean) {
  const fixed = fixedOf(env, land), sunny = shaded ? 0 : light.share, [fx, fy] = shaded ? [0, 0] : light.fall
  const lay = (image: Scratch | undefined, alpha: number, w = land.w, h = land.h) => {
    if (!image || alpha < 0.004) return
    target.globalAlpha = Math.min(1, alpha)
    target.drawImage(image.canvas as CanvasImageSource, land.x0, land.y0, w, h)
  }
  target.save()
  target.imageSmoothingEnabled = false
  target.globalCompositeOperation = 'overlay'
  // The ground's small form is the sun's to show (as the plane's detail, `plane.ts`): under an even sky, quieter.
  lay(fixed.tone, EVEN + (1 - EVEN) * sunny)
  // The sun's rake of the swells: a factor 1 − gain·(fall · slope), its share of the light the sun's.
  const gain = sunny * SWELL_RAKE * (1 - SKY_PART) / SLOPE, kx = -gain * fx, ky = -gain * fy
  lay(fixed.slope[kx >= 0 ? 0 : 1], Math.abs(kx))
  lay(fixed.slope[ky >= 0 ? 2 : 3], Math.abs(ky))
  lay(fixed.cup, 1 - (1 - SKY_PART) * sunny)
  lay(fixed.sky, light.day)
  if (sunny > 0.004) {
    lay(fixed.sun, sunny)
    const at = Math.min(FACES.length - 1, Math.max(0, (fx - FACES[0]) / (FACES[1] - FACES[0]))), i = Math.min(FACES.length - 2, Math.floor(at)), k = at - i
    lay(fixed.faces[i], sunny * (1 - k))
    lay(fixed.faces[i + 1], sunny * k)
  }
  target.globalCompositeOperation = 'multiply'
  lay(fixed.bare, 1)
  // The marks' own dark: a crown or a stone's shaded side is darker than the ground under any light, most under the sun.
  lay(fixed.marks, QUIET + (1 - QUIET) * sunny)
  // The casts by the beam that throws them (the sun, or the moon's softer ones), as dark as its share of the ground's light.
  const casting = shaded ? 0 : Math.min(1, CAST_LAY * castDark(light.beam, 0.8))
  if (casting > 0.02 && light.long > 0.05) {
    target.imageSmoothingEnabled = true
    lay(castsOf(env, land, light), casting, land.w, land.h)
  }
  target.restore()
}

/** The marks' cast shadows (a multiply at the css px, at the whole of the sun: laid at its share) for a step of the sun's fall and length. */
function castsOf(env: PaintEnv, land: Land, light: MarkLight): Scratch {
  const [fx0, fy0] = light.fall
  const bearing = q(Math.atan2(fy0, fx0) * 180 / Math.PI, STEP.deg), fall = q(Math.hypot(fx0, fy0), STEP.fall), long = q(Math.min(CAST_MOST, light.long), STEP.long)
  const key = `${bearing}:${fall}:${long}`
  const had = land.casts.get(key)
  if (had) return had
  const fx = fall * Math.cos(bearing * Math.PI / 180), fy = fall * Math.sin(bearing * Math.PI / 180)
  const { w, h } = land, scratch = env.canvas(w, h), image = scratch.ctx.createImageData(w, h), data = image.data
  new Uint32Array(data.buffer, data.byteOffset, w * h).fill(WHITE)
  layCasts(land, fx, fy, long, data)
  for (let j = 0; j < h; j++) {
    const a = land.alpha[Math.min(land.H - 1, j * land.d)]
    if (a < 255) for (let x = 0, o = j * w * 4 + 3; x < w; x++, o += 4) data[o] = a
  }
  scratch.ctx.putImageData(image, 0, 0)
  if (land.casts.size > 5) land.casts.delete(land.casts.keys().next().value!)
  land.casts.set(key, scratch)
  return scratch
}

/** The marks' lit px: where (`n`), their lift's terms (`c`, 4 each), the normal they face the sun with, how warm. */
interface Lit { count: number; n: Int32Array; c: Float32Array; nx: Float32Array; ny: Float32Array; warm: Uint8Array }

/**
 * Lays every mark's body (its dark, at the whole of the sun's quiet: a multiply laid at its share) into `B`, and records
 * its lit px (`Lit`); the px the bodies cover into `owned`.
 */
function layMarks(land: Land, B: Uint8ClampedArray): Lit {
  const { W, H, d, x0, y0, marks, owned } = land
  let size = 4096, count = 0
  let lit: Lit = { count: 0, n: new Int32Array(size), c: new Float32Array(size * 4), nx: new Float32Array(size), ny: new Float32Array(size), warm: new Uint8Array(size) }
  const lift: Lift = (n, c0, c1, c2, c3 = 0, nx = 0, ny = 0, warm = 0) => {
    if (count === size) {
      size *= 2
      const grown: Lit = { count, n: new Int32Array(size), c: new Float32Array(size * 4), nx: new Float32Array(size), ny: new Float32Array(size), warm: new Uint8Array(size) }
      grown.n.set(lit.n); grown.c.set(lit.c); grown.nx.set(lit.nx); grown.ny.set(lit.ny); grown.warm.set(lit.warm)
      lit = grown
    }
    lit.n[count] = n; lit.c[count * 4] = c0; lit.c[count * 4 + 1] = c1; lit.c[count * 4 + 2] = c2; lit.c[count * 4 + 3] = c3
    lit.nx[count] = nx; lit.ny[count] = ny; lit.warm[count] = warm
    count++
  }
  // A mark's body is its own (a nearer one laid over a farther); a tuft's blades the darkest.
  const put = (n: number, k0: number, k1: number, k2: number) => {
    const o = n * 4
    B[o] = 255 * k0; B[o + 1] = 255 * k1; B[o + 2] = 255 * k2
  }
  const mix = (n: number, k0: number, k1: number, k2: number, part: number) => {
    const o = n * 4
    B[o] += (255 * k0 - B[o]) * part; B[o + 1] += (255 * k1 - B[o + 1]) * part; B[o + 2] += (255 * k2 - B[o + 2]) * part
  }
  const least = (n: number, k: number) => {
    const o = n * 4
    B[o] = Math.min(B[o], 255 * k); B[o + 1] = Math.min(B[o + 1], 255 * k); B[o + 2] = Math.min(B[o + 2], 255 * k * 0.92)
  }
  const at = (b: Body) => [(b.x - x0) * d, (b.y - y0) * d, b.r * d] as const
  for (const b of marks.get('gravel')!) {
    const [x, y, r] = at(b)
    pebble(x, y, r, b, W, H, b.white, put, lift)
  }
  for (const b of marks.get('tuft')!) {
    const [x, y, r] = at(b)
    seat(x, y, r * 0.5, W, H, least)
    tuft(x, y, r, b, W, H, least, lift)
  }
  for (const b of marks.get('stone')!) {
    const [x, y, r] = at(b)
    stone(x, y, r, b, W, H, b.white, put, least, mix, lift, owned)
  }
  for (const b of marks.get('scrub')!) {
    const [x, y, r] = at(b)
    const tint: RGB = [0, 1, 2].map((c) => CROWN_DRY[c] + (CROWN[c] - CROWN_DRY[c]) * b.green) as unknown as RGB
    seat(x, y, r * 0.95, W, H, least)
    scrub(x, y, r, b, W, H, b.white, tint, put, lift, owned)
  }
  lit.count = count
  return lit
}

/** Where a crown or a tuft stands in the ground: a tight dark under its foot, as wide as it, a sliver deep. */
function seat(x: number, y: number, rx: number, W: number, H: number, dark: (n: number, k: number) => void) {
  const ry = Math.max(0.8, rx * 0.2), cy = y + ry * 0.2
  const xa = Math.max(0, Math.floor(x - rx)), xb = Math.min(W - 1, Math.ceil(x + rx)), ya = Math.max(0, Math.floor(cy - ry)), yb = Math.min(H - 1, Math.ceil(cy + ry))
  for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
    const u = (xx + 0.5 - x) / rx, v = (yy + 0.5 - cy) / ry, e = 1 - (u * u + v * v)
    if (e > 0) dark(yy * W + xx, 1 - SEATED * Math.min(1, e * 1.6))
  }
}

/** Records a lit px: its lift `c0 + c1·sun + c2·day + c3·sun·facing` (facing the sun with the normal `nx`, `ny`), warmed toward dry grass. */
type Lift = (n: number, c0: number, c1: number, c2: number, c3?: number, nx?: number, ny?: number, warm?: number) => void

/** The casts of the stones and scrub (css px): on the ground about them (not over their own bodies), along the sun's fall. */
function layCasts(land: Land, fx: number, fy: number, long: number, B: Uint8ClampedArray) {
  const { w, h, W, d, x0, y0, marks, owned } = land, len = long * CAST_LONG
  for (const kind of ['stone', 'scrub'] as const) for (const b of marks.get(kind)!) {
    const x = b.x - x0, r = b.r, y = b.y - y0 + (kind === 'stone' ? 0.1 : -0.05) * r
    const rx = r * (kind === 'stone' ? 1.1 : 0.95), ry = r * (kind === 'stone' ? 0.35 : 0.34)
    for (const [ahead, size, part] of [[0.35, 1, 0.7], [0.8, 0.7, 0.45]] as const) {
      if (part < 0.6 && len < 0.6) continue
      const ex = x + fx * len * rx * ahead, ey = y + fy * len * ry * ahead * 2, erx = rx * size * (1 + 0.35 * len * Math.abs(fx)), ery = ry * size * (1 + 0.6 * len * Math.abs(fy))
      const xa = Math.max(0, Math.floor(ex - erx)), xb = Math.min(w - 1, Math.ceil(ex + erx)), ya = Math.max(0, Math.floor(ey - ery)), yb = Math.min(h - 1, Math.ceil(ey + ery))
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
        if (owned[(yy * d + (d >> 1)) * W + xx * d + (d >> 1)]) continue
        const u = (xx + 0.5 - ex) / erx, v = (yy + 0.5 - ey) / ery, e = 1 - Math.sqrt(u * u + v * v)
        if (e <= 0) continue
        const k = 1 - CAST * part * clamp01(e * Math.min(erx, ery) * 1.8), o = (yy * w + xx) * 4
        B[o] *= k; B[o + 1] *= k; B[o + 2] *= 1 - (1 - k) * CAST_BLUE
      }
    }
  }
}

/** A tuft of dry grass: blades fanned from one foot, a device px wide (two near the eye), dark low, the lit tips dry. */
function tuft(x: number, y: number, r: number, b: Body, W: number, H: number, dark: (n: number, k: number) => void, lift: Lift) {
  const blades = 5 + Math.floor(hash(b.s, 19) * 7), lean = (hash(b.s, 23) - 0.5) * 0.9, thick = r > 7 ? 2 : 1
  for (let k = 0; k < blades; k++) {
    const fan = blades > 1 ? k / (blades - 1) - 0.5 : 0, tall = r * 1.9 * (1 - 0.5 * Math.abs(fan)) * (0.7 + 0.5 * hash(b.s, 29 + k))
    const ax = x + fan * r * 0.4, bx = x + fan * r * 0.8 + lean * r * 0.3, by = y - tall * 0.6, ex = x + fan * r * 1.5 + lean * r, ey = y - tall
    const steps = Math.ceil(tall * 1.4) + 1, shine = hash(b.s, 41 + k) < 0.6 ? 1 : 0.5
    for (let q = 0; q <= steps; q++) {
      const u = q / steps, a = (1 - u) * (1 - u), m = 2 * u * (1 - u), e = u * u
      const px = Math.floor(a * ax + m * bx + e * ex), py = Math.floor(a * y + m * by + e * ey)
      for (let t = 0; t < (u < 0.6 ? thick : 1); t++) {
        const xx = px + t
        if (xx < 0 || xx >= W || py < 0 || py >= H) continue
        const n = py * W + xx
        if (u < 0.3) dark(n, 1 - TUFT_FOOT * (1 - u / 0.3 * 0.6))
        else {
          const k = shine * Math.min(1, (u - 0.15) * 1.6)
          lift(n, 0.05 * k, 0.13 * k, 0.1 * k, 0, 0, 0, 1)
        }
      }
    }
  }
}

/**
 * A stone: a rounded, irregular body bedded in the ground (its outline a lumpy ellipse, its edge soft), its top toward the
 * sky, its sun's side lit, its foot in its own shade, a soft dark where it meets the ground.
 */
function stone(x: number, y: number, r: number, b: Body, W: number, H: number, white: number,
  put: (n: number, k0: number, k1: number, k2: number) => void, least: (n: number, k: number) => void,
  mix: (n: number, k0: number, k1: number, k2: number, part: number) => void, lift: Lift, owned: Uint8Array) {
  if (r < 1.2) {
    const xx = Math.round(x), yy = Math.round(y)
    if (xx < 0 || xx >= W || yy < 1 || yy >= H) return
    put(yy * W + xx, 0.7, 0.7, 0.72)
    lift((yy - 1) * W + xx, STONE_SKY, STONE_TOP, 0)
    return
  }
  // Its outline: an ellipse its lumps push out and in (a small one rounder), a little flatter under (bedded).
  const flat = 0.55 + 0.25 * hash(b.s, 2), rx = r * (0.9 + 0.35 * b.tone), ry = r * flat, by = y - 0.35 * ry
  const lumpy = r < 4 ? 0.09 : 0.2, h1 = lumpy * hash(b.s, 30), h2 = lumpy * hash(b.s, 31), h3 = 0.6 * lumpy * hash(b.s, 32)
  const p1 = 6.283 * hash(b.s, 10), p2 = 6.283 * hash(b.s, 11), p3 = 6.283 * hash(b.s, 12)
  const reach = (a: number) => 1 + h1 * Math.cos(2 * a + p1) + h2 * Math.cos(3 * a + p2) + h3 * Math.cos(5 * a + p3)
  const edge = Math.max(1, Math.min(rx, ry))
  // Its contact: a soft dark on the ground at its foot, under its body and a little past it.
  const cy = by + 0.55 * ry, crx = rx * 1.05, cry = Math.max(1, ry * 0.32)
  const ca = Math.max(0, Math.floor(x - crx)), cb = Math.min(W - 1, Math.ceil(x + crx)), cya = Math.max(0, Math.floor(cy - cry)), cyb = Math.min(H - 1, Math.ceil(cy + cry))
  for (let yy = cya; yy <= cyb; yy++) for (let xx = ca; xx <= cb; xx++) {
    const u = (xx + 0.5 - x) / crx, v = (yy + 0.5 - cy) / cry, e = 1 - (u * u + v * v)
    if (e > 0) least(yy * W + xx, 1 - CONTACT * e * e)
  }
  const xa = Math.max(0, Math.floor(x - 1.3 * rx)), xb = Math.min(W - 1, Math.ceil(x + 1.3 * rx))
  const ya = Math.max(0, Math.floor(by - 1.3 * ry)), yb = Math.min(H - 1, Math.ceil(by + 0.9 * ry))
  // Pale limestone or dark flint: how much darker than the ground its shaded side is, how much its top lifts.
  const pale = b.tone, slant = (hash(b.s, 7) - 0.5) * 0.6, top = 0.7 + 0.6 * pale
  const shadeK = 1 - STONE_SHADE * (1.25 - 0.5 * pale), varnish = 1 - 0.22 * (1 - pale)
  const capped = white > 0.3
  for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
    const px = xx + 0.5, py = yy + 0.5, u = (px - x - (py - by) * slant) / rx, v0 = (py - by) / ry, v = v0 > 0 ? v0 * 1.25 : v0
    const rho = Math.hypot(u, v) / reach(Math.atan2(v, u))
    const cov = clamp01((1 - rho) * edge + 0.5)
    if (cov <= 0.02) continue
    const n = yy * W + xx
    if (cov > 0.5) owned[n] = 1
    // A dome: lit from above as its surface turns up, its foot and lower rim in its own shade.
    const dome = Math.sqrt(Math.max(0, 1 - rho * rho)), up = -v0
    const rise = clamp01(0.5 + 0.55 * up + 0.25 * dome), t = rise * rise * (3 - 2 * rise)
    const k = (shadeK + (1 - shadeK) * t) * varnish
    // Its edge blends with what lies under it (its contact's dark, a farther mark).
    mix(n, k, k * 0.98, k * 0.95, cov)
    if (capped && t > 0.5) lift(n, 0.55 * white * t * cov, 0, 0)
    else {
      // The top the sky's and the sun's; the side toward the sun lit as it faces it.
      const lit = top * t * t * (0.9 + 0.2 * hash(b.s + xx, yy)) * cov
      lift(n, 0.6 * STONE_SKY * lit, STONE_TOP * lit, 0.4 * STONE_SKY * lit, 0.55 * (STONE_SKY + STONE_TOP) * top * 1.6 * (1 - t) * cov, -2 * u, up)
    }
  }
}

/**
 * A scrub bush: a crown of leafy clumps (irregular, its edge ragged with leaves), its body dark at its core and foot, the
 * clumps on the sun's side and its top lit, the gaps between them deep; snow lies on its upper clumps.
 */
function scrub(x: number, y: number, r: number, b: Body, W: number, H: number, white: number, tint: RGB,
  put: (n: number, k0: number, k1: number, k2: number) => void, lift: Lift, owned: Uint8Array) {
  const clumps = 6 + Math.floor(hash(b.s, 1) * 6), tall = r * (0.75 + 0.35 * hash(b.s, 2)), cx: number[] = [], cy: number[] = [], cr: number[] = []
  for (let m = 0; m < clumps; m++) {
    const u = hash(b.s, 10 + m) * 2 - 1, rise = Math.sqrt(1 - u * u) * (0.3 + 0.7 * hash(b.s, 30 + m))
    cx.push(x + u * r * 0.78); cy.push(y - 0.2 * r - rise * tall * 0.75); cr.push(r * (0.3 + 0.24 * hash(b.s, 50 + m)))
  }
  const xa = Math.max(0, Math.floor(x - 1.25 * r)), xb = Math.min(W - 1, Math.ceil(x + 1.25 * r))
  const ya = Math.max(0, Math.floor(y - 0.2 * r - tall * 1.35)), yb = Math.min(H - 1, Math.ceil(y + 0.15 * r))
  // The leaves' size (device px): a clump's texture, a px or two near the eye.
  const leaf = Math.max(1, r * 0.14), seed = b.s * 3 + 5, capped = white > 0.3
  for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
    const px = xx + 0.5, py = yy + 0.5
    // The nearest clump's depth at this px (1 at its centre, 0 at its edge) and the way it faces.
    let best = -1, nx = 0, ny = 0
    for (let m = 0; m < clumps; m++) {
      const u = (px - cx[m]) / cr[m], v = (py - cy[m]) / cr[m], e = 1 - Math.sqrt(u * u + v * v)
      if (e > best) { best = e; nx = u; ny = v }
    }
    // The skirt at its foot (the crown's bottom flat on the ground).
    const fu = (px - x) / (r * 0.95), fv = (py - (y - 0.12 * r)) / (r * 0.22), foot = 1 - Math.sqrt(fu * fu + fv * fv)
    const leafy = fractal(seed, px, py, 1 / leaf, 1 / leaf, 2) - 0.5
    const depth = Math.max(best, foot * 0.8) + 0.45 * leafy * (best > foot * 0.8 ? 1 : 0.6)
    const cover = clamp01(depth * Math.min(6, r * 0.45) + 0.5)
    if (cover <= 0.02) continue
    const n = yy * W + xx
    if (cover > 0.5) owned[n] = 1
    const high = clamp01((y - py) / (tall * 1.2)), up = Math.max(0, -ny)
    if (capped && ny < -0.25 && high > 0.35 && leafy > -0.15) {
      // Snow on the crown's upper clumps: the ground's snow shows (no dark), lifted a little.
      lift(n, 0.25 * white * cover, 0, 0)
      continue
    }
    // Its core and foot in the crown's own shade, the gaps between its leaves deep.
    const core = (1 - high) * 0.5 + (leafy < -0.12 ? 0.35 : 0) + (best < 0.15 && foot > 0 ? 0.15 : 0)
    put(n, 1 - cover * (1 - tint[0] * (1 - 0.55 * core)), 1 - cover * (1 - tint[1] * (1 - 0.55 * core)), 1 - cover * (1 - tint[2] * (1 - 0.55 * core)))
    // Lit: its clump toward the sun (its leaves, not the gaps), and upward to the sky.
    const len = Math.hypot(nx, ny), toward = (0.4 + 0.6 * Math.min(1, len)) / Math.max(0.3, len)
    const sky = LEAF_LIFT * CROWN_SKY * up * cover
    lift(n, 0.4 * sky, 0, 0.6 * sky, LEAF_LIFT * LEAF_LIT * toward * len * (leafy > -0.05 ? 1 : 0.4) * cover, len > 1e-6 ? nx / len : 0, len > 1e-6 ? ny / len : 0)
  }
}

/** A pebble: a dark px or a few (its shaded side and the hollow it lies in), its top glinting in the sun, pale or dark as its stone. */
function pebble(x: number, y: number, r: number, b: Body, W: number, H: number, white: number,
  put: (n: number, k0: number, k1: number, k2: number) => void, lift: Lift) {
  if (white > 0.5 && b.tone > 0.3) return
  const xx = Math.round(x), yy = Math.round(y), wide = Math.max(1, Math.round(r * (0.8 + 0.4 * b.tone))), tall = Math.max(1, Math.round(r * 0.55))
  const dark = 1 - (0.36 - 0.2 * b.tone), top = 0.5 + b.tone
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
    const px = xx + i - (wide >> 1), py = yy - j
    if (px < 0 || px >= W || py < 0 || py >= H) continue
    if (j === tall - 1 && tall > 1 && (i === 0 || i === wide - 1)) continue
    const n = py * W + px
    if (j === 0) put(n, dark, dark * 0.97, dark * 0.93)
    else lift(n, 0.1 * top, 0.3 * top, 0)
  }
  // Its glint: the top px (a pebble a px tall shows it over itself).
  if (tall === 1 && yy - 1 >= 0 && xx >= 0 && xx < W && b.tone > 0.4) lift((yy - 1) * W + xx, 0.1 * top, 0.3 * top, 0)
}
