import type { LayerOf } from '../../../model/types'
import type { Ctx2D, PaintEnv } from '../../shared/base/hand'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import { COVER, type GroundForm } from './groundForm'

/*
 * The things a photograph of a hillside resolves at the screen's own px, over the ground's texels: scrub clumps (a dark
 * crown lit on the sun's side, its shadow cast on the ground away from it), limestone (a pale lit top over a dark under-edge
 * and its shadow), tufts of dry grass (a dark foot under a lit tip), and the stone terraces' lit lip over the dark of their
 * riser. Each is laid where the ground's own cover says (scrub in the scrub, stone in the rock, tufts in the grass), larger
 * toward the eye (the foreground's stones and bushes several device px across, a device px at the crest), fewer and fainter
 * on the far planes, so the valley's depth reads in their size.
 *
 * They take the ground's colour and light: the dark of each a multiply (a share of the ground's own value, as strong in the
 * evening's dark as at noon), its light an overlay (a lift of its own value); only the sun's part (lit sides, lit tops,
 * cast shadows) follows the sun on each texel. Pure: the marks are a function of the plane's ground form (cached with it),
 * their light of the light given.
 */

/** Device px of the marks' buffer at most (a guard). */
const MOST_PX = 4_000_000
/** The marks' kinds. */
const SHRUB = 0, STONE = 1, TUFT = 2

/** A mark's radius (css px) at the crest and at the foot, by plane; and the foreground's extra at the very foot of the near plane. */
const SIZE: Record<LayerOf<'plane'>['plane'], readonly [number, number]> = { back: [0.28, 0.36], far: [0.32, 0.62], near: [0.42, 2.1] }
const FORE = 1.1, FORE_FROM = 0.78
/** How much of the ground each kind covers where its cover is whole, and where it is not (the scattered ones). */
const SHRUBS = 0.5, SHRUBS_LONE = 0.05, STONES = 0.28, STONES_LONE = 0.012, TUFTS = 0.55
/** The share of each plane's marks (the far planes' fewer under the haze), and their strength. */
const PLANE: Record<LayerOf<'plane'>['plane'], { count: number; strength: number }> = {
  back: { count: 0.45, strength: 0.4 }, far: { count: 0.8, strength: 0.7 }, near: { count: 1, strength: 1 },
}
/** A scrub crown's dark (a share of the ground's value) where green and where dry; how far its lit side comes back. */
const CROWN_GREEN = [0.34, 0.43, 0.27] as const, CROWN_DRY = [0.46, 0.43, 0.38] as const, CROWN_LIT = 0.62
/** A cast shadow's dark under the full sun; how long a shadow is (of the mark's size) at the most. */
const CAST = 0.5, LONGEST = 3.2
/** A stone's lit top (a lift of the ground's value), its shaded face and the dark crevice under it. */
const STONE_TOP = 0.42, STONE_TOP_SKY = 0.12, STONE_FACE = 0.3, CREVICE = 0.45
/** A tuft's dark foot and lit tip. */
const TUFT_FOOT = 0.3, TUFT_TIP = 0.2
/** A terrace's lit lip and the dark of its riser below. */
const LIP = 0.45, RISER = 0.42

export interface MarkLight {
  /** The sun's reach on each texel (its visibility times its rake), 0 where it does not come. */
  sun: Float32Array
  /** How much of each texel the haze leaves to be seen (1 − its share): the marks fade under it as the ground does. */
  clear: Float32Array
  /** The share of the light that is the sun's (0 by night and under overcast). */
  share: number
  /** How bright the hour is (0 by night, 1 by day): the marks' own dark is quieter in the dark. */
  day: number
  /** The direction the sun's shadows fall on the screen (x, y per unit of length), and how long they are. */
  fall: readonly [number, number]; long: number
}

interface Marks { count: number; x: Float32Array; y: Float32Array; r: Float32Array; kind: Uint8Array; tone: Float32Array; n: Uint32Array }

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
  const { wPx: cols, hPx: rows, bounds, crestY, footY, texel, seed } = t, { cover, near } = ground
  const [r0, r1] = SIZE[desc.plane], share = PLANE[desc.plane].count, area = texel * texel
  const x: number[] = [], y: number[] = [], r: number[] = [], kind: number[] = [], tone: number[] = [], at: number[] = []
  for (let j = 0, n = 0; j < rows; j++) for (let i = 0; i < cols; i++, n++) {
    const py = bounds.y + (j + 0.5) * texel
    if (py < crestY[i] + 0.4 || py > footY[i] + texel) continue
    const o = n * COVER, bush = cover[o], stone = cover[o + 1], grass = cover[o + 2], green = cover[o + 3], open = 1 - cover[o + 4]
    if (open <= 0.05) continue
    const v = near[n], fore = desc.plane === 'near' ? FORE * Math.max(0, (v - FORE_FROM) / (1 - FORE_FROM)) : 0
    const size = r0 + (r1 - r0) * Math.pow(v, 1.4) + fore
    const each = (k: number, cover: number, radius: number) => {
      const want = share * open * cover * area / (Math.PI * radius * radius)
      const h = hash(seed + 977 * k, i, j), whole = Math.floor(want), count = whole + (h * 4.7 % 1 < want - whole ? 1 : 0)
      for (let m = 0; m < count; m++) {
        const a = hash(seed + 31 * m + k, i * 3 + 1, j * 5 + 2), b = hash(seed + 53 * m + k, j * 7 + 3, i * 11 + 5)
        x.push(bounds.x + (i + a) * texel); y.push(bounds.y + (j + b) * texel)
        r.push(radius * (0.6 + 0.85 * hash(seed + 7 * m, i + 17 * k, j)))
        kind.push(k); tone.push(k === SHRUB ? green : hash(seed + m, j, i + 3 * k)); at.push(n)
      }
    }
    // Scrub is thin where the land is dry: a desert's few bushes are small and far apart.
    each(SHRUB, (SHRUBS * bush + SHRUBS_LONE * (0.3 + green)) * (0.3 + 0.7 * green), size * (0.7 + 0.3 * green))
    each(STONE, STONES * stone + STONES_LONE * (1 - grass), 0.8 * size)
    // Grass shows as tufts only where they are a device px and more: down the near plane.
    if (desc.plane === 'near' && v > 0.3) each(TUFT, TUFTS * grass * (1 - bush) * (v - 0.3) / 0.7, 0.55 * size)
  }
  const marks: Marks = {
    count: x.length, x: Float32Array.from(x), y: Float32Array.from(y), r: Float32Array.from(r), kind: Uint8Array.from(kind),
    tone: Float32Array.from(tone), n: Uint32Array.from(at),
  }
  held.set(ground, marks)
  return marks
}

/** The images the marks are laid into (kept between paints of a size), and the light and pose they were last laid for. */
let images: { w: number; h: number; body: ImageData; cast: ImageData; lift: ImageData } | undefined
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
    images = { w, h, body: make(), cast: make(), lift: make() }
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
  if (light.share > 0.02) put(images.cast, 'multiply')
  put(images.lift, 'overlay')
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

/** Multiplies the px under the stamped oval by `1 − by·cover` (a cast shadow). */
function shade(into: Uint8ClampedArray, w: number, by: number) {
  const { x0, y0, cols, rows, cover } = oval
  for (let j = 0, q = 0; j < rows; j++) for (let i = 0, o = ((y0 + j) * w + x0) * 4; i < cols; i++, q++, o += 4) {
    const c = cover[q]
    if (c <= 0) continue
    const k = 1 - by * c
    into[o] *= k; into[o + 1] *= k; into[o + 2] *= k
  }
}

/** Lays every mark into the images, for a pose of `s` device px a css px, offset (`dx`, `dy`) device px. */
function lay(images: { body: ImageData; cast: ImageData; lift: ImageData }, t: PlaneTexelCtx, desc: LayerOf<'plane'>, ground: GroundForm,
  light: MarkLight, amount: number, w: number, h: number, s: number, dx: number, dy: number) {
  const body = images.body.data, cast = images.cast.data, lift = images.lift.data
  new Uint32Array(body.buffer, body.byteOffset, w * h).fill(WHITE)
  new Uint32Array(cast.buffer, cast.byteOffset, w * h).fill(WHITE)
  new Uint32Array(lift.buffer, lift.byteOffset, w * h).fill(MID)
  const marks = marksOf(t, desc, ground), strength = amount * PLANE[desc.plane].strength
  // The marks' own dark: a crown is darker than the ground under any light, most under the sun (its own shadow side).
  const quiet = strength * (0.4 + 0.3 * light.day + 0.3 * light.share), [fx, fy] = light.fall
  // Multiplies a px of an image by `1 − by·(1 − c)` per channel; or lifts it by `by` (the overlay's neutral is half: a lift
  // of `by` is `(1 + by) / 2`, on a ground under half its range a scale of 1 + by), warmed toward dry grass by `warm`.
  const darken = (into: Uint8ClampedArray, p: number, by: number, c0: number, c1: number, c2: number) => {
    const o = p * 4
    into[o] *= 1 - by * (1 - c0); into[o + 1] *= 1 - by * (1 - c1); into[o + 2] *= 1 - by * (1 - c2)
  }
  const shadow = (p: number, by: number) => { const o = p * 4, k = 1 - by; cast[o] *= k; cast[o + 1] *= k; cast[o + 2] *= k }
  const raise = (p: number, by: number, warm = 0) => {
    const o = p * 4, k = 127.5 * by
    lift[o] += k; lift[o + 1] += k * (1 - 0.15 * warm); lift[o + 2] += k * (0.92 - 0.5 * warm)
  }
  // The sun's side of a mark on the screen: toward the lamp, and from above.
  const lx = -fx, ly = -0.75, ln = Math.hypot(lx, ly), sx = lx / ln, sy = ly / ln, long = Math.min(LONGEST, light.long)
  for (let k = 0; k < marks.count; k++) {
    const seen = light.clear[marks.n[k]]
    if (seen <= 0.02) continue
    const cx = marks.x[k] * s + dx, cy = marks.y[k] * s + dy
    const R = Math.max(0.55, marks.r[k] * s), small = seen * Math.min(1, marks.r[k] * s / 0.9), tone = marks.tone[k]
    // The sun on this mark: none where the ground is in shade.
    const sun = light.share * Math.min(1, light.sun[marks.n[k]]), kind = marks.kind[k]
    if (kind === SHRUB) {
      const c0 = CROWN_DRY[0] + (CROWN_GREEN[0] - CROWN_DRY[0]) * tone, c1 = CROWN_DRY[1] + (CROWN_GREEN[1] - CROWN_DRY[1]) * tone
      const c2 = CROWN_DRY[2] + (CROWN_GREEN[2] - CROWN_DRY[2]) * tone
      if (R < 1.2) {
        // A crown a px across (the far half of a plane, most of its marks): that px, and its shadow's beside it in a low sun.
        const xx = Math.floor(cx), yy = Math.floor(cy - 0.5)
        if (xx < 1 || xx + 1 >= w || yy < 0 || yy >= h) continue
        darken(body, yy * w + xx, quiet * small * Math.min(1, R * R), c0, c1, c2)
        if (sun > 0.2 && long * Math.abs(fx) > 0.7) shadow(yy * w + xx + (fx > 0 ? 1 : -1), 0.6 * CAST * sun * strength * small)
        continue
      }
      const rx = R, ry = 0.82 * R, by = cy - 0.55 * ry
      if (sun > 0.02 && stamp(cx + fx * long * R * 0.8, cy + 0.15 * R + fy * long * R * 0.5, R * (0.85 + 0.35 * long * Math.abs(fx)), 0.42 * R, w, h)) {
        shade(cast, w, CAST * sun * strength * small)
      }
      // A crown of a lobe or two (one where it is a px or two): one body, its sun's side lit and its far side in its own shade.
      const lobes = R < 1.8 ? 1 : 2, by2 = quiet * small, lit = 0.6 * CROWN_LIT * sun * strength * small, shut = 0.35 * sun * strength * small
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
          if (facing > 0) {
            const up = 127.5 * lit * c * facing
            lift[o] += up; lift[o + 1] += up; lift[o + 2] += 0.92 * up
          } else {
            const down = 1 + shut * c * facing
            cast[o] *= down; cast[o + 1] *= down; cast[o + 2] *= down
          }
        }
      }
    } else if (kind === STONE) {
      const rx = (1.3 + 0.9 * tone) * R, ry = (0.34 + 0.16 * tone) * R, by = cy - 0.4 * ry
      const top = (STONE_TOP_SKY + STONE_TOP * sun) * strength * small
      if (R < 1.4) {
        // A stone a px or two across: a pale fleck, its dark under it.
        const xx = Math.round(cx), yy = Math.round(by)
        if (xx < 0 || xx + 1 >= w || yy < 0 || yy + 1 >= h) continue
        raise(yy * w + xx, top)
        if (tone > 0.5) raise(yy * w + xx + 1, 0.7 * top)
        darken(body, (yy + 1) * w + xx, quiet * small * CREVICE * 0.6, 0.1, 0.1, 0.12)
        continue
      }
      if (sun > 0.02 && stamp(cx + fx * long * rx * 0.55, cy + 0.2 * ry + fy * long * ry, rx * (0.9 + 0.3 * long * Math.abs(fx)), 0.5 * ry, w, h)) {
        shade(cast, w, 0.8 * CAST * sun * strength * small)
      }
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
  terraces(desc, w, h, s, dx, dy, light, strength, quiet, (p, by, c0, c1, c2) => darken(body, p, by, c0, c1, c2), raise)
}

/** The stone terraces: a lit lip a device px over the dark of its riser, broken here and there. */
function terraces(desc: LayerOf<'plane'>, w: number, h: number, s: number, dx: number, dy: number, light: MarkLight,
  strength: number, quiet: number, darken: (p: number, by: number, c0: number, c1: number, c2: number) => void, raise: (p: number, by: number) => void) {
  const lip = LIP * strength * (0.3 + 0.7 * light.share), seed = desc.grain.seed
  desc.terraces.forEach((run, r) => {
    for (let k = 0; k + 1 < run.length; k++) {
      const [ax, ay] = run[k], [bx, by] = run[k + 1], steps = Math.ceil(Math.hypot(bx - ax, by - ay) * s)
      for (let q = 0; q < steps; q++) {
        const f = q / steps, x = Math.round((ax + (bx - ax) * f) * s + dx), y = Math.round((ay + (by - ay) * f) * s + dy)
        if (x < 0 || x >= w || y < 1 || y + 1 >= h) continue
        // A wall's breaks: a slow wave along it.
        if (hash(seed + r, Math.floor((ax * s + q) / 5), k) < 0.18) continue
        raise((y - 1) * w + x, lip)
        darken(y * w + x, quiet * RISER, 0.08, 0.08, 0.1)
        darken((y + 1) * w + x, 0.5 * quiet * RISER, 0.1, 0.1, 0.12)
      }
    }
  })
}
