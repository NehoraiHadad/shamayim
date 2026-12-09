import { shadowBeam } from '../../../model/planeField'
import type { LayerOf, RGB } from '../../../model/types'
import { fractal } from '../../shared/base/core'
import type { Ctx2D, PaintEnv, Scratch } from '../../shared/base/hand'
import { samplePlaneTexel, shadeTexelSrgb, type OwnGround, type PlaneTexelCtx } from '../../shared/land/planeTexel'
import { COVER, type GroundForm } from './groundForm'
import { castDark, type MarkLight } from './marks'

/*
 * The foreground strip under the modelled land (`sceneBox.ts`): the ground at the eye's feet, seen looking down more
 * steeply, so larger than anything on the plane above it. It is the near plane's own ground carried on: its colour and
 * light are the plane's foot's (each column's reflectance, sun, sky and haze as the texels there were lit, under the sun
 * and in the shade target's beam), its cover the foot's (scrub, stone, grass, a town's cleared ground, a field), and over
 * it the same things the plane's marks are, nearer: soil and grass in patches, its grit, stones with a lit top and a cast
 * shadow, scrub with a dark core and lit leaves, tufts of dry grass. Snow lies over it where it lies at the foot, in
 * swells, the cover showing through only as far as the model leaves it bare; by night it is the foot's dark. Nothing is
 * added that the plane does not hold. Pure: seeded by the plane.
 *
 * Seen in perspective: a row lower down is nearer, its ground larger by `NEARER` at the bottom, so the same texture and
 * marks grow toward the eye. The texture grows about the screen's own px (`zoomed`), not about a vanishing point: over
 * a strip this short and this wide, a mapping that converges drew every feature far from the middle out into diagonal
 * streaks.
 *
 * Painted as the plane's marks are (`marks.ts`): the foot's colour (a small image a frame, from the foot's texels), and
 * over it two images of the ground's own form at the device px, an overlay (its patches, grit, the swells the sun rakes,
 * the marks' lit sides) and a multiply (the marks' bodies, their casts, the bare ground under thin snow). Those are the
 * land's and the light's, not the frame's: built for the strip's ground once, then for each step of the light (`Step`),
 * so a scrub through the day lays two images a frame.
 */

/** How many px of the plane above the strip blends into (the seam), the foot rows (texels) its colour is read from, and every how many columns. */
const SEAM = 4, FOOT_ROWS = 2, FOOT_STEP = 5
/**
 * Across, how far (texel columns) each side the foot's colour and cover are smoothed: a little where the strip meets the
 * foot, so it carries on from it, much lower down, so no column of the foot is drawn down the strip as a streak; and over
 * how much of the strip the one gives way to the other.
 */
const SPREAD = 4, WIDE = 22, WIDENS = 0.35
/** The perspective: how much nearer the strip's bottom is than its top (its ground and marks are seen this much larger there). */
const NEARER = 3.4
/** The foot's colour image: css px a row. */
const BASE_ROW = 2
/** The patches' size (px of ground) and how much a slant flattens a row's ground at the strip's top and bottom. */
const PATCH = 26, FLAT = [2.0, 1.15] as const
/** The patches' strength (a share of the ground's value), the grit's, and its size (px of ground). */
const PATCHY = 0.16, GRIT = 0.22, GRIT_PX = 0.8
/** The salt and pepper of the ground (its pale grit, as the plane's detail lays it): how much of it, how strong; its dark crumbs fewer and softer. */
const SPECKS = 0.2, SPECKED = 0.3, CRUMBS = 0.28, CRUMBED = 0.2
/** The mottle the plane's foot shows (its soil's clods and the scrub's dark blots), its size (px of ground) and strength. */
const MOTTLE = 4.5, MOTTLED = 0.16, BLOT = 0.3
/** The strip's ground a little darker than the foot's lit texels: the plane's marks and detail darken those as painted. */
const DEEPER = 0.95
/** The swells' size (px of ground) on bare ground and under snow (a drift's swells are broader), and the sun's rake of them. */
const SWELL = 14, DRIFT = 48, SWELL_RAKE = 15, DRIFT_RAKE = 2
/** How much the sky's light shows the swells' hollows (by their cupping), on bare ground and under snow; the most a swell turns its light. */
const CUP = 0.8, CUP_SNOW = 1.6, TURN_MOST = 0.32
/** How much of the perspective the broad patches and swells take (a power of the scale). */
const BROAD = 0.3
/** How much of their form the swells show at the strip's top and at its bottom (nearer, more: it meets the plane's flatter foot). */
const SWELL_NEAR = [0.35, 1] as const
/** How much of the ground's small form an even sky shows (of the sun's). */
const EVEN = 0.55
/** The share of the ground's light the sky gives (what a swell turned from the sun keeps). */
const SKY_PART = 0.4
/** A snow hollow's shade is the sky's: bluer (per channel, of the darkening it takes). */
const SNOW_SHADE: RGB = [1, 0.92, 0.72]
/** Thin snow: the bare ground showing (a factor on the mean of snow and ground), and the snow round it lifted by this. */
const BARE_TINT: RGB = [0.56, 0.5, 0.42], SNOW_LIFT = 0.45, BARE_PX = 7
/** The tints (of the ground's own) of soil, dry grass and bare stone, as in the plane's form (`groundForm.ts`). */
const SOIL: RGB = [1.07, 0.97, 0.88], GRASS: RGB = [1.06, 1.07, 0.86], BARE: RGB = [0.94, 0.94, 0.95]
/** Marks per 1000 px² of ground where their cover is whole (stones, scrub, tufts) and where it is not. */
const DENSITY = { gravel: 40, stone: 8, scrub: 4, tuft: 8 } as const, LONE = { gravel: 14, stone: 1, scrub: 0.15, tuft: 0.6 } as const
/** Each kind's radius (css px) at the strip's top; it grows by `NEARER` to its bottom. */
const RADIUS = { gravel: 0.5, stone: 1.2, scrub: 2.5, tuft: 2.0 } as const
/** A scrub crown's tints (its body's multiply) where green and where dry, how far its lit leaves come back, its sky-lit top. */
const CROWN: RGB = [0.34, 0.44, 0.3], CROWN_DRY: RGB = [0.44, 0.44, 0.38], LEAF_LIT = 1.3, CROWN_SKY = 0.18
/** A lit leaf's lift (an overlay over its crown's dark: a share of the ground's value), a tuft's dark foot. */
const LEAF_LIFT = 0.55, TUFT_FOOT = 0.4
/** How much of the marks' dark an even sky leaves (of the sun's). */
const QUIET = 0.6
/** A stone's lit top (an overlay lift), its sunny face, its shaded side's dark (multiply), the soft dark of its contact with the ground. */
const STONE_TOP = 0.5, STONE_SKY = 0.16, STONE_SHADE = 0.42, CONTACT = 0.45
/**
 * A cast shadow's length (of a mark's radius) for the sun's own `long`, how much of the sun it takes, its longest (of
 * `long`); the casts' image laid at this much of the beam's dark (`castDark`); its blue kept this share more (the sky's).
 */
const CAST_LONG = 1.6, CAST = 0.62, CAST_MOST = 4.5, CAST_LAY = 1.45, CAST_BLUE = 0.9
/** How much of the marks snow buries (their share kept under whole snow; tufts are buried whole under more than `TUFT_SNOW`). */
const BURIED = 0.3, TUFT_SNOW = 0.3
const SEED = 4421
/** The marks' count, a share of the strip's area at its top's density (the rows nearer hold less ground, so fewer and larger). */
const MARKS = 0.8
/** How the marks thin toward the eye: their count a px as the scale's power 1 + this (the ground's own is 2). */
const SPREAD_DOWN = 0.15

/** The light's steps the marks' casts are built for: the shadows' bearing (deg), length and fall. */
const STEP = { deg: 12, long: 1 / 3, fall: 1 / 10 } as const
/** The sun's fall across the screen the marks' lit sides are laid for (between two, each at its share). */
const FACES = [-1, -0.5, 0, 0.5, 1] as const
/** The slope overlays' gain: 2·S − 1 is this times the slope (a unit of height a px of ground). */
const SLOPE = SWELL_RAKE * (1 - SKY_PART)
/** The rake's tint on bare ground: a sunlit side's lift warm (the sun's colour on soil), a shaded side's dark cooler (the sky's fill). */
const SUNNY: RGB = [1.15, 1, 0.7], SHADY: RGB = [1.08, 1, 0.85]

type Kind = 'gravel' | 'stone' | 'scrub' | 'tuft'
interface Body { x: number; y: number; r: number; i: number; s: number; tone: number }

/** The strip's ground, the land's and not the hour's (kept with the plane's ground form). */
interface Land {
  /** The strip's box in css px (from `x0`, `y0`, `w` × `h`) and its images' (`W` × `H` device px, `d` a css px). */
  x0: number; y0: number; w: number; h: number; W: number; H: number; d: number
  /** The texel column under each device px column. */
  column: Int16Array
  /** The ground's own factor on its colour per channel at each device px, and the seam's alpha by device row. */
  tone: Float32Array; alpha: Uint8ClampedArray
  /** The swells' slope (across, along: a unit of height a px of ground) and cupping at each device px, and the snow's share there. */
  slope: Float32Array; snowAt: Float32Array
  /** Where thin snow leaves the ground bare (0 … 1) at each device px. */
  bare: Float32Array
  /** The foot's cover, snow and fields by texel column (smoothed), and the marks placed by it. */
  cover: Float32Array; snow: Float32Array; marks: Map<Kind, Body[]>; arid: number
  /** The px the marks' bodies cover (no cast falls over its own mark). */
  owned: Uint8Array
  /** The ground's own form's images, the marks' built for steps of the light, their casts', and the foot's colour image. */
  fixed?: Fixed; casts: Map<string, Scratch>; base?: { scratch: Scratch; image: ImageData }
}
interface Fixed { tone: Scratch; slope: [Scratch, Scratch, Scratch, Scratch]; cup: Scratch; bare?: Scratch; marks: Scratch
  /** The marks' lit sides: under the sky, under the sun, and toward a sun at each of `FACES` (its fall across). */
  sky: Scratch; sun: Scratch; faces: Scratch[] }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
function hash(a: number, b: number): number {
  let h = Math.imul(a * 374761393 + b * 668265263, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Paints the strip under the near plane's foot on each target (the shade target in its beam), from the plane's painted
 * texels (`t`, `own`), its ground form and its marks' light.
 */
export function paintRealStrip(ctx: Ctx2D, desc: LayerOf<'plane'>, env: PaintEnv, t: PlaneTexelCtx, own: OwnGround, ground: GroundForm, light: MarkLight): void {
  const strip = desc.strip
  if (!strip) return
  const top = strip.top, bottom = desc.bounds.y + desc.bounds.h
  if (bottom - top < 1) return
  const d = Math.max(1, Math.min(2, Math.round(env.scale)))
  const land = landOf(t, ground, top, bottom, d, desc.grain.seed)
  const colour = footColour(t, own)
  for (const [target, shaded] of env.shade ? [[ctx, false], [env.shade, true]] as const : [[ctx, false]] as const) {
    paintBase(target, env, t, land, shaded ? colour.shade : colour.lit, shaded ? colour.seamShade : colour.seamLit, top, bottom)
    paintForm(target, env, land, light, shaded)
  }
}

/** Each texel column's colour at the plane's foot: lit, and in the shade's beam; smoothed wide, and less where it meets the foot. */
function footColour(t: PlaneTexelCtx, own: OwnGround) {
  const { wPx: cols, hPx: rows, bounds, texel, footY } = t, diffuse = shadowBeam(t.litField)
  const lit = new Float32Array(cols * 3), shade = new Float32Array(cols * 3), rho: [number, number, number] = [0, 0, 0]
  // Every `FOOT_STEP`th column (the colour is smoothed over many after), the rest between them.
  for (let i = 0; i < cols; i = i + FOOT_STEP < cols || i === cols - 1 ? i + FOOT_STEP : cols - 1) {
    const x = bounds.x + (i + 0.5) * texel
    for (let k = 0; k < FOOT_ROWS; k++) {
      const y = footY[i] - (k + 0.5) * texel, j = Math.max(0, Math.min(rows - 1, Math.floor((y - bounds.y) / texel))), n = j * cols + i
      own.rho(n, rho)
      const s = samplePlaneTexel(t, i, x, y, rho)
      const turned = own.turn(n, i, s)
      const a = shadeTexelSrgb(t, s, turned), b = shadeTexelSrgb(t, s, Math.min(1, turned), diffuse)
      for (let c = 0; c < 3; c++) { lit[i * 3 + c] += a[c] / FOOT_ROWS; shade[i * 3 + c] += b[c] / FOOT_ROWS }
    }
  }
  for (let i = 0; i < cols - 1; i++) {
    if (i % FOOT_STEP === 0) continue
    const l = i - (i % FOOT_STEP), r = Math.min(cols - 1, l + FOOT_STEP), k = (i - l) / (r - l)
    for (let c = 0; c < 3; c++) {
      lit[i * 3 + c] = lit[l * 3 + c] + (lit[r * 3 + c] - lit[l * 3 + c]) * k
      shade[i * 3 + c] = shade[l * 3 + c] + (shade[r * 3 + c] - shade[l * 3 + c]) * k
    }
  }
  return { lit: smoothed(lit, cols, 3, WIDE), shade: smoothed(shade, cols, 3, WIDE), seamLit: smoothed(lit, cols, 3, SPREAD), seamShade: smoothed(shade, cols, 3, SPREAD) }
}

/** A running mean across the columns (`spread` each side), per channel. */
function smoothed(a: Float32Array, cols: number, ch: number, spread: number): Float32Array {
  const out = new Float32Array(a.length), sum = new Float64Array((cols + 1) * ch)
  for (let i = 0; i < cols; i++) for (let c = 0; c < ch; c++) sum[(i + 1) * ch + c] = sum[i * ch + c] + a[i * ch + c]
  for (let i = 0; i < cols; i++) {
    const lo = Math.max(0, i - spread), hi = Math.min(cols - 1, i + spread)
    for (let c = 0; c < ch; c++) out[i * ch + c] = (sum[(hi + 1) * ch + c] - sum[lo * ch + c]) / (hi - lo + 1)
  }
  return out
}

/** How near the eye a row of the strip is: 1 at its top, `NEARER` at its bottom (the scale its ground is seen at). */
const scaleAt = (z: number) => 1 + (NEARER - 1) * z

/**
 * A fractal grown by `s` about the screen's own px: the octave under it and the next coarser, eased between by where `s`
 * lies between their sizes (at a variance kept even), so a feature grows toward the eye as the ground does without the
 * lateral convergence of a sheared mapping (over a strip this short, that drew every feature out into diagonal streaks).
 */
const TURN = [Math.cos(0.47), Math.sin(0.47)] as const
function zoomed(seed: number, x: number, y: number, s: number, fx: number, fy: number, oct: number, turned = true): number {
  const k = Math.log2(Math.max(1, s)), n = Math.floor(k), t = k - n, u = t * t * (3 - 2 * t), a = 2 ** -n
  // Turned off the screen's axes, so the noise's lattice never shows as rows or squares.
  // (A field drawn out along the screen's rows on purpose, a drift's ridges across the wind, keeps them.)
  const rx = turned ? TURN[0] * x - TURN[1] * y : x, ry = turned ? TURN[1] * x + TURN[0] * y : y
  const p = fractal(seed, rx * a, ry * a, fx, fy, oct) - 0.5, q = fractal(seed + 101, rx * a / 2, ry * a / 2, fx, fy, oct) - 0.5
  return 0.5 + (p * (1 - u) + q * u) / Math.hypot(1 - u, u)
}

/** The foot's colour under the strip: a small image (texel columns × `BASE_ROW` px rows), drawn smoothed over it. */
function paintBase(target: Ctx2D, env: PaintEnv, t: PlaneTexelCtx, land: Land, wide: Float32Array, near: Float32Array, top: number, bottom: number) {
  const cols = t.wPx, rows = Math.ceil(land.h / BASE_ROW)
  if (land.base?.image.width !== cols || land.base.image.height !== rows) {
    const scratch = env.canvas(cols, rows)
    land.base = { scratch, image: scratch.ctx.createImageData(cols, rows) }
  }
  const { scratch, image } = land.base, data = image.data
  for (let r = 0; r < rows; r++) {
    const y = land.y0 + (r + 0.5) * BASE_ROW, z = clamp01((y - top) / Math.max(1, bottom - top))
    const seam = y < top ? clamp01((y - (top - SEAM)) / SEAM) : 1, k = clamp01(z / WIDENS), keep = 1 - k * k * (3 - 2 * k)
    for (let i = 0, n = r * cols * 4; i < cols; i++, n += 4) {
      for (let c = 0; c < 3; c++) data[n + c] = 255 * (wide[i * 3 + c] + (near[i * 3 + c] - wide[i * 3 + c]) * keep)
      data[n + 3] = 255 * seam
    }
  }
  scratch.ctx.putImageData(image, 0, 0)
  target.save()
  target.imageSmoothingEnabled = true
  target.drawImage(scratch.canvas as CanvasImageSource, t.bounds.x, land.y0, cols * t.texel, rows * BASE_ROW)
  target.restore()
}

const lands = new WeakMap<GroundForm, Map<string, Land>>()

/** The strip's ground for a plane's ground form, its box and its snow: built once, kept with the form. */
function landOf(t: PlaneTexelCtx, ground: GroundForm, top: number, bottom: number, d: number, seed: number): Land {
  const { wPx: cols, footY, bounds } = t
  // The foot's snow by column (it lies there or not as the texels' does).
  const snowRaw = new Float32Array(cols)
  let snowSum = 0
  for (let i = 0; i < cols; i++) if (t.snowY && footY[i] <= t.snowY[i] + 3) { snowRaw[i] = t.snowCover; snowSum += t.snowCover }
  let held = lands.get(ground)
  if (!held) lands.set(ground, held = new Map())
  const key = `${top}:${bottom}:${d}:${bounds.x}:${bounds.w}:${seed}:${Math.round(snowSum * 100)}`
  const had = held.get(key)
  if (had) return had
  if (held.size > 3) held.clear()
  const made = makeLand(t, ground, top, bottom, d, seed, snowRaw)
  held.set(key, made)
  return made
}

function makeLand(t: PlaneTexelCtx, ground: GroundForm, top: number, bottom: number, d: number, seed0: number, snowRaw: Float32Array): Land {
  const { bounds, texel, wPx: cols, hPx: rows, footY } = t, seed = t.seed + SEED
  // The foot's cover and fields by column (the rows just over the foot).
  const coverRaw = new Float32Array(cols * COVER), field = new Uint8Array(cols)
  for (let i = 0; i < cols; i++) {
    for (let k = 0; k < FOOT_ROWS; k++) {
      const y = footY[i] - (k + 0.5) * texel, j = Math.max(0, Math.min(rows - 1, Math.floor((y - bounds.y) / texel))), n = j * cols + i
      for (let c = 0; c < COVER; c++) coverRaw[i * COVER + c] += ground.cover[n * COVER + c] / FOOT_ROWS
      if (ground.field[n]) field[i] = 1
    }
  }
  const cover = smoothed(coverRaw, cols, COVER, SPREAD), snow = smoothed(snowRaw, cols, 1, SPREAD)
  const x0 = bounds.x, w = Math.max(1, Math.ceil(bounds.w)), y0 = Math.floor(top) - SEAM, h = Math.max(1, Math.ceil(bottom) - y0)
  const W = w * d, H = h * d, span = Math.max(1, bottom - top)
  const column = new Int16Array(W)
  for (let xx = 0; xx < W; xx++) column[xx] = Math.max(0, Math.min(cols - 1, Math.floor((xx + 0.5) / d / texel)))
  // Each device row's nearness and its ground along (rows summed, a slant flattening less nearer); the growth with
  // nearness is the zoom's, across and along alike, so a feature keeps its shape.
  const zs = new Float32Array(H), alpha = new Uint8ClampedArray(H)
  const along = new Float32Array(H)
  for (let jj = 0; jj < H; jj++) {
    const y = y0 + (jj + 0.5) / d, z = clamp01((y - top) / span)
    zs[jj] = z
    alpha[jj] = 255 * (y < top ? clamp01((y - (top - SEAM)) / SEAM) : 1)
  }
  for (let jj = 0, sum = 0; jj < H; jj++) {
    const z = zs[jj], row = (FLAT[0] + (FLAT[1] - FLAT[0]) * z) / d
    along[jj] = sum + row / 2
    sum += row
  }
  // The broad fields (patches, mottle, swells) at the css px of the screen, read at each device px between them; the
  // grit at the device px, at the screen's own px (no slant: at its size a flattened row aliased into streaks).
  const patch = new Float32Array(w * h), lay = new Float32Array(w * h), mottle = new Float32Array(w * h), form = new Float32Array(w * h * 3), height = new Float32Array(w * h)
  const heightAt = (gx: number, gy: number, white: number, sb: number) => {
    const bare = white < 0.98 ? zoomed(seed + 11, gx, gy, sb, 1 / SWELL, 1 / SWELL, 2) : 0
    const drift = white > 0.02 ? zoomed(seed + 13, gx, gy, sb, 1 / DRIFT, 1.6 / DRIFT, 2, false) : 0
    return bare + (drift - bare) * Math.min(1, white * 1.5)
  }
  for (let j = 0; j < h; j++) {
    const jj = Math.min(H - 1, j * d + (d >> 1)), z = zs[jj], s = scaleAt(z), gy = along[jj], sb = s ** BROAD, sh = Math.sqrt(s)
    for (let x = 0; x < w; x++) {
      const gx = x0 + x + 0.5, n = j * w + x, white = snow[column[Math.min(W - 1, x * d)]]
      patch[n] = zoomed(seed, gx, gy, sb, 1 / PATCH, 1 / PATCH, 3) - 0.5
      lay[n] = zoomed(seed + 3, gx, gy, sb, 1 / (PATCH * 0.45), 1 / (PATCH * 0.45), 1) - 0.5
      mottle[n] = zoomed(seed + 9, gx, gy, sh, 1 / MOTTLE, 1 / MOTTLE, 1) - 0.5
      // The swells' slope across and along the ground (a unit of height a px of ground, its size grown with the
      // swell's), and their cupping (hollows < 0).
      const e = 1.5 * sb, f = 10 * sb, h0 = heightAt(gx, gy, white, sb), hl = heightAt(gx - e, gy, white, sb), hr = heightAt(gx + e, gy, white, sb)
      const hu = heightAt(gx, gy - e, white, sb), hd = heightAt(gx, gy + e, white, sb)
      const around = (heightAt(gx - f, gy, white, sb) + heightAt(gx + f, gy, white, sb) + heightAt(gx, gy - f, white, sb) + heightAt(gx, gy + f, white, sb)) / 4
      form[n * 3] = (hr - hl) / (2 * 1.5); form[n * 3 + 1] = (hd - hu) / (2 * 1.5); form[n * 3 + 2] = h0 - around
      height[n] = h0
    }
  }
  const tone = new Float32Array(W * H * 3), slope = new Float32Array(W * H * 3), snowAt = new Float32Array(W * H), bareAt = new Float32Array(W * H)
  for (let jj = 0; jj < H; jj++) {
    const fy = Math.max(0, Math.min(h - 1, (jj + 0.5) / d - 0.5)), j = Math.floor(fy), j1 = Math.min(h - 1, j + 1), ty = fy - j, s = scaleAt(zs[jj]), gy = y0 + (jj + 0.5) / d, gh = along[jj], sh = Math.sqrt(s), grow = SWELL_NEAR[0] + (SWELL_NEAR[1] - SWELL_NEAR[0]) * zs[jj]
    for (let xx = 0; xx < W; xx++) {
      const i = column[xx], o = i * COVER, n = jj * W + xx
      const fx = Math.max(0, Math.min(w - 1.001, (xx + 0.5) / d - 0.5)), x = Math.floor(fx), tx = fx - x
      const p = j * w + x, p1 = p + 1, p2 = p + (j1 - j) * w, p3 = p2 + 1
      const at = (a: Float32Array, k = 1, c = 0) => {
        const top = a[p * k + c] + (a[p1 * k + c] - a[p * k + c]) * tx, low = a[p2 * k + c] + (a[p3 * k + c] - a[p2 * k + c]) * tx
        return top + (low - top) * ty
      }
      const px = x0 + (xx + 0.5) / d
      const bush = cover[o], stone = cover[o + 1], grass = cover[o + 2], open = 1 - cover[o + 4], white = snow[i]
      // Thin snow: the ground bare on the swells' tops and the patches' dark, as much as the snow leaves.
      // Thin snow's bare ground: finer than the swells, in the hollows the wind leaves and on the ridges it scours.
      const fine = white > 0.02 && white < 0.98 ? zoomed(seed + 15, px, gh, sh, 1 / BARE_PX, 1.4 / BARE_PX, 3) - 0.5 : 0
      const pat = at(patch), ridge = 0.35 * (at(height) - 0.5) + 0.2 * pat + 0.8 * fine
      const bare = white > 0.02 && white < 0.98 ? clamp01((ridge - 0.42 * white + 0.18) * 14) : white >= 0.98 ? 0 : 1
      const covered = white * (1 - bare)
      snowAt[n] = covered; bareAt[n] = white > 0.02 ? bare : 0
      for (let c = 0; c < 3; c++) slope[n * 3 + c] = at(form, 3, c) * grow
      const soil = Math.max(-1, Math.min(1, 4 * pat)), q = at(lay)
      const grassy = clamp01(4 * q) * grass * open, rocky = clamp01(-4 * q) * stone
      const g = zoomed(seed + 7, px, gy, s, 1 / GRIT_PX, 1 / GRIT_PX, 3) - 0.5, grit = g * 2 * GRIT
      const speck = (g > 0 ? SPECKED * clamp01((g - SPECKS) * 12) : -CRUMBED * clamp01((-g - CRUMBS) * 12)) * (0.6 + 0.4 * (stone + (1 - open)))
      const m = at(mottle), blot = BLOT * clamp01((-m - 0.22 + 0.25 * bush) * 8) * (0.3 + 0.7 * bush) * open
      // Under snow the ground's grit and tints are gone; its swells stay (raked by the light), its mottle a soft unevenness.
      const shows = 1 - covered, lift = white > 0.02 && white < 0.98 ? covered * SNOW_LIFT * (1 - white) : 0
      const value = DEEPER * (1 + (PATCHY * soil * (0.5 + 0.5 * open) + grit + speck) * shows + MOTTLED * 2 * m * (1 - 0.7 * covered) - blot * shows) + lift
      for (let c = 0; c < 3; c++) {
        tone[n * 3 + c] = value * (1 + (Math.max(0, soil) * 0.5 * (SOIL[c] - 1) + grassy * (GRASS[c] - 1) + rocky * (BARE[c] - 1)) * shows)
      }
    }
  }
  const marks = placeMarks(t, cover, snow, field, x0, w, top, span, ground.arid, seed0)
  return { x0, y0, w, h, W, H, d, column, tone, alpha, slope, snowAt, bare: bareAt, cover, snow, marks, arid: ground.arid, owned: new Uint8Array(W * H), casts: new Map() }
}

/** Where the strip's marks stand and how large, each kind by the foot's cover under it (fewer under snow, none in a field). */
function placeMarks(t: PlaneTexelCtx, cover: Float32Array, snow: Float32Array, field: Uint8Array, x0: number, w: number, top: number, span: number,
  arid: number, seed: number): Map<Kind, Body[]> {
  const { texel, wPx: cols } = t, kinds: Kind[] = ['gravel', 'tuft', 'stone', 'scrub'], placed = new Map<Kind, Body[]>()
  // As many as the ground under the strip holds: its rows nearer hold less ground (by the square of their scale).
  const ground = w * span * MARKS / 1000, k = NEARER - 1
  kinds.forEach((kind, kk) => {
    const out: Body[] = []
    const most = Math.round(ground * DENSITY[kind] * (kind === 'stone' ? 1 + arid : 1))
    for (let m = 0; m < most; m++) {
      const a = hash(seed + 131 * kk, m * 2), b = hash(seed + 977 * kk, m * 2 + 1), keep = hash(seed + 7 + kk, m * 3)
      // Down the strip as the ground lies under it (the inverse of its share, 1 − 1/scale).
      const s = (1 - b * (1 - NEARER ** -SPREAD_DOWN)) ** (-1 / SPREAD_DOWN), z = (s - 1) / k, y = top + 0.5 + z * (span - 0.5)
      const x = x0 + a * w, i = Math.max(0, Math.min(cols - 1, Math.floor((x - x0) / texel))), o = i * COVER
      const open = 1 - cover[o + 4], white = snow[i]
      const share = kind === 'stone' ? Math.max(cover[o + 1], 0.5 * arid) : kind === 'gravel' ? Math.max(cover[o + 1], arid)
        : kind === 'scrub' ? cover[o] : cover[o + 2] * (1 - arid)
      const buried = kind === 'tuft' ? clamp01(1 - white / TUFT_SNOW) : 1 - (1 - BURIED) * white
      const want = (LONE[kind] + (DENSITY[kind] - LONE[kind]) * share) / DENSITY[kind] * open * buried
      // A field's ground is its rows': no scrub nor stones in it.
      if (keep > want || field[i]) continue
      out.push({ x, y, r: RADIUS[kind] * s * (0.55 + 0.9 * hash(seed + 5 + kk, m) ** 2), i, s: seed + kk * 7919 + m, tone: hash(seed + 17 + kk, m) })
    }
    // The farther first, so the nearer stand over them.
    placed.set(kind, out.sort((p, q) => p.y - q.y))
  })
  return placed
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
  const { W, H, tone, slope, snowAt, bare, snow, column } = land, N = W * H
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
      const white = snow[column[n % W]]
      for (let c = 0; c < 3; c++) B[n * 4 + c] = 255 * (1 - b * white * (1 - BARE_TINT[c]))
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
  const { W, H, d, x0, y0, cover, snow, marks, owned } = land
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
    pebble(x, y, r, b, W, H, snow[b.i], put, lift)
  }
  for (const b of marks.get('tuft')!) {
    const [x, y, r] = at(b)
    tuft(x, y, r, b, W, H, least, lift)
  }
  for (const b of marks.get('stone')!) {
    const [x, y, r] = at(b)
    stone(x, y, r, b, W, H, snow[b.i], put, least, mix, lift, owned)
  }
  for (const b of marks.get('scrub')!) {
    const [x, y, r] = at(b)
    const green = clamp01(cover[b.i * COVER + 3]), tint: RGB = [0, 1, 2].map((c) => CROWN_DRY[c] + (CROWN[c] - CROWN_DRY[c]) * green) as unknown as RGB
    scrub(x, y, r, b, W, H, snow[b.i], tint, put, lift, owned)
  }
  lit.count = count
  return lit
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
