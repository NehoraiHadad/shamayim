import { EXPOSURE_GAMMA } from '../../../model/landRadiance'
import type { LayerOf } from '../../../model/types'
import type { Ctx2D, PaintEnv } from '../../shared/base/hand'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import { metresAt } from '../../shared/land/planeMetres'
import { COVER, type GroundForm } from './groundForm'
import { layMidForm } from './midLight'

/*
 * The things a photograph of a hillside resolves at the screen's own px, over the ground's texels: scrub clumps (a dark
 * crown lit on the sun's side, its shadow cast on the ground away from it), limestone (a pale lit top over a dark under-edge
 * and its shadow), tufts of dry grass (a dark foot under a lit tip), and the stone terraces' lit lip over the dark of their
 * riser. Each is laid where the ground's own cover says (scrub in the scrub, stone in the rock, tufts in the grass), at the
 * size its true size takes at its true distance (the plane's `metres`): a bush or a stone a km off is a device px or less,
 * laid as one px of its share of the ground (fewer of them, never larger than they are), a terrace's wall a faint line.
 *
 * They take the ground's colour and light: the dark of each a multiply (a share of the ground's own value, as strong in the
 * evening's dark as at noon), its light an overlay (a lift of its own value); only the sun's part (lit sides, lit tops,
 * cast shadows) follows the sun on each texel. Pure: the marks are a function of the plane's ground form (cached with it),
 * their light of the light given.
 */

/** Device px of the marks' buffer at most (a guard). */
const MOST_PX = 4_000_000
/** The marks' kinds. */
const SHRUB = 0, STONE = 1, TUFT = 2, GRAVEL = 3

/** A mark's true radius (m): a scrub crown (a dry one smaller), a stone, a tuft of grass. */
const SHRUB_M = 1.1, STONE_M = 0.35, TUFT_M = 0.3
/**
 * The least radius (css px) a mark is counted and laid at: smaller ones are laid as a px each, fewer of them, as many as
 * cover the share of the ground the true ones would (so the ground's tone holds), never one drawn larger than a px.
 */
const LEAST = 0.3
/** Metres a css px spans on a plane that carries no true scale (`PlaneMetres`). */
const FALLBACK_M: Record<LayerOf<'plane'>['plane'], number> = { back: 120, far: 45, near: 12 }
/** How much of the ground each kind covers where its cover is whole, and where it is not (the scattered ones). */
const SHRUBS = 0.5, SHRUBS_LONE = 0.05, STONES = 0.2, STONES_LONE = 0.012, TUFTS = 0.55
/**
 * A desert's ground (the crater, the cliffs over the Dead Sea): its gravel's cover where it is bare and under the rock
 * (the scree a ledge sheds down the slope, read this many texels up), a pebble's radius (css px); a desert stone's spread
 * of sizes (a few boulders among many small); its rocks' dark varnish (a share of the ground's value, warm), and the
 * share of its stones left pale (limestone among the flint).
 */
const GRAVELS = 0.05, GRIT = 0.035, SCREE = 2.2, SCREE_UP = 4, PEBBLE = 0.36, BOULDERS = 1.4
/** A desert's rocks: fewer than a hillside's stones (a share of their count) and larger (of their size), so each reads. */
const DESERT_STONES = 0.55, DESERT_SIZE = 1.25
/** The soil's grit by plane: a far plane's is lost in its texels' own grain. */
const GRITTY: Record<LayerOf<'plane'>['plane'], number> = { back: 0, far: 0.35, near: 1 }
const VARNISH = [0.5, 0.44, 0.38] as const, PALE = 0.22
/** The share of each plane's marks (the far planes' fewer under the haze), and their strength. */
const PLANE: Record<LayerOf<'plane'>['plane'], { count: number; strength: number }> = {
  back: { count: 0.32, strength: 0.22 }, far: { count: 0.72, strength: 0.48 }, near: { count: 1, strength: 0.86 },
}
/** The strength of the ground's middle-scale form by plane (`midLight.ts`): the haze quiets the far ones further. */
const MID_FORM: Record<LayerOf<'plane'>['plane'], number> = { back: 0.45, far: 0.75, near: 1 }
/** A scrub crown's dark (a share of the ground's value) where green and where dry; how far its lit side comes back. */
const CROWN_GREEN = [0.34, 0.43, 0.27] as const, CROWN_DRY = [0.46, 0.43, 0.38] as const, CROWN_LIT = 0.62
/** A backlit crown's rim (a lift of the ground's value, of the rim's strength). */
const CROWN_RIM = 1.2
/** Under this radius (device px) a mark is grit; how much of it is left with no sun, on the near plane and beyond. */
const TINY_PX = 1.4, TINY = { near: 0.6, far: 0.3 } as const
/** How much of the way a backlit shadow goes to the full beam's (at a sun wholly ahead). */
const CAST_AHEAD = 0.7
/**
 * A cast shadow's dark against the ground lit about it (of the display's: the beam's share of that ground's light gone,
 * through the land's exposure gamma), and how long a shadow is (of the mark's size) at the most. The sky light left in a
 * shadow is bluer than the beam it lacks: its blue keeps this share more.
 */
const CAST = 1, LONGEST = 4.5, CAST_BLUE = 0.9
/** A crown's shadow as three overlapping ovals along its run: where along it (of its length), their size, their dark. */
const SHRUB_CAST = [[0.12, 1, 0.85], [0.5, 0.8, 0.45], [0.85, 0.6, 0.3]] as const
/** The share of its shadow's length a stone keeps at the crest of the near plane and beyond; a desert rock's corners. */
const REACH_FAR = 0.3, CORNERS = 7
/**
 * A stone's lit top (a lift of the ground's value: under the sky its pale albedo's over the soil's, and in the sun a little
 * more where it faces the beam; the ground round it takes the same sun, so never a glow), its shaded face and the dark
 * crevice under it.
 */
const STONE_TOP = 0.1, STONE_TOP_SKY = 0.09, STONE_FACE = 0.3, CREVICE = 0.45
/** A tuft's dark foot and lit tip. */
const TUFT_FOOT = 0.3, TUFT_TIP = 0.12
/**
 * A terrace's lit lip and the dark of its riser below, where its wall is a device px high and more; its wall's true height
 * (m) and how much the land's drawing stands it up (the ridges' own relief), so a far wall is a share of its px.
 */
const LIP = 0.16, RISER = 0.34, WALL_M = 1.2, WALL_RELIEF = 3

export interface MarkLight {
  /** The sun's reach on each texel (its visibility times its rake), 0 where it does not come. */
  sun: Float32Array
  /** How much of each texel the haze leaves to be seen (1 − its share): the marks fade under it as the ground does. */
  clear: Float32Array
  /** The share of the light that is the sun's (0 by night and under overcast). */
  share: number
  /** The share of the light that is the beam the marks' shadows are cast by: the sun's, or by night the moon's (softened). */
  beam: number
  /** How bright the hour is (0 by night, 1 by day): the marks' own dark is quieter in the dark. */
  day: number
  /** The direction the sun's shadows fall on the screen (x, y per unit of length), and how long they are. */
  fall: readonly [number, number]; long: number
  /** How strongly a low sun ahead of the eye rims the crest with light (0 … 1). */
  rim: number
  /** That rim at a css px column of the skyline: near the sun's bearing, where the sky stands behind it (0 … 1). */
  rimAt: (x: number) => number
  /** How far the sun stands ahead of the eye and low (0 … 1): the marks are seen from their shade side, rimmed. */
  ahead: number
  /** The sun's colour (its largest channel 1): the light a backlit rim lets through. */
  tint: readonly [number, number, number]
}

/** Each mark's place, the radius it is laid at and its true one (css px), its kind, tone and texel. */
interface Marks { count: number; x: Float32Array; y: Float32Array; r: Float32Array; own: Float32Array; kind: Uint8Array; tone: Float32Array; n: Uint32Array }

const held = new WeakMap<GroundForm, Marks>()

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a * 374761393 + b * 668265263 + c * 2246822519, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** The marks of a plane's ground, kept with it. */
function marksOf(t: PlaneTexelCtx, desc: LayerOf<'plane'>, ground: GroundForm): Marks {
  const had = held.get(ground)
  if (had) return had
  const { wPx: cols, hPx: rows, bounds, crestY, footY, texel, seed } = t, { cover, near, arid } = ground
  const share = PLANE[desc.plane].count, area = texel * texel, fallback = FALLBACK_M[desc.plane]
  const x: number[] = [], y: number[] = [], r: number[] = [], own: number[] = [], kind: number[] = [], tone: number[] = [], at: number[] = []
  for (let j = 0, n = 0; j < rows; j++) for (let i = 0; i < cols; i++, n++) {
    const py = bounds.y + (j + 0.5) * texel
    if (py < crestY[i] + 0.4 || py > footY[i] + texel) continue
    const o = n * COVER, bush = cover[o], stone = cover[o + 1], grass = cover[o + 2], green = cover[o + 3], open = 1 - cover[o + 4]
    if (open <= 0.05) continue
    // A field's ground is its rows' (`fieldRows`): no scrub nor stones in it.
    if (ground.field[n]) continue
    const v = near[n], metres = metresAt(desc.metres, bounds, bounds.x + (i + 0.5) * texel, v, fallback)
    // Its true radius (css px), and the one it is counted at.
    const each = (k: number, cover: number, radius: number) => {
      const counted = Math.max(LEAST, radius), want = share * open * cover * area / (Math.PI * counted * counted)
      const h = hash(seed + 977 * k, i, j), whole = Math.floor(want), count = whole + (h * 4.7 % 1 < want - whole ? 1 : 0)
      for (let m = 0; m < count; m++) {
        const a = hash(seed + 31 * m + k, i * 3 + 1, j * 5 + 2), b = hash(seed + 53 * m + k, j * 7 + 3, i * 11 + 5)
        x.push(bounds.x + (i + a) * texel); y.push(bounds.y + (j + b) * texel)
        // A desert's stones run from grit to boulders, most of them small.
        const h = hash(seed + 7 * m, i + 17 * k, j), spread = k === STONE && arid > 0.3 ? 0.6 + BOULDERS * h * h : 0.6 + 0.85 * h
        r.push(counted * spread); own.push(radius * spread)
        kind.push(k); tone.push(k === SHRUB ? green : hash(seed + m, j, i + 3 * k)); at.push(n)
      }
    }
    // Scrub is thin where the land is dry: a desert's few bushes are small and far apart.
    each(SHRUB, (SHRUBS * bush + SHRUBS_LONE * (0.3 + green)) * (0.3 + 0.7 * green), SHRUB_M / metres * (0.7 + 0.3 * green))
    const desert = Math.min(1, Math.max(0, (arid - 0.3) / 0.4))
    each(STONE, (STONES * stone + STONES_LONE * (1 - grass)) * (1 - (1 - DESERT_STONES) * desert), STONE_M / metres * (1 + (DESERT_SIZE - 1) * desert))
    // The desert's gravel: dark flint pebbles over its bare ground, thickest in the scree under a ledge.
    // Elsewhere the soil's own grit between the cover, so the ground under sparse marks is never a smooth wash.
    const up = n - SCREE_UP * cols, scree = up >= 0 ? cover[up * COVER + 1] : 0
    const gravel = GRAVELS * arid * (1 - 0.6 * stone) * (0.5 + SCREE * scree) + GRIT * GRITTY[desc.plane] * (1 - arid) * (1 - 0.5 * grass)
    if (gravel > 0.002) each(GRAVEL, gravel * (1 - bush), PEBBLE * (0.6 + 0.5 * v))
    // Grass shows as tufts only where they are a px and more (the strip's, at the eye's feet; a plane's are in its texels).
    if (TUFT_M / metres >= LEAST) each(TUFT, TUFTS * grass * (1 - bush), TUFT_M / metres)
  }
  const marks: Marks = {
    count: x.length, x: Float32Array.from(x), y: Float32Array.from(y), r: Float32Array.from(r), own: Float32Array.from(own), kind: Uint8Array.from(kind),
    tone: Float32Array.from(tone), n: Uint32Array.from(at),
  }
  held.set(ground, marks)
  return marks
}

/** The images the marks are laid into (kept between paints of a size), and the light and pose they were last laid for. */
let images: { w: number; h: number; body: ImageData; cast: ImageData; lift: ImageData; glow: ImageData } | undefined
let laid: { light: MarkLight; ox: number; oy: number; s: number; desc: LayerOf<'plane'> } | undefined
const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
/** A px of each image left as it is: white under a multiply, mid grey under an overlay (both opaque). */
const WHITE = 0xffffffff, MID = LITTLE ? 0xff808080 : 0x808080ff

/**
 * Lays the marks over a plane's lit ground on `target` (the light canvas, or with `beam` false its shade twin, which has no
 * sun: it takes their bodies, not their lit sides nor their cast shadows), in the current pose, before the plane's outline
 * mask. The light canvas is laid first; its twin, in the same pose, reuses its images.
 */
export function paintGroundMarks(target: Ctx2D, t: PlaneTexelCtx, desc: LayerOf<'plane'>, env: PaintEnv, ground: GroundForm, light: MarkLight,
  beam: boolean, amount: number): void {
  const m = target.getTransform()
  if (!m || amount <= 0) return
  const { bounds } = t, ox = Math.floor(m.e + bounds.x * m.a), oy = Math.floor(m.f + bounds.y * m.d)
  const w = Math.ceil(bounds.w * m.a) + 2, h = Math.ceil(bounds.h * m.d) + 2, s = m.a
  if (w <= 0 || h <= 0 || w * h > MOST_PX) return
  const scratch = env.canvas(w, h)
  if (images?.w !== w || images.h !== h) {
    const make = () => scratch.ctx.createImageData(w, h)
    images = { w, h, body: make(), cast: make(), lift: make(), glow: make() }
    laid = undefined
  }
  if (laid?.light !== light || laid.ox !== ox || laid.oy !== oy || laid.s !== s || laid.desc !== desc) {
    lay(images, t, desc, ground, light, amount, w, h, s, m.e - ox, m.f - oy)
    laid = { light, ox, oy, s, desc }
  }
  const put = (image: ImageData, mode: GlobalCompositeOperation) => {
    scratch.ctx.putImageData(image, 0, 0)
    target.save()
    target.setTransform(1, 0, 0, 1, 0, 0)
    target.imageSmoothingEnabled = false
    target.globalCompositeOperation = mode
    target.drawImage(scratch.canvas as CanvasImageSource, ox, oy)
    target.restore()
  }
  put(images.body, 'multiply')
  if (!beam) return
  if (light.beam > 0.02) put(images.cast, 'multiply')
  put(images.lift, 'overlay')
  if (light.rim > 0.02) put(images.glow, 'lighter')
}

/** An oval's px (its box, from `x0`, `y0`): the coverage of each (antialiased over a px) and where in it (−1…1 each way). */
const oval = { x0: 0, y0: 0, cols: 0, rows: 0, cover: new Float32Array(1024), u: new Float32Array(1024), v: new Float32Array(1024) }

/** Stamps an oval centred on (`cx`, `cy`) with radii `rx`, `ry` (device px) into `oval`, clipped to `w` × `h`; false if none. */
function stamp(cx: number, cy: number, rx: number, ry: number, w: number, h: number): boolean {
  const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(w - 1, Math.ceil(cx + rx)), y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(h - 1, Math.ceil(cy + ry))
  const cols = x1 - x0 + 1, rows = y1 - y0 + 1
  if (cols <= 0 || rows <= 0) return false
  if (cols * rows > oval.cover.length) {
    const size = 2 * cols * rows
    oval.cover = new Float32Array(size); oval.u = new Float32Array(size); oval.v = new Float32Array(size)
  }
  const edge = Math.max(0.5, Math.min(rx, ry)), irx = 1 / rx, iry = 1 / ry, out = (1 + 0.5 / edge) ** 2, whole = Math.max(0, 1 - 0.5 / edge) ** 2
  const { cover, u: us, v: vs } = oval
  for (let j = 0, q = 0; j < rows; j++) {
    const v = (y0 + j + 0.5 - cy) * iry, vv = v * v
    for (let i = 0; i < cols; i++, q++) {
      const u = (x0 + i + 0.5 - cx) * irx, dd = u * u + vv
      cover[q] = dd >= out ? 0 : dd <= whole ? 1 : Math.min(1, Math.max(0, (1 - Math.sqrt(dd)) * edge + 0.5))
      us[q] = u; vs[q] = v
    }
  }
  oval.x0 = x0; oval.y0 = y0; oval.cols = cols; oval.rows = rows
  return true
}

/** Multiplies the px under the stamped oval by `1 − by·cover` (a cast shadow, its blue a little less: the sky's light in it). */
function shade(into: Uint8ClampedArray, w: number, by: number) {
  const { x0, y0, cols, rows, cover } = oval
  for (let j = 0, q = 0; j < rows; j++) for (let i = 0, o = ((y0 + j) * w + x0) * 4; i < cols; i++, q++, o += 4) {
    const c = cover[q]
    if (c <= 0) continue
    const k = 1 - by * c
    into[o] *= k; into[o + 1] *= k; into[o + 2] *= 1 - by * c * CAST_BLUE
  }
}

/**
 * How dark a cast shadow is where the beam reaches the ground with `reach` (its visibility times its rake) and is `beam`
 * of the light: the share of the ground's light the beam gives there (`b`), gone, as the display shows it (`1 − (1 − b)^γ`).
 */
export function castDark(beam: number, reach: number): number {
  const r = beam * Math.min(1, Math.max(0, reach)), b = r / Math.max(1e-4, r + 1 - beam)
  return 1 - (1 - b) ** EXPOSURE_GAMMA
}

/** Lays every mark into the images, for a pose of `s` device px a css px, offset (`dx`, `dy`) device px. */
function lay(images: { body: ImageData; cast: ImageData; lift: ImageData; glow: ImageData }, t: PlaneTexelCtx, desc: LayerOf<'plane'>, ground: GroundForm,
  light: MarkLight, amount: number, w: number, h: number, s: number, dx: number, dy: number) {
  const body = images.body.data, cast = images.cast.data, lift = images.lift.data, glowing = images.glow.data
  if (light.rim > 0.02) glowing.fill(0)
  new Uint32Array(body.buffer, body.byteOffset, w * h).fill(WHITE)
  new Uint32Array(cast.buffer, cast.byteOffset, w * h).fill(WHITE)
  new Uint32Array(lift.buffer, lift.byteOffset, w * h).fill(MID)
  const marks = marksOf(t, desc, ground), strength = amount * PLANE[desc.plane].strength
  // The ground's middle-scale form first (its folds, ledges and clumps), the marks over it.
  layMidForm(images, t, desc, ground, light, amount * MID_FORM[desc.plane], w, h, s, dx, dy)
  // The marks' own dark: a crown is darker than the ground under any light, most under the sun (its own shadow side).
  // Under an even sky (overcast, rain) a bush is only its albedo darker than the grass round it: much less than in the sun.
  const quiet = strength * (0.22 + 0.16 * light.day + 0.62 * light.share), [fx, fy] = light.fall
  // Multiplies a px of an image by `1 − by·(1 − c)` per channel; or lifts it by `by` (the overlay's neutral is half: a lift
  // of `by` is `(1 + by) / 2`, on a ground under half its range a scale of 1 + by), warmed toward dry grass by `warm`.
  const darken = (into: Uint8ClampedArray, p: number, by: number, c0: number, c1: number, c2: number) => {
    const o = p * 4
    into[o] *= 1 - by * (1 - c0); into[o + 1] *= 1 - by * (1 - c1); into[o + 2] *= 1 - by * (1 - c2)
  }
  const shadow = (p: number, by: number) => { const o = p * 4, k = 1 - by; cast[o] *= k; cast[o + 1] *= k; cast[o + 2] *= 1 - by * CAST_BLUE }
  // The sun's light let through a backlit rim, added to the ground's (an overlay cannot lift a dark crown's edge).
  const [t0, t1, t2] = light.tint
  const glow = (p: number, by: number) => {
    const o = p * 4, k = 255 * by
    glowing[o] += k * t0; glowing[o + 1] += k * t1; glowing[o + 2] += k * t2; glowing[o + 3] = 255
  }
  const raise = (p: number, by: number, warm = 0) => {
    const o = p * 4, k = 127.5 * by
    lift[o] += k; lift[o + 1] += k * (1 - 0.15 * warm); lift[o + 2] += k * (0.92 - 0.5 * warm)
  }
  const desert = ground.arid > 0.3
  /**
   * A desert rock: an angular block (a broken polygon, flat on the ground), its sun's facet lit and its other in shade, the
   * whole of it darker than the pale ground under it (the varnish on flint and weathered limestone), its shadow cast.
   */
  const rock = (k: number, cx: number, cy: number, R: number, tone: number, sun: number, small: number, dim: number) => {
    const top = (STONE_TOP_SKY + STONE_TOP * sun) * strength * small, dark = quiet * small
    if (R < 1.4) {
      // A small one: a dark px, a lit one over it in the sun (never a pale dash).
      const xx = Math.round(cx), yy = Math.round(cy)
      if (xx < 0 || xx + 1 >= w || yy < 1 || yy >= h) return
      darken(body, yy * w + xx, 0.75 * dark, VARNISH[0], VARNISH[1], VARNISH[2])
      if (R > 0.9) darken(body, yy * w + xx + 1, 0.5 * dark, VARNISH[0], VARNISH[1], VARNISH[2])
      if (sun > 0.1) raise((yy - 1) * w + xx, 0.8 * top)
      return
    }
    const rx = (0.75 + 0.7 * tone) * R, ry = (0.5 + 0.45 * hash(k, 3, 1)) * R, by = cy - 0.45 * ry
    if (dim > 0.02) cast2(cx, cy + 0.15 * ry, rx, 0.45 * ry, reach(k), 0.9 * CAST * dim * strength * small)
    // Its outline: seven corners at broken angles and reaches round it (a block split and worn, never an even oval),
    // the foot cut flat.
    const vx: number[] = [], vy: number[] = []
    for (let m = 0; m < CORNERS; m++) {
      const a = (m + 0.7 * (hash(k, m, 11) - 0.5)) / CORNERS * 2 * Math.PI, d = 0.62 + 0.48 * hash(k, m, 13)
      vx.push(cx + Math.cos(a) * rx * d); vy.push(Math.min(by + 0.5 * ry, by + Math.sin(a) * ry * d))
    }
    const x0 = Math.max(0, Math.floor(cx - 1.2 * rx)), x1 = Math.min(w - 1, Math.ceil(cx + 1.2 * rx))
    const y0 = Math.max(0, Math.floor(by - 1.2 * ry)), y1 = Math.min(h - 1, Math.ceil(by + 0.6 * ry))
    const slant = (hash(k, 7, 17) - 0.5) * 0.9, lit = sx >= 0 ? 1 : -1, warm = 0.6 + 0.4 * tone
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const px = xx + 0.5, py = yy + 0.5
      // Even-odd: the worn outline is not convex.
      let inside = false
      for (let m = 0, l = CORNERS - 1; m < CORNERS; l = m++) {
        if ((vy[m] > py) !== (vy[l] > py) && px < (vx[l] - vx[m]) * (py - vy[m]) / (vy[l] - vy[m]) + vx[m]) inside = !inside
      }
      if (!inside) continue
      // Three faces, as a block shows them: its top (the upper part, taking the sky and a high sun), the face toward the
      // sun lit, the face away in its own shade, each a step apart, so it reads as a stone and not a flat dark slab.
      const p = yy * w + xx, facing = (px - (cx + (py - by) * slant)) * lit, up = (by - py) / ry
      if (up > 0.15 + 0.25 * hash(k, 5, 7)) {
        darken(body, p, dark * 0.25 * warm, VARNISH[0], VARNISH[1], VARNISH[2])
        raise(p, top * (0.8 + 0.4 * Math.min(1, up)))
      } else if (facing > 0) {
        darken(body, p, dark * 0.35 * warm, VARNISH[0], VARNISH[1], VARNISH[2])
        raise(p, 0.6 * top)
      } else darken(body, p, dark * (0.45 + 0.25 * sun) * warm, VARNISH[0] * 0.8, VARNISH[1] * 0.8, VARNISH[2] * 0.85)
    }
    // The crevice under its foot, where it meets the ground (its middle, not a line beyond it).
    const yy = Math.round(by + 0.5 * ry)
    if (R > 2.2 && yy >= 0 && yy < h) for (let xx = Math.max(0, Math.round(cx - 0.4 * rx)); xx <= Math.min(w - 1, Math.round(cx + 0.4 * rx)); xx++) {
      darken(body, yy * w + xx, dark * CREVICE * 0.7, 0.05, 0.05, 0.08)
    }
  }
  /**
   * A stone's cast shadow, tapered: its dark core at the foot and a fainter tail out along the beam (a long shadow's far
   * end is the penumbra's, soft and light), `along` its length in the stone's own widths.
   */
  const cast2 = (x: number, y: number, rx: number, ry: number, along: number, by: number) => {
    const ax = fx * along, ay = fy * along
    if (stamp(x + ax * rx * 0.3, y + ay * ry * 0.6, rx * (0.95 + 0.15 * along * Math.abs(fx)), ry, w, h)) shade(cast, w, 0.65 * by)
    if (along > 0.4 && stamp(x + ax * rx * 0.7, y + ay * ry * 1.2, rx * (0.6 + 0.3 * along * Math.abs(fx)), 0.7 * ry, w, h)) shade(cast, w, 0.4 * by)
  }
  /**
   * How long a stone's shadow is drawn: the sun's length near the eye, shorter up the plane and beyond, where a stone is a
   * few px and a long cast would join it into a dark slab (the eye reads its shadow there as its dark side, not a streak).
   */
  const reach = (k: number) => long * (desc.plane === 'near' ? REACH_FAR + (1 - REACH_FAR) * ground.near[marks.n[k]] ** 1.5 : REACH_FAR)
  // The sun's side of a mark on the screen: toward the lamp, and from above.
  // The px-sized marks (flecks, pebbles, crowns a px across) are the sun's grit: under an even sky, and with distance, quieter.
  const tiny = desc.plane === 'near' ? TINY.near + (1 - TINY.near) * light.share : TINY.far + (1 - TINY.far) * light.share
  const lx = -fx, ly = -0.75, ln = Math.hypot(lx, ly), sx = lx / ln, sy = ly / ln, long = Math.min(LONGEST, light.long)
  for (let k = 0; k < marks.count; k++) {
    const seen = light.clear[marks.n[k]]
    if (seen <= 0.02) continue
    const cx = marks.x[k] * s + dx, cy = marks.y[k] * s + dy
    const R = Math.max(0.55, marks.r[k] * s), small = seen * Math.min(1, marks.r[k] * s / 0.9) * (R < TINY_PX ? tiny : 1), tone = marks.tone[k]
    // The sun on this mark: none where the ground is in shade.
    const sun = light.share * Math.min(1, light.sun[marks.n[k]]), kind = marks.kind[k]
    // Whether the sun comes to it at all (a backlit crown's rim is lit through, whatever the beam's angle on the ground).
    const through = light.ahead > 0 ? Math.min(1, light.sun[marks.n[k]] / 0.06) : 0
    // Its shadow against the light: the ground about it takes the low beam at a graze, but the shadow a bush throws toward
    // the eye reads long and clear (as a photograph into the sun shows it).
    const reached = Math.min(1, light.sun[marks.n[k]]), dim = castDark(light.beam, reached)
    const sunCast = dim + (castDark(light.beam, through) - dim) * CAST_AHEAD * light.ahead
    if (kind === SHRUB) {
      const c0 = CROWN_DRY[0] + (CROWN_GREEN[0] - CROWN_DRY[0]) * tone, c1 = CROWN_DRY[1] + (CROWN_GREEN[1] - CROWN_DRY[1]) * tone
      const c2 = CROWN_DRY[2] + (CROWN_GREEN[2] - CROWN_DRY[2]) * tone
      if (R < 1.2) {
        // A crown a px across (the far half of a plane, most of its marks): that px, and its shadow's beside it in a low sun.
        const xx = Math.floor(cx), yy = Math.floor(cy - 0.5)
        if (xx < 1 || xx + 1 >= w || yy < 0 || yy >= h) continue
        darken(body, yy * w + xx, quiet * small * Math.min(1, R * R), c0, c1, c2)
        // Its shadow only where the bush is near a px itself: a smaller one's is inside its own px.
        if (marks.own[k] * s < 0.45) continue
        if (dim > 0.2 && long * Math.abs(fx) > 0.7) shadow(yy * w + xx + (fx > 0 ? 1 : -1), 0.6 * CAST * dim * strength * small)
        if (sunCast > 0.1 && long * fy > 0.5 && yy + 1 < h) shadow((yy + 1) * w + xx, 0.6 * CAST * sunCast * strength * small)
        continue
      }
      const rx = R, ry = 0.82 * R, by = cy - 0.55 * ry
      // Against the light the shadow runs down the screen toward the eye, as long as the sun is low.
      // A streak from its foot along the beam's fall, as long as the crown's height over the sun's: its core under the
      // crown, tapering to a softer tip (the penumbra widens with the run); short and round under a high sun.
      if (sunCast > 0.02) {
        const L = long * R, by = CAST * sunCast * strength * small
        for (const [u, size, part] of SHRUB_CAST) {
          if (u > 0.3 && long < 0.6) break
          if (stamp(cx + fx * L * u, cy + 0.15 * R + fy * L * u, R * 0.85 * size + Math.abs(fx) * L * 0.22, 0.42 * R * size + Math.abs(fy) * L * 0.3, w, h)) {
            shade(cast, w, by * part)
          }
        }
      }
      // A crown of a lobe or two (one where it is a px or two): one body, its sun's side lit and its far side in its own shade.
      // Seen against the light: the side to the eye in its own shade, the crown's upper edge rimmed where the sun comes through.
      const lobes = R < 1.8 ? 1 : 2, by2 = quiet * small, lit = 0.6 * CROWN_LIT * sun * strength * small * (1 - 0.75 * light.ahead), shut = 0.35 * sun * strength * small
      const edge = R < 1.6 ? 0 : CROWN_RIM * light.rim * strength * small * through
      const d0 = by2 * (1 - c0), d1 = by2 * (1 - c1), d2 = by2 * (1 - c2), over = 255 * (1 - 0.5 * d0)
      for (let l = 0; l < lobes; l++) {
        const a = hash(k, l, 5), b = hash(k, l, 9), size = l ? 0.55 + 0.25 * a : 1
        const lx0 = l ? (a - 0.5) * 1.5 * R : 0, ly0 = l ? -(0.15 + 0.45 * b) * ry : 0, rxl = rx * size, ryl = ry * size * (0.8 + 0.3 * b)
        if (!stamp(cx + lx0, by + ly0, rxl, ryl, w, h)) continue
        const { x0, y0, cols, rows, cover, u: us, v: vs } = oval
        for (let j = 0, q = 0; j < rows; j++) for (let i = 0, o = ((y0 + j) * w + x0) * 4; i < cols; i++, q++, o += 4) {
          const c = cover[q]
          // Over a lobe already laid, nothing more: the crown is one body.
          if (c <= 0 || (l && body[o] < over)) continue
          body[o] *= 1 - c * d0; body[o + 1] *= 1 - c * d1; body[o + 2] *= 1 - c * d2
          const facing = ((us[q] * rxl + lx0) * sx + (vs[q] * ryl + ly0) * sy) / rx
          const ring = edge > 0 ? Math.max(0, us[q] * us[q] + vs[q] * vs[q] - 0.62) * Math.max(0, -vs[q] - 0.15) * c : 0
          if (ring > 0) glow(o >> 2, edge * Math.min(1, 3 * ring))
          if (facing > 0) {
            const up = 127.5 * lit * c * facing
            lift[o] += up; lift[o + 1] += up; lift[o + 2] += 0.92 * up
          } else {
            const down = 1 + shut * c * facing
            cast[o] *= down; cast[o + 1] *= down; cast[o + 2] *= down
          }
        }
      }
    } else if (kind === GRAVEL) {
      // A pebble of flint: a dark px (two for the larger), a glint over it in the sun.
      const xx = Math.round(cx), yy = Math.round(cy)
      if (xx < 0 || xx + 1 >= w || yy < 1 || yy >= h) continue
      const by = quiet * small * (0.45 + 0.35 * tone)
      darken(body, yy * w + xx, by, VARNISH[0] * 0.7, VARNISH[1] * 0.7, VARNISH[2] * 0.7)
      if (R > 1 && tone > 0.4) darken(body, yy * w + xx + (tone > 0.7 ? 1 : -1), 0.6 * by, VARNISH[0], VARNISH[1], VARNISH[2])
      if (sun > 0.2 && tone > 0.55) raise((yy - 1) * w + xx, (STONE_TOP_SKY + STONE_TOP * sun) * strength * small * 0.55)
    } else if (kind === STONE && desert && tone >= PALE) {
      rock(k, cx, cy, R, tone, sun, small, dim)
    } else if (kind === STONE) {
      const rx = (1.3 + 0.9 * tone) * R, ry = (0.34 + 0.16 * tone) * R, by = cy - 0.4 * ry
      const top = (STONE_TOP_SKY + STONE_TOP * sun) * strength * small
      if (R < 1.4) {
        // A stone a px or two across: a pale fleck, its dark under it.
        const xx = Math.round(cx), yy = Math.round(by)
        if (xx < 0 || xx + 1 >= w || yy < 0 || yy + 1 >= h) continue
        raise(yy * w + xx, top)
        if (tone > 0.5 && R > 1) raise(yy * w + xx + 1, 0.7 * top)
        darken(body, (yy + 1) * w + xx, quiet * small * CREVICE * 0.6, 0.1, 0.1, 0.12)
        continue
      }
      if (dim > 0.02) cast2(cx, cy + 0.2 * ry, rx, 0.5 * ry, reach(k), 0.8 * CAST * dim * strength * small)
      if (stamp(cx, by, rx, ry, w, h)) {
        const { x0, y0, cols, rows, cover, u: us, v: vs } = oval, face = quiet * small * STONE_FACE
        for (let j = 0, q = 0; j < rows; j++) for (let i = 0, o = ((y0 + j) * w + x0) * 4; i < cols; i++, q++, o += 4) {
          const c = cover[q], v = vs[q], u = us[q]
          // Its top edge broken, as a weathered outcrop's is: a ragged line across it.
          if (c <= 0 || v < -1 + 0.9 * (0.5 + 0.5 * Math.sin(5.3 * u + 9 * tone) * Math.sin(2.1 * u + 17 * tone))) continue
          if (v < 0.1) {
            const up = 127.5 * c * top * (0.55 + 0.45 * Math.max(0, u * sx + v * sy))
            lift[o] += up; lift[o + 1] += up; lift[o + 2] += 0.92 * up
          } else {
            const k = 1 - c * face * (0.5 + 0.5 * v)
            body[o] *= k; body[o + 1] *= k; body[o + 2] *= k
          }
        }
      }
      // The crevice under its lip.
      const yy = Math.round(by + 0.8 * ry), x0 = Math.max(0, Math.round(cx - (0.2 + 0.5 * tone) * rx)), x1 = Math.min(w - 1, Math.round(cx + (0.6 - 0.3 * tone) * rx))
      if (yy >= 0 && yy < h && R > 2) for (let xx = x0; xx <= x1; xx++) darken(body, yy * w + xx, quiet * small * CREVICE, 0.05, 0.05, 0.08)
    } else {
      // A tuft: a few blades a device px wide, a dark foot and a lit tip.
      const tall = Math.max(2, Math.round(2.4 * R)), blades = R > 1.6 ? 3 : R > 1 ? 2 : 1, lean = tone < 0.33 ? -1 : tone > 0.66 ? 1 : 0
      for (let b = 0; b < blades; b++) {
        const bx = Math.round(cx + (b - (blades - 1) / 2) * 1.2), high = tall - (b % 2), base = Math.round(cy)
        for (let q = 0; q < high; q++) {
          const xx = bx + (q > high / 2 ? lean : 0), yy = base - q
          if (xx < 0 || xx >= w || yy < 0 || yy >= h) continue
          const up = q / Math.max(1, high - 1)
          if (up < 0.5) darken(body, yy * w + xx, seen * quiet * TUFT_FOOT * (1 - up), 0.1, 0.1, 0.05)
          else raise(yy * w + xx, seen * strength * TUFT_TIP * (0.25 + 0.75 * sun) * up, 1)
        }
      }
    }
  }
  if (light.rim > 0.02) rimmed(t, w, h, s, dx, dy, light, amount, glow)
  terraces(t, desc, w, h, s, dx, dy, light, strength, quiet, (p, by, c0, c1, c2) => darken(body, p, by, c0, c1, c2), raise)
  fieldRows(t, desc, w, h, s, dx, dy, light, strength, quiet, (p, by, c0, c1, c2) => darken(body, p, by, c0, c1, c2), raise)
}

/** The rim's reach under the crest (device px) and its lift at the crest (an overlay's, a share of the ground's value). */
const RIM_PX = 2, RIM_LIFT = 1

/**
 * Against a low sun the crest's dry grass and stones catch the light through them: a thin bright line along the plane's
 * skyline, a device px or three deep, fading down; less where the haze is.
 */
function rimmed(t: PlaneTexelCtx, w: number, h: number, s: number, dx: number, dy: number, light: MarkLight, amount: number,
  glow: (p: number, by: number) => void) {
  const { bounds, crestY, texel, wPx, hPx } = t
  for (let x = 0; x < w; x++) {
    const cx = (x + 0.5 - dx) / s, gi = (cx - bounds.x) / texel - 0.5, i = Math.min(wPx - 2, Math.max(0, Math.floor(gi))), f = Math.min(1, Math.max(0, gi - i))
    const top = (crestY[i] + (crestY[i + 1] - crestY[i]) * f) * s + dy, j = Math.min(hPx - 1, Math.max(0, Math.floor((crestY[i] + 1 - bounds.y) / texel)))
    const n = j * wPx + i, by = RIM_LIFT * light.rimAt(cx) * amount * light.clear[n] * Math.min(1, light.sun[n] / 0.06)
    if (by <= 0.01) continue
    // Its depth with the pose (a css px), its edge the skyline's own (antialiased by the plane's mask).
    const deep = Math.max(RIM_PX, Math.round(s))
    for (let k = 0; k < deep; k++) {
      const y = Math.floor(top) + k, f = 1 - k / deep
      if (y < 0 || y >= h) continue
      glow(y * w + x, by * f * f)
    }
  }
}

/** A field's rows: one every this many device px across its near side, the fewest and most; their dark and lit sides by its state (growing, ploughed, straw). */
const ROW_PX = 3, ROWS_LEAST = 3, ROWS_MOST = 48
const FIELD_ROWS = [
  { dark: 0.34, tint: [0.55, 0.66, 0.42], lit: 0.16, warm: 0 },
  { dark: 0.42, tint: [0.42, 0.34, 0.28], lit: 0.22, warm: 1 },
  { dark: 0.2, tint: [0.6, 0.52, 0.4], lit: 0.3, warm: 1 },
] as const

/**
 * The model's fields as a photograph of a valley's farmland shows them: rows that run toward the eye and gather toward the
 * field's far side, each a dark furrow (or the shade between two rows of a crop) beside a lit ridge, a device px each.
 */
function fieldRows(t: PlaneTexelCtx, desc: LayerOf<'plane'>, w: number, h: number, s: number, dx: number, dy: number, light: MarkLight,
  strength: number, quiet: number, darken: (p: number, by: number, c0: number, c1: number, c2: number) => void,
  raise: (p: number, by: number, warm?: number) => void) {
  const { fields, fieldMeta } = desc.vegetation, { bounds, texel, wPx, hPx } = t
  for (let o = 0, i = 0; o + 9 <= fields.length; o += 9, i++) {
    if (fields[o + 8] < 0.2) continue
    const X = (k: number) => fields[o + 2 * k] * s + dx, Y = (k: number) => fields[o + 2 * k + 1] * s + dy
    const cx = (fields[o] + fields[o + 2] + fields[o + 4] + fields[o + 6]) / 4, cy = (fields[o + 1] + fields[o + 3] + fields[o + 5] + fields[o + 7]) / 4
    const n = Math.min(hPx - 1, Math.max(0, Math.floor((cy - bounds.y) / texel))) * wPx + Math.min(wPx - 1, Math.max(0, Math.floor((cx - bounds.x) / texel)))
    const seen = light.clear[n] * fields[o + 8], kind = FIELD_ROWS[Math.min(2, fieldMeta[i * 2])]
    const wide = Math.hypot(X(2) - X(3), Y(2) - Y(3)), count = Math.min(ROWS_MOST, Math.max(ROWS_LEAST, Math.round(wide / ROW_PX)))
    const sun = light.share * Math.min(1, light.sun[n]), dark = quiet * seen * kind.dark, lit = strength * seen * kind.lit * (0.35 + 0.65 * sun)
    for (let r = 1; r < count; r++) {
      const f = r / count, ax = X(0) + (X(1) - X(0)) * f, ay = Y(0) + (Y(1) - Y(0)) * f, bx = X(3) + (X(2) - X(3)) * f, by = Y(3) + (Y(2) - Y(3)) * f
      const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)))
      for (let q = 1; q < steps; q++) {
        const u = q / steps, x = Math.round(ax + (bx - ax) * u), y = Math.round(ay + (by - ay) * u)
        if (x < 1 || x + 1 >= w || y < 0 || y >= h) continue
        // Thinner toward the field's far side, where the rows gather: the furrow only, every other one.
        if (u < 0.3 && r % 2) continue
        darken(y * w + x, dark, kind.tint[0], kind.tint[1], kind.tint[2])
        if (u > 0.3) raise(y * w + x + 1, lit, kind.warm)
      }
    }
  }
}

/**
 * The stone terraces: the dark of a riser a device px along the contour, a faint lit lip over it, broken here and there;
 * as strong as its wall is high in the px (a far wall a share of one), under the haze as the ground there is.
 */
function terraces(t: PlaneTexelCtx, desc: LayerOf<'plane'>, w: number, h: number, s: number, dx: number, dy: number, light: MarkLight,
  strength: number, quiet: number, darken: (p: number, by: number, c0: number, c1: number, c2: number) => void, raise: (p: number, by: number) => void) {
  const { bounds, crestY, footY, texel, wPx, hPx } = t, lip = LIP * strength * (0.3 + 0.7 * light.share), seed = desc.grain.seed
  desc.terraces.forEach((run, r) => {
    for (let k = 0; k + 1 < run.length; k++) {
      const [ax, ay] = run[k], [bx, by] = run[k + 1], steps = Math.ceil(Math.hypot(bx - ax, by - ay) * s)
      const mx = (ax + bx) / 2, my = (ay + by) / 2, i = Math.min(wPx - 1, Math.max(0, Math.floor((mx - bounds.x) / texel)))
      const n = Math.min(hPx - 1, Math.max(0, Math.floor((my - bounds.y) / texel))) * wPx + i
      const v = Math.min(1, Math.max(0, (my - crestY[i]) / Math.max(1, footY[i] - crestY[i])))
      const high = Math.min(1, WALL_M * WALL_RELIEF * s / metresAt(desc.metres, bounds, mx, v, FALLBACK_M[desc.plane])) * light.clear[n]
      if (high <= 0.03) continue
      for (let q = 0; q < steps; q++) {
        const f = q / steps, x = Math.round((ax + (bx - ax) * f) * s + dx), y = Math.round((ay + (by - ay) * f) * s + dy)
        if (x < 0 || x >= w || y < 1 || y + 1 >= h) continue
        // A wall's breaks: a slow wave along it.
        if (hash(seed + r, Math.floor((ax * s + q) / 5), k) < 0.18) continue
        raise((y - 1) * w + x, lip * high)
        darken(y * w + x, quiet * RISER * high, 0.08, 0.08, 0.1)
      }
    }
  })
}
