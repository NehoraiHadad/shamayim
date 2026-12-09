import { shadowBeam } from '../../../model/planeField'
import type { LayerOf, RGB } from '../../../model/types'
import { fractal } from '../../shared/base/core'
import { css, type Ctx2D, type PaintEnv, type Scratch } from '../../shared/base/hand'
import { samplePlaneTexel, shadeTexelSrgb, type OwnGround, type PlaneTexelCtx } from '../../shared/land/planeTexel'
import { COVER, type GroundForm } from './groundForm'
import type { MarkLight } from './marks'

/*
 * The foreground strip under the modelled land (`sceneBox.ts`): the ground at the eye's feet, seen looking down more
 * steeply, so larger than anything on the plane above it. It is the near plane's own ground carried on: its colour and
 * light are the plane's foot's (each column's reflectance, sun, sky and haze as the texels there were lit, under the sun,
 * under the sky alone and in the shade target's beam), its cover the foot's (scrub, stone, grass, a town's cleared ground,
 * a field), and over it the same things the plane's marks are, nearer: soil and grass in patches growing toward the eye,
 * its grit, stones with a lit top and a cast shadow, scrub crowns, tufts of dry grass. Snow lies over it where it lies at
 * the foot; by night it is the foot's dark. Nothing is added that the plane does not hold. Pure: seeded by the plane.
 */

/** How many px of the plane above the strip blends into (the seam), and the foot rows (texels) its colour is read from. */
const SEAM = 4, FOOT_ROWS = 4
/**
 * Across, how far (texel columns) each side the foot's colour and cover are smoothed: a little where the strip meets the
 * foot, so it carries on from it, much lower down, so no column of the foot is drawn down the strip as a streak; and over
 * how much of the strip the one gives way to the other.
 */
const SPREAD = 4, WIDE = 22, WIDENS = 0.35
/** The perspective: how much nearer the strip's bottom is than its top (its marks and patches grow by this toward the eye). */
const NEARER = 2.6
/** The patches' size at the top of the strip (px) across, and how much a slant flattens them there and at the bottom. */
const PATCH = 26, FLAT = [2.4, 1.4] as const
/** The patches' strength (a share of the ground's value), the grit's, and its size (px) at the top. */
const PATCHY = 0.1, GRIT = 0.22, GRIT_PX = 0.85
/** The salt and pepper of the ground at the px (its pale grit and dark crumbs, as the plane's detail lays it): how much of it, how strong. */
const SPECKS = 0.2, SPECKED = 0.3
/** The mottle the plane's foot shows at its px (its soil's clods and the scrub's dark blots), its size (px) and strength. */
const MOTTLE = 4.5, MOTTLED = 0.16, BLOT = 0.3
/** How much nearer the ground's texture is at the strip's bottom (less than its marks: it is seen flattened). */
const TEXTURE_NEARER = 1.8
/** The strip's ground a little darker than the foot's lit texels: the plane's marks and detail darken those as painted. */
const DEEPER = 0.95
/** How hard the sun rakes the strip's small swells, and their size (px at the top). */
const RAKE = 1.0, SWELL = 14
/** The rake's gain on the swells' slope (a slope a px of the height field). */
const SWELL_RAKE = 22
/** The tints (of the ground's own) of soil, dry grass and bare stone, as in the plane's form (`groundForm.ts`). */
const SOIL: RGB = [1.07, 0.97, 0.88], GRASS: RGB = [1.06, 1.07, 0.86], BARE: RGB = [0.94, 0.94, 0.95]
/** Marks per 1000 px² of strip where their cover is whole (stones, scrub, tufts) and where it is not (its gravel is the ground's specks). */
const DENSITY = { stone: 8, scrub: 4.5, tuft: 7 } as const, LONE = { stone: 1, scrub: 0.15, tuft: 0.6 } as const
/** Each kind's radius (css px) at the strip's top; it grows by `NEARER` to its bottom. */
const RADIUS = { stone: 1.2, scrub: 2.3, tuft: 1.9 } as const
/** A stone's lit top (a lift of the ground), its side in the sky's light, the crevice under it; a scrub crown's tints. */
const STONE_TOP = 1.28, STONE_SIDE = 0.86, CREVICE = 0.5
const CROWN: RGB = [0.42, 0.52, 0.36], CROWN_DRY: RGB = [0.55, 0.53, 0.45], CROWN_LIT = 0.55
/** A cast shadow's length (of a mark's radius) for the sun's own `long`, and how much of the sun it takes. */
const CAST_LONG = 1.6, CAST = 0.8
/** How much of the marks snow buries (their share kept under whole snow). */
const BURIED = 0.3
const SEED = 4421

interface Foot { lit: Float32Array; dark: Float32Array; shade: Float32Array; cover: Float32Array; snow: Float32Array; field: Uint8Array
  /** The colours where the strip meets the foot (less smoothed). */
  seam: { lit: Float32Array; dark: Float32Array; shade: Float32Array } }
type Kind = 'stone' | 'scrub' | 'tuft'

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
  const foot = footOf(t, own, ground)
  for (const [target, shaded] of env.shade ? [[ctx, false], [env.shade, true]] as const : [[ctx, false]] as const) {
    paintGround(target, env, t, ground, foot, top, bottom, shaded, light)
    paintMarks(target, t, ground, foot, top, bottom, shaded, light, desc.grain.seed)
  }
}

/** Each texel column's ground at the plane's foot: its colour lit, under the sky alone and in the shade's beam; its cover and snow. */
function footOf(t: PlaneTexelCtx, own: OwnGround, ground: GroundForm): Foot {
  const { wPx: cols, hPx: rows, bounds, texel, footY } = t, diffuse = shadowBeam(t.litField)
  const raw = { lit: new Float32Array(cols * 3), dark: new Float32Array(cols * 3), shade: new Float32Array(cols * 3), cover: new Float32Array(cols * COVER) }
  const snow = new Float32Array(cols), field = new Uint8Array(cols), rho: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < cols; i++) {
    const x = bounds.x + (i + 0.5) * texel
    let seen = 0
    for (let k = 0; k < FOOT_ROWS; k++) {
      const y = footY[i] - (k + 0.5) * texel, j = Math.max(0, Math.min(rows - 1, Math.floor((y - bounds.y) / texel))), n = j * cols + i
      own.rho(n, rho)
      const s = samplePlaneTexel(t, i, x, y, rho)
      const turned = own.turn(n, i, s)
      add(raw.lit, i, shadeTexelSrgb(t, s, turned))
      add(raw.dark, i, shadeTexelSrgb(t, s, 0))
      add(raw.shade, i, shadeTexelSrgb(t, s, Math.min(1, turned), diffuse))
      for (let c = 0; c < COVER; c++) raw.cover[i * COVER + c] += ground.cover[n * COVER + c]
      if (ground.field[n]) field[i] = 1
      seen++
    }
    for (const a of [raw.lit, raw.dark, raw.shade]) for (let c = 0; c < 3; c++) a[i * 3 + c] /= seen
    for (let c = 0; c < COVER; c++) raw.cover[i * COVER + c] /= seen
    if (t.snowY && footY[i] <= t.snowY[i] + 3) snow[i] = t.snowCover
  }
  return { lit: smoothed(raw.lit, cols, 3, WIDE), dark: smoothed(raw.dark, cols, 3, WIDE), shade: smoothed(raw.shade, cols, 3, WIDE),
    cover: smoothed(raw.cover, cols, COVER, SPREAD), snow: smoothed(snow, cols, 1, SPREAD), field,
    seam: { lit: smoothed(raw.lit, cols, 3, SPREAD), dark: smoothed(raw.dark, cols, 3, SPREAD), shade: smoothed(raw.shade, cols, 3, SPREAD) } }
}

function add(into: Float32Array, i: number, rgb: readonly number[]) {
  into[i * 3] += rgb[0]; into[i * 3 + 1] += rgb[1]; into[i * 3 + 2] += rgb[2]
}

/** A running mean across the columns (`spread` each side), per channel. */
function smoothed(a: Float32Array, cols: number, ch: number, spread: number): Float32Array {
  const out = new Float32Array(a.length)
  for (let i = 0; i < cols; i++) {
    const lo = Math.max(0, i - spread), hi = Math.min(cols - 1, i + spread)
    for (let c = 0; c < ch; c++) {
      let sum = 0
      for (let k = lo; k <= hi; k++) sum += a[k * ch + c]
      out[i * ch + c] = sum / (hi - lo + 1)
    }
  }
  return out
}

/** How near the eye a row of the strip is: 1 at its top, `NEARER` at its bottom (the scale its marks are seen at). */
const scaleAt = (z: number) => 1 + (NEARER - 1) * z

/**
 * The strip's ground texture, the land's and not the hour's (kept with the plane's ground form): at each device px its
 * factor on the ground's colour (its patches, grit and specks, its tints) as an overlay about the neutral grey, its alpha
 * the seam's; and at each css px the slope of its swells (across and along), for the sun to rake.
 */
interface Texture { w: number; h: number; y0: number; detail: Scratch; slope: Float32Array }

const textures = new WeakMap<GroundForm, Map<string, Texture>>()

function textureOf(env: PaintEnv, ground: GroundForm, t: PlaneTexelCtx, foot: Foot, top: number, bottom: number, d: number): Texture {
  const { bounds, texel, wPx: cols } = t
  let held = textures.get(ground)
  if (!held) textures.set(ground, held = new Map())
  let snowSum = 0
  for (const s of foot.snow) snowSum += s
  const key = `${top}:${bottom}:${d}:${bounds.x}:${bounds.w}:${Math.round(snowSum * 100)}`
  const had = held.get(key)
  if (had) return had
  const seed = t.seed + SEED, { cover, snow } = foot
  const w = Math.max(1, Math.ceil(bounds.w)), y0 = Math.floor(top) - SEAM, h = Math.max(1, Math.ceil(bottom) - y0)
  // Ground coordinates (px of ground at the strip's top): across as on the screen; along, the rows summed, each nearer and
  // so less ground a px, a slant flattening them less as the eye looks down more steeply. Nearer, the same ground's
  // features are larger: each field is read at its size and at its size nearer, crossed over down the strip (so they grow
  // without being drawn out into rays toward a vanishing point).
  const along = new Float32Array(h + 1), zs = new Float32Array(h)
  for (let j = 0, sum = 0; j < h; j++) {
    const y = y0 + j + 0.5, z = clamp01((y - top) / Math.max(1, bottom - top))
    along[j] = sum; zs[j] = z
    sum += (FLAT[0] + (FLAT[1] - FLAT[0]) * z) / (1 + (TEXTURE_NEARER - 1) * z)
    along[j + 1] = sum
  }
  const grown = (k: number, x: number, y: number, size: number, oct: number, z: number) =>
    fractal(seed + k, x, y, 1 / size, 1 / size, oct) * (1 - z) + fractal(seed + k + 1, x, y, 1 / (size * TEXTURE_NEARER), 1 / (size * TEXTURE_NEARER), oct) * z
  // The broad fields at the css px: the patches and the swells' height, then the swells' slope.
  const patch = new Float32Array(w * h), height = new Float32Array(w * h), slope = new Float32Array(w * h * 2)
  for (let j = 0; j < h; j++) for (let x = 0; x < w; x++) {
    const gx = bounds.x + x + 0.5, gy = along[j], z = zs[j], n = j * w + x
    patch[n] = grown(0, gx, gy, PATCH, 3, z) - 0.5
    height[n] = grown(11, gx, gy, SWELL, 2, z)
  }
  for (let j = 0; j < h; j++) for (let x = 0; x < w; x++) {
    const n = j * w + x, l = j * w + Math.max(0, x - 1), r = j * w + Math.min(w - 1, x + 1)
    const u = Math.max(0, j - 1) * w + x, b = Math.min(h - 1, j + 1) * w + x
    slope[n * 2] = (height[r] - height[l]) / 2
    slope[n * 2 + 1] = (height[b] - height[u]) / 2
  }
  const W = w * d, Hd = h * d, column = new Int16Array(W)
  const detail = env.canvas(W, Hd), image = detail.ctx.createImageData(W, Hd), data = image.data
  for (let xx = 0; xx < W; xx++) column[xx] = Math.max(0, Math.min(cols - 1, Math.floor((xx + 0.5) / d / texel)))
  for (let jj = 0; jj < Hd; jj++) {
    const j = Math.floor(jj / d), z = zs[j], gy = along[j] + ((jj % d) + 0.5) / d * (along[j + 1] - along[j])
    const y = y0 + (jj + 0.5) / d, seam = y < top ? clamp01((y - (top - SEAM)) / SEAM) : 1
    for (let xx = 0; xx < W; xx++) {
      const x = Math.floor(xx / d), px = bounds.x + (xx + 0.5) / d, i = column[xx]
      const o = i * COVER, bush = cover[o], stone = cover[o + 1], grass = cover[o + 2], open = 1 - cover[o + 4], bare = 1 - 0.7 * snow[i]
      const p = patch[j * w + x]
      // Patches of soil, grass and bare stone, as the foot's cover shares them (each about the ground's own mean).
      const soil = Math.max(-1, Math.min(1, 4 * p)), q = grown(3, px, gy, PATCH * 0.45, 1, z) - 0.5
      const grassy = Math.max(0, Math.min(1, 4 * q)) * grass * open, rocky = Math.max(0, Math.min(1, -4 * q)) * stone
      const g = grown(7, px, gy, GRIT_PX, 2, z) - 0.5, grit = g * 2 * GRIT
      const speck = (g > SPECKS ? SPECKED : g < -SPECKS ? -SPECKED : 0) * (0.6 + 0.4 * (stone + (1 - open)))
      const mottle = grown(9, px, gy, MOTTLE, 1, z) - 0.5
      // The scrub's and the clods' dark blots, where the mottle runs deep, as many as the foot holds scrub.
      const blot = BLOT * clamp01((-mottle - 0.22 + 0.25 * bush) * 8) * (0.3 + 0.7 * bush) * open
      // Snow lies over the soil's own grit but keeps the ground's swells and hollows (its mottle, softer).
      const drift = 1 - 0.35 * snow[i]
      const value = DEEPER * (1 + (PATCHY * soil * (0.5 + 0.5 * open) + grit + speck) * bare + MOTTLED * 2 * mottle * drift - blot * bare)
      const n = (jj * W + xx) * 4
      for (let c = 0; c < 3; c++) {
        const f = value * (1 + (Math.max(0, soil) * 0.5 * (SOIL[c] - 1) + grassy * (GRASS[c] - 1) + rocky * (BARE[c] - 1)) * bare)
        // An overlay of grey 0.5 + δ scales a dark ground by 1 + 2δ.
        data[n + c] = Math.round(255 * clamp01(0.5 + (f - 1) / 2))
      }
      data[n + 3] = Math.round(255 * seam)
    }
  }
  detail.ctx.putImageData(image, 0, 0)
  const made: Texture = { w, h, y0, detail, slope }
  if (held.size > 4) held.clear()
  held.set(key, made)
  return made
}

/** The ground's own surface in the strip: the foot's colour, its patches and grit growing toward the eye, its swells raked by the sun. */
function paintGround(target: Ctx2D, env: PaintEnv, t: PlaneTexelCtx, ground: GroundForm, foot: Foot, top: number, bottom: number, shaded: boolean, light: MarkLight) {
  const { bounds, texel, wPx: cols } = t
  const d = Math.max(1, Math.min(2, Math.round(env.scale)))
  const { w, h, y0, detail, slope } = textureOf(env, ground, t, foot, top, bottom, d)
  const lit = shaded ? foot.shade : foot.lit, { dark, snow } = foot, near = shaded ? foot.seam.shade : foot.seam.lit, nearDark = foot.seam.dark
  // The ground's colour at the css px: the foot's, lit as its swells meet the sun (their slope along its fall).
  const [fx, fy] = light.fall, sun = light.share * RAKE * SWELL_RAKE
  const scratch = env.canvas(w, h), image = scratch.ctx.createImageData(w, h), data = image.data
  for (let j = 0; j < h; j++) {
    const y = y0 + j + 0.5, z = clamp01((y - top) / Math.max(1, bottom - top))
    const seam = y < top ? clamp01((y - (top - SEAM)) / SEAM) : 1, wide = clamp01(z / WIDENS), keep = 1 - wide * wide * (3 - 2 * wide)
    for (let x = 0; x < w; x++) {
      const i = Math.max(0, Math.min(cols - 1, Math.floor((x + 0.5) / texel))), m = (j * w + x) * 2
      const rake = Math.max(0.3, Math.min(1.7, 1 - sun * (fx * slope[m] + fy * slope[m + 1]) * (1 - 0.7 * snow[i])))
      const n = (j * w + x) * 4
      for (let c = 0; c < 3; c++) {
        const k = i * 3 + c, a = dark[k] + (nearDark[k] - dark[k]) * keep, b = lit[k] + (near[k] - lit[k]) * keep
        data[n + c] = Math.round(255 * clamp01(a + (b - a) * rake))
      }
      data[n + 3] = Math.round(255 * seam)
    }
  }
  scratch.ctx.putImageData(image, 0, 0)
  target.save()
  target.imageSmoothingEnabled = true
  target.drawImage(scratch.canvas as CanvasImageSource, bounds.x, y0, w, h)
  // Its patches, grit and specks over it, at the device px.
  target.globalCompositeOperation = 'overlay'
  target.drawImage(detail.canvas as CanvasImageSource, bounds.x, y0, w, h)
  target.restore()
}

interface Body { x: number; y: number; r: number; i: number; s: number }

/** The ground's things at the eye's feet: stones, tufts and scrub, larger toward the bottom, each by the foot's cover. */
function paintMarks(target: Ctx2D, t: PlaneTexelCtx, ground: GroundForm, foot: Foot, top: number, bottom: number, shaded: boolean, light: MarkLight, seed: number) {
  const { bounds } = t, H = bottom - top, area = bounds.w * H / 1000
  const lit = shaded ? foot.shade : foot.lit, { dark, cover, snow } = foot
  const at = (from: Float32Array, i: number, by: readonly number[] | number): RGB =>
    [0, 1, 2].map((c) => clamp01(from[i * 3 + c] * (typeof by === 'number' ? by : by[c]))) as unknown as RGB
  const mixed = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
  // The sun on the marks: none in the shade target, little under an even sky.
  const sunny = shaded ? 0 : light.share
  const [fx, fy] = light.fall, long = Math.min(3, light.long)
  const placed = placedOf(ground, `${top}:${bottom}:${bounds.x}:${bounds.w}:${seed}`, () => placeMarks(t, foot, top, H, area, ground.arid, seed))
  // The casts of the stones and the scrub first, under everything (the sun's part: the ground under them as if under no sun).
  if (sunny > 0.02 && long > 0.05) for (const kind of ['stone', 'scrub'] as const) for (const { x, y, r, i } of placed.get(kind)!) {
    if (r < 0.9) continue
    const len = long * CAST_LONG * r * (kind === 'scrub' ? 1.3 : 1)
    target.fillStyle = css(mixed(at(lit, i, 1), at(dark, i, 1), CAST * sunny), 0.9)
    target.beginPath()
    target.ellipse(x + fx * len * 0.5, y + 0.15 * r + Math.abs(fy) * len * 0.12, r * 0.9 + Math.abs(fx) * len * 0.5, r * 0.3, 0, 0, Math.PI * 2)
    target.fill()
  }
  for (const b of placed.get('tuft')!) tuft(target, b, at(dark, b.i, 0.6), at(lit, b.i, [1.16, 1.12, 0.86]), light.day)
  for (const b of placed.get('stone')!) stone(target, b, fx, sunny, snow[b.i], {
    crevice: at(dark, b.i, CREVICE), side: mixed(at(dark, b.i, STONE_SIDE), at(lit, b.i, 1), 0.25),
    top: mixed(at(dark, b.i, STONE_TOP), at(lit, b.i, STONE_TOP), 0.25 + 0.75 * sunny), snow: at(lit, b.i, 1),
  })
  for (const b of placed.get('scrub')!) {
    const tint = mixed(CROWN_DRY, CROWN, clamp01(cover[b.i * COVER + 3]))
    scrub(target, b, fx, light.day, snow[b.i], at(dark, b.i, tint.map((c) => c * 0.8) as unknown as RGB), mixed(at(dark, b.i, tint), at(lit, b.i, tint.map((c) => c * (1 + CROWN_LIT)) as unknown as RGB), 0.3 + 0.7 * sunny), at(lit, b.i, 1))
  }
}

const placements = new WeakMap<GroundForm, Map<string, Map<Kind, Body[]>>>()

/** The strip's marks as placed for a plane's ground (the land's, not the hour's: kept with it). */
function placedOf(ground: GroundForm, key: string, make: () => Map<Kind, Body[]>): Map<Kind, Body[]> {
  let held = placements.get(ground)
  if (!held) placements.set(ground, held = new Map())
  let had = held.get(key)
  if (!had) { if (held.size > 4) held.clear(); held.set(key, had = make()) }
  return had
}

/** Where the strip's marks stand and how large, each kind by the foot's cover under it (fewer under snow, none in a field). */
function placeMarks(t: PlaneTexelCtx, foot: Foot, top: number, H: number, area: number, arid: number, seed: number): Map<Kind, Body[]> {
  const { bounds, texel, wPx: cols } = t, { cover, snow, field } = foot
  const kinds: Kind[] = ['tuft', 'stone', 'scrub']
  const placed = new Map<Kind, Body[]>()
  kinds.forEach((kind, kk) => {
    const out: Body[] = []
    const most = Math.round(area * DENSITY[kind] * (kind === 'stone' ? 1 + arid : 1))
    for (let m = 0; m < most; m++) {
      const a = hash(seed + 131 * kk, m * 2), b = hash(seed + 977 * kk, m * 2 + 1), keep = hash(seed + 7 + kk, m * 3)
      // More of them toward the top, where more ground lies in a px; each larger toward the eye.
      const x = bounds.x + a * bounds.w, z = Math.pow(b, 1.3), y = top + 1 + z * (H - 1), k = scaleAt(z)
      const i = Math.max(0, Math.min(cols - 1, Math.floor((x - bounds.x) / texel))), o = i * COVER
      const open = 1 - cover[o + 4], white = snow[i]
      const share = kind === 'stone' ? Math.max(cover[o + 1], 0.5 * arid) : kind === 'scrub' ? cover[o] : cover[o + 2] * (1 - arid)
      const want = (LONE[kind] + (DENSITY[kind] - LONE[kind]) * share) / DENSITY[kind] * open * (1 - (1 - BURIED) * white)
      // A field's ground is its rows': no scrub nor stones in it.
      if (keep > want || field[i]) continue
      out.push({ x, y, r: RADIUS[kind] * k * (0.55 + 0.9 * hash(seed + 5 + kk, m) ** 2), i, s: seed + kk * 7919 + m })
    }
    // The farther first, so the nearer stand over them.
    placed.set(kind, out.sort((p, q) => p.y - q.y))
  })
  return placed
}

/** A stone: an irregular low polygon, its crevice under it, its side in the sky's light, its top facet toward the light. */
function stone(target: Ctx2D, { x, y, r, s }: Body, fx: number, sunny: number, white: number, ink: { crevice: RGB; side: RGB; top: RGB; snow: RGB }) {
  const corners = 5 + Math.floor(hash(s, 1) * 3), flat = 0.42 + 0.2 * hash(s, 2), turn = hash(s, 4) * Math.PI
  const pts: [number, number][] = []
  for (let c = 0; c < corners; c++) {
    const a = turn + (c / corners) * Math.PI * 2, rr = r * (0.7 + 0.5 * hash(s, 10 + c))
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * flat])
  }
  const poly = (k: number, dx: number, dy: number) => {
    target.beginPath()
    pts.forEach(([px, py], c) => {
      const qx = x + (px - x) * k + dx, qy = y + (py - y) * k + dy
      if (c) target.lineTo(qx, qy); else target.moveTo(qx, qy)
    })
    target.closePath(); target.fill()
  }
  target.fillStyle = css(ink.crevice); poly(1.06, 0, r * flat * 0.25)
  target.fillStyle = css(ink.side); poly(1, 0, 0)
  // The top: the upper part, toward the light (the sun's side when it shines).
  target.fillStyle = css(white > 0.3 ? ink.snow : ink.top)
  poly(0.68, -fx * r * 0.12 * sunny, -r * flat * 0.32)
}

/** A scrub bush: a dome of leafy masses, dark at its foot, lit on the sun's side; snow lies on its top. */
function scrub(target: Ctx2D, { x, y, r, s }: Body, fx: number, day: number, white: number, body: RGB, litInk: RGB, snowInk: RGB) {
  const masses = 5 + Math.floor(hash(s, 1) * 5), h = r * (0.7 + 0.25 * hash(s, 2))
  const blobs: [number, number, number][] = []
  for (let m = 0; m < masses; m++) {
    const u = hash(s, 10 + m) * 2 - 1, up = Math.sqrt(1 - u * u) * (0.35 + 0.65 * hash(s, 30 + m))
    blobs.push([x + u * r * 0.8, y - up * h * 0.85 - r * 0.15, r * (0.32 + 0.22 * hash(s, 50 + m))])
  }
  target.fillStyle = css(body)
  target.beginPath()
  for (const [bx, by, br] of blobs) { target.moveTo(bx + br, by); target.arc(bx, by, br, 0, Math.PI * 2) }
  target.ellipse(x, y - r * 0.12, r * 0.85, r * 0.22, 0, 0, Math.PI * 2)
  target.fill()
  if (day > 0.15) {
    target.fillStyle = css(litInk, 0.85)
    target.beginPath()
    for (const [bx, by, br] of blobs) {
      const lx = bx - fx * br * 0.3 - br * 0.12, ly = by - br * 0.3
      target.moveTo(lx + br * 0.55, ly); target.arc(lx, ly, br * 0.55, 0, Math.PI * 2)
    }
    target.fill()
  }
  if (white > 0.3) {
    target.fillStyle = css(snowInk, 0.9)
    target.beginPath()
    for (const [bx, by, br] of blobs) { target.moveTo(bx + br * 0.7, by - br * 0.4); target.ellipse(bx, by - br * 0.45, br * 0.7, br * 0.4, 0, 0, Math.PI * 2) }
    target.fill()
  }
}

/** A tuft of grass: thin blades fanned from one foot, dark at the foot, the lit tips dry. */
function tuft(target: Ctx2D, { x, y, r, s }: Body, footInk: RGB, tipInk: RGB, day: number) {
  const blades = 5 + Math.floor(hash(s, 19) * 6), lean = (hash(s, 23) - 0.5) * 0.9
  // Its dark foot, where the blades crowd and shade each other.
  target.fillStyle = css(footInk, 0.6)
  target.beginPath(); target.ellipse(x, y - r * 0.1, r * 0.6, r * 0.22, 0, 0, Math.PI * 2); target.fill()
  target.lineCap = 'round'
  // The blades in two sets: those in their own shade, those that take the light (dry grass, pale).
  for (const lit of [false, true]) {
    if (lit && day < 0.15) continue
    target.beginPath()
    for (let b = lit ? 1 : 0; b < blades; b += 2) {
      const fan = b / (blades - 1) - 0.5, tall = r * 1.9 * (1 - 0.5 * Math.abs(fan)) * (0.75 + 0.5 * hash(s, 29 + b))
      target.moveTo(x + fan * r * 0.4, y)
      target.quadraticCurveTo(x + fan * r * 0.8 + lean * r * 0.3, y - tall * 0.6, x + fan * r * 1.5 + lean * r, y - tall)
    }
    target.lineWidth = Math.max(0.45, r * 0.12)
    target.strokeStyle = css(lit ? tipInk : footInk, lit ? 0.8 : 0.65)
    target.stroke()
  }
}
