import { spanDeg } from '../../../../domain/camera'
import type { LayerOf } from '../../../model/types'
import type { Ctx2D, PaintEnv } from '../../shared/base/hand'
import { midFormOf, type MidField } from '../../shared/land/midForm'
import { stripBelow } from '../../shared/land/midStrip'
import type { PlaneTexelCtx } from '../../shared/land/planeTexel'
import { COVER, type GroundForm } from './groundForm'
import { castDark, type MarkLight } from './marks'

/*
 * The ground's middle-scale form (`midForm.ts`) as a photograph of a hillside shows it, at the screen's own px: each small
 * fold lit on its sun's side and dark on the other, its crease darker under any sky; rock benches with a pale top, a
 * riser and the dark of its foot; scrub gathered into clumps, each a dark crown lit on the sun's side and casting its
 * shadow. Laid into the marks' images (`marks.ts`), under the marks: the dark of each a multiply, its light an overlay,
 * so it takes the ground's colour and light, and fades under the haze as the ground does.
 *
 * What does not change with the light is built once a pose (`Fixed`): the form's height and slope at each device px, its
 * crowns' and crevices' own dark, its rock's pale. Each paint lays the light over it.
 */

/** The real hand's ground under a css px: its rock, scrub, green, openness and field (`MidSpec.cover`), read from the texels. */
function coverOf(t: PlaneTexelCtx, ground: GroundForm) {
  const { wPx: cols, hPx: rows, bounds, texel } = t, { cover, field } = ground
  return (x: number, y: number, out: Float32Array) => {
    const fi = Math.min(cols - 1.001, Math.max(0, (x - bounds.x) / texel - 0.5)), fj = Math.min(rows - 1.001, Math.max(0, (y - bounds.y) / texel - 0.5))
    const i = Math.floor(fi), j = Math.floor(fj), tx = fi - i, ty = fj - j, n = j * cols + i
    const at = (c: number) => {
      const a = cover[n * COVER + c], b = cover[(n + 1) * COVER + c], d = cover[(n + cols) * COVER + c], e = cover[(n + cols + 1) * COVER + c]
      return (a + (b - a) * tx) * (1 - ty) + (d + (e - d) * tx) * ty
    }
    out[0] = at(1); out[1] = at(0); out[2] = at(3); out[3] = 1 - at(4)
    const k = Math.round(fj) * cols + Math.round(fi)
    out[4] = field[k] ? 1 : 0
  }
}

const fields = new WeakMap<GroundForm, MidField>()

/**
 * The plane's middle-scale form, kept with its ground; the near plane's goes on down its strip, from the strip's own
 * ground (`midStrip.ts`), so the foot's forms carry on under it.
 */
export function midFieldOf(t: PlaneTexelCtx, desc: LayerOf<'plane'>, ground: GroundForm): MidField {
  let held = fields.get(ground)
  if (held) return held
  const plane = coverOf(t, ground), strip = desc.strip
  const under = strip ? stripBelow(strip.near, strip.top, t.bounds.x, t.bounds.w, plane) : { cover: plane }
  held = midFormOf({ plane: desc.plane, bounds: t.bounds, crestY: t.crestY, footY: t.footY, texel: t.texel, metres: desc.metres,
    seed: t.seed ^ 0x5bd1e995, arid: ground.arid, ...under })
  fields.set(ground, held)
  return held
}

/** The form at each device px of a pose, the light's apart. */
interface Fixed {
  key: string
  /** The device px that hold any form (their index), and each one's texel. */
  at: Int32Array; n: Int32Array
  /** The form's slope across and down (css px of height a css px), its height (device px). */
  sx: Float32Array; sy: Float32Array; hgt: Float32Array
  /** Its own dark (a share of the ground's value), how much of a crown covers it and its green, its pale (a lift). */
  dark: Float32Array; crown: Float32Array; green: Float32Array; pale: Float32Array
  count: number
}

const poses = new WeakMap<GroundForm, Map<string, Fixed>>()

/** How dark a crevice under a ledge is, and a crease of a fold under the sky (per css px of its depth); a crown's own dark where green and where dry. */
const CREVICE = 0.1, CREASE = 0.22, CROWN_GREEN = [0.55, 0.62, 0.48] as const, CROWN_DRY = [0.62, 0.6, 0.54] as const
/** A rock bench's pale top (a lift of the ground's value), less in a desert (its rock is varnished dark as its ground). */
const PALE = 0.1, PALE_DESERT = 0.03
/** How hard the beam rakes the form (as the plane's texels: `plane.ts`), how much a lit side lifts and a turned one darkens. */
const RAKE = 1.5, HIGH = 0.35, LIT = 0.38, SHADE = 0.35
/** The cast's taps toward the sun (device px of each step), and how hard its edge is (device px of height). */
const TAPS = [1, 2, 3.5, 5.5, 8] as const, CAST_EDGE = 1.6
/** How tall a ledge's riser shows (of its height); how dark the forms' casts are against a whole one. */
const RISER = 0.8, CAST = 0.55
/** The most a shade side or a cast darkens. */
const DARKEST = 0.4
/** A crown's top, lit by the sky over it (a lift). */
const CROWN_TOP = 0.16
/** A crown's lower half in its own shade, and the ground's dark at its foot. */
const CROWN_UNDER = 0.18, CROWN_SEAT = 0.3

function fixedOf(field: MidField, ground: GroundForm, tag: string, texelAt: (x: number, y: number) => number,
  w: number, h: number, s: number, dx: number, dy: number): Fixed {
  const key = `${w}:${h}:${s}:${dx}:${dy}`
  let byTag = poses.get(ground)
  if (!byTag) poses.set(ground, byTag = new Map())
  const had = byTag.get(tag)
  if (had?.key === key) return had
  const { x0, y0, cols, rows, step, inside, fold, crease, ledge, ledgeH, clump, clumpH, green } = field, N = w * h
  const H = new Float32Array(N), L = new Float32Array(N), C = new Float32Array(N), G = new Float32Array(N), F = new Float32Array(N), D = new Float32Array(N), on = new Uint8Array(N)
  const desert = ground.arid > 0.3
  // Each device column's node and its share (the same down every row).
  const colI = new Int32Array(w), colT = new Float32Array(w)
  for (let xx = 0; xx < w; xx++) {
    const fx = ((xx + 0.5 - dx) / s - x0) / step
    colI[xx] = fx < 0 || fx >= cols - 1 ? -1 : Math.floor(fx); colT[xx] = fx - Math.floor(fx)
  }
  for (let yy = 0; yy < h; yy++) {
    const y = (yy + 0.5 - dy) / s, fy = (y - y0) / step
    if (fy < 0 || fy >= rows - 1) continue
    const j = Math.floor(fy), ty = fy - j
    for (let xx = 0; xx < w; xx++) {
      const i = colI[xx]
      if (i < 0) continue
      const tx = colT[xx], a = j * cols + i, b = a + 1, c = a + cols, d = c + 1
      if (!(inside[a] & inside[b] & inside[c] & inside[d])) continue
      const ua = (1 - tx) * (1 - ty), ub = tx * (1 - ty), uc = (1 - tx) * ty, ud = tx * ty
      const lerp = (f: Float32Array) => f[a] * ua + f[b] * ub + f[c] * uc + f[d] * ud
      const p = yy * w + xx
      on[p] = 1
      // The edges cut at the device px: a ledge's lip crisp, its top running back into the slope (its upper edge soft).
      const sl = lerp(ledge), down = ((ledge[c] + ledge[d]) - (ledge[a] + ledge[b])) / (2 * step)
      // Its lip's riser as tall on the screen as the ledge stands (a device px at the least), so its shade is a band.
      const lh = sl > -4 ? lerp(ledgeH) : 0, lw = down > 0 ? 1 + 5 * Math.min(1, down) : Math.max(1, RISER * lh * s)
      const lm = sl > -4 ? Math.min(1, Math.max(0, 0.5 + sl * s / lw)) : 0
      const sc = lerp(clump), cm = sc > -4 ? Math.min(1, Math.max(0, 0.5 + sc * s)) : 0
      const ch = cm > 0 ? lerp(clumpH) : 0, dome = ch > 0 ? Math.sqrt(Math.min(1, Math.max(0, sc) / Math.max(0.35, ch))) : 0
      const f = lerp(fold)
      L[p] = lm; C[p] = cm; F[p] = lerp(crease); D[p] = cm * dome
      G[p] = cm > 0 ? lerp(green) : 0
      H[p] = (f + lm * lh + cm * ch * (0.35 + 0.65 * dome)) * s
    }
  }
  let count = 0
  for (let p = 0; p < on.length; p++) count += on[p]
  const at = new Int32Array(count), ns = new Int32Array(count), sxs = new Float32Array(count), sys = new Float32Array(count), hs = new Float32Array(count)
  const darks = new Float32Array(count), crowns = new Float32Array(count), greens = new Float32Array(count), pales = new Float32Array(count)
  let q = 0
  for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) {
    const p = yy * w + xx
    if (!on[p]) continue
    const l = on[p - 1] ? p - 1 : p, r = on[p + 1] ? p + 1 : p, u = on[p - w] ? p - w : p, dn = on[p + w] ? p + w : p
    // Slopes in css px of height a css px (the heights are device px over device px).
    const gx = (H[l] - H[r]) / Math.max(1, r - l) / s, gy = (H[dn] - H[u]) / Math.max(1, (dn - u) / w) / s
    // A crevice at a ledge's foot: the ground just under its lip, as deep as the riser stands.
    let crev = 0
    if (L[p] < 0.5) {
      const reach = Math.min(3, Math.max(1, Math.round(0.4 * H[p] / s + s)))
      for (let k = 1; k <= reach && yy - k >= 0; k++) crev = Math.max(crev, L[p - k * w] * (1 - (k - 1) / reach))
      crev *= 1 - L[p]
    }
    // A crown's round: its upper half takes the sky and a high sun, its lower half its own shade, and the ground just
    // under it the dark it stands in.
    let top = 0, under = 0, seat = 0
    if (C[p] > 0) {
      const rise = D[dn] - D[u]
      top = Math.min(1, Math.max(0, 2.5 * rise)); under = Math.min(1, Math.max(0, -2.5 * rise)) * C[p]
    } else if (yy > 1) seat = Math.max(C[p - w], 0.6 * C[p - 2 * w])
    const bed = F[p] * CREASE
    const dark = Math.min(0.6, CREVICE * crev + bed + CROWN_UNDER * under + CROWN_SEAT * seat)
    if (!gx && !gy && !dark && !C[p] && !L[p]) continue
    at[q] = p; ns[q] = texelAt((xx + 0.5 - dx) / s, (yy + 0.5 - dy) / s); sxs[q] = gx; sys[q] = gy; hs[q] = H[p]; darks[q] = dark; crowns[q] = C[p]; greens[q] = G[p]
    pales[q] = L[p] * (desert ? PALE_DESERT : PALE) * (1 - crev) + CROWN_TOP * C[p] * (0.3 * D[p] + top)
    q++
  }
  const fixed: Fixed = { key, at: at.slice(0, q), n: ns.slice(0, q), sx: sxs.slice(0, q), sy: sys.slice(0, q), hgt: hs.slice(0, q), dark: darks.slice(0, q),
    crown: crowns.slice(0, q), green: greens.slice(0, q), pale: pales.slice(0, q), count: q }
  // The heights for the casts, at every px (0 off the form).
  heights.set(fixed, H)
  byTag.set(tag, fixed)
  return fixed
}

const heights = new WeakMap<Fixed, Float32Array>()

/** The texel of the plane's raster a css px lies in. */
function texelOf({ wPx, hPx, bounds, texel }: PlaneTexelCtx) {
  return (x: number, y: number) => Math.min(hPx - 1, Math.max(0, Math.floor((y - bounds.y) / texel))) * wPx
    + Math.min(wPx - 1, Math.max(0, Math.floor((x - bounds.x) / texel)))
}

/**
 * Lays the plane's middle-scale form into the marks' images (`body` multiply, `cast` the sun's multiply, `lift` overlay),
 * for a pose of `s` device px a css px, offset (`dx`, `dy`), under `light`; `strength` the marks' own.
 */
export function layMidForm(images: { body: ImageData; cast: ImageData; lift: ImageData }, t: PlaneTexelCtx, desc: LayerOf<'plane'>,
  ground: GroundForm, light: MarkLight, strength: number, w: number, h: number, s: number, dx: number, dy: number): void {
  if (strength <= 0) return
  const field = midFieldOf(t, desc, ground), fixed = fixedOf(field, ground, 'plane', texelOf(t), w, h, s, dx, dy)
  layFixed(fixed, images, light, light.sun, light.clear, desc, strength, w, s, dx)
}

/** Lays a pose's form under the light: `sun` and `clear` by the texel each px holds (`Fixed.n`). */
function layFixed(fixed: Fixed, images: { body: ImageData; cast: ImageData; lift: ImageData }, light: MarkLight, sunOf: Float32Array,
  clearOf: Float32Array, desc: LayerOf<'plane'>, strength: number, w: number, s: number, dx: number): void {
  const H = heights.get(fixed)!
  const body = images.body.data, cast = images.cast.data, lift = images.lift.data
  const lamp = desc.lamp, beam = light.beam
  // The beam's direction at each device column, across and away from the eye (as `plane.ts` rakes its texels).
  const across = new Float32Array(w), away = new Float32Array(w)
  if (lamp && lamp.altitude > 0 && beam > 0.02) {
    const alt = lamp.altitude * Math.PI / 180, hard = RAKE * Math.cos(alt) / (Math.sin(alt) + HIGH), k = spanDeg() * Math.PI / 180 / desc.bounds.w
    for (let xx = 0; xx < w; xx++) {
      const turned = (lamp.x - (xx + 0.5 - dx) / s) * k
      across[xx] = hard * Math.sin(turned); away[xx] = hard * Math.cos(turned)
    }
  }
  // The casts: toward the sun along the screen (against the shadows' fall), the height the beam drops a device px.
  const [fx, fy] = light.fall, fl = Math.hypot(fx, fy), ux = fl > 1e-4 ? -fx / fl : 0, uy = fl > 1e-4 ? -fy / fl : 0
  const drop = 1 / Math.max(0.15, light.long * fl), casting = beam > 0.02 && fl > 1e-4
  const tapX = TAPS.map((k) => Math.round(k * ux)), taps = TAPS.map((k, m) => Math.round(k * uy) * w + tapX[m]), tapsDrop = TAPS.map((k) => k * drop)
  const quiet = 0.35 + 0.25 * light.day + 0.4 * light.share
  for (let q = 0; q < fixed.count; q++) {
    const n = fixed.n[q], seen = clearOf[n]
    if (seen <= 0.02) continue
    const p = fixed.at[q], o = p * 4, xx = p % w, k = strength * seen
    const dark = fixed.dark[q], crown = fixed.crown[q]
    if (crown > 0) {
      const g = fixed.green[q], by = k * quiet * crown
      body[o] *= 1 - by * (1 - (CROWN_DRY[0] + (CROWN_GREEN[0] - CROWN_DRY[0]) * g))
      body[o + 1] *= 1 - by * (1 - (CROWN_DRY[1] + (CROWN_GREEN[1] - CROWN_DRY[1]) * g))
      body[o + 2] *= 1 - by * (1 - (CROWN_DRY[2] + (CROWN_GREEN[2] - CROWN_DRY[2]) * g))
    }
    if (dark > 0) { const by = 1 - k * quiet * dark; body[o] *= by; body[o + 1] *= by; body[o + 2] *= by }
    const pale = fixed.pale[q]
    if (pale > 0) { const up = 127.5 * k * pale; lift[o] += up; lift[o + 1] += up; lift[o + 2] += 0.92 * up }
    if (!casting) continue
    const sun = Math.min(1, sunOf[n])
    if (sun <= 0.01) continue
    // The beam on this px's small slope: its sun's side lifted, the side turned from it darker (the sun's part only).
    const raked = across[xx] * fixed.sx[q] + away[xx] * fixed.sy[q]
    if (raked > 0) {
      const up = 127.5 * k * beam * sun * Math.min(1, LIT * raked)
      lift[o] += up; lift[o + 1] += up * 0.97; lift[o + 2] += up * 0.86
    } else if (raked < 0) {
      const by = Math.min(DARKEST, k * castDark(beam, sun) * SHADE * -raked)
      cast[o] *= 1 - by; cast[o + 1] *= 1 - by; cast[o + 2] *= 1 - 0.9 * by
    }
    // Its cast: a higher form toward the sun over the beam's line to this px.
    const h0 = fixed.hgt[q]
    let over = 0
    for (let m = 0; m < taps.length; m++) {
      const r = p + taps[m], rx = xx + tapX[m]
      if (r < 0 || r >= H.length || rx < 0 || rx >= w) break
      over = Math.max(over, H[r] - h0 - tapsDrop[m])
    }
    if (over > 0) {
      const by = Math.min(DARKEST, k * CAST * castDark(beam, sun) * Math.min(1, over / CAST_EDGE))
      cast[o] *= 1 - by; cast[o + 1] *= 1 - by; cast[o + 2] *= 1 - 0.9 * by
    }
  }
}

/** The strip's images (kept between paints of a size). */
let stripImages: { w: number; h: number; body: ImageData; cast: ImageData; lift: ImageData } | undefined
const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
const WHITE = 0xffffffff, MID = LITTLE ? 0xff808080 : 0x808080ff
/** How many css px over the strip's top its form blends in (its colour's seam: `STRIP_SEAM`). */
const SEAM = 4

/**
 * The near plane's middle-scale form down its strip (`strip.ts`), on each target (its shade twin takes the bodies only),
 * under the light at the plane's foot in each column: the foot's forms carry on under it, growing toward the eye until
 * the strip's own marks and swells are the larger forms.
 */
export function paintStripMid(targets: readonly (readonly [Ctx2D, boolean])[], t: PlaneTexelCtx, desc: LayerOf<'plane'>, ground: GroundForm,
  light: MarkLight, env: PaintEnv, amount: number): void {
  const strip = desc.strip, first = targets[0]?.[0]
  if (!strip || !first || amount <= 0) return
  const m = first.getTransform()
  if (!m) return
  const top = strip.top - SEAM, bottom = desc.bounds.y + desc.bounds.h, { bounds } = t
  const ox = Math.floor(m.e + bounds.x * m.a), oy = Math.floor(m.f + top * m.d), s = m.a
  const w = Math.ceil(bounds.w * m.a) + 2, h = Math.ceil((bottom - top) * m.d) + 2, dx = m.e - ox, dy = m.f - oy
  if (w <= 0 || h <= 0) return
  const scratch = env.canvas(w, h)
  if (stripImages?.w !== w || stripImages.h !== h) {
    const make = () => scratch.ctx.createImageData(w, h)
    stripImages = { w, h, body: make(), cast: make(), lift: make() }
  }
  const images = stripImages, { body, cast, lift } = images
  new Uint32Array(body.data.buffer, body.data.byteOffset, w * h).fill(WHITE)
  new Uint32Array(cast.data.buffer, cast.data.byteOffset, w * h).fill(WHITE)
  new Uint32Array(lift.data.buffer, lift.data.byteOffset, w * h).fill(MID)
  // The light at the plane's foot, by its texel column.
  const { wPx, hPx, footY, texel } = t, sun = new Float32Array(wPx), clear = new Float32Array(wPx)
  for (let i = 0; i < wPx; i++) {
    const n = Math.min(hPx - 1, Math.max(0, Math.floor((footY[i] - 1 - bounds.y) / texel))) * wPx + i
    sun[i] = light.sun[n]; clear[i] = Math.max(light.clear[n], 0.9)
  }
  const column = (x: number) => Math.min(wPx - 1, Math.max(0, Math.floor((x - bounds.x) / texel)))
  const field = midFieldOf(t, desc, ground), fixed = fixedOf(field, ground, 'strip', column, w, h, s, dx, dy)
  layFixed(fixed, images, light, sun, clear, desc, amount, w, s, dx)
  // The seam: its first rows fading in over the foot, as the strip's colour does.
  for (let yy = 0; yy < h; yy++) {
    const a = Math.round(255 * Math.min(1, Math.max(0, ((yy + 0.5 - dy) / s - top) / SEAM)))
    if (a === 255) continue
    for (const image of [body, cast, lift]) for (let xx = 0, o = yy * w * 4 + 3; xx < w; xx++, o += 4) image.data[o] = a
  }
  for (const [target, shaded] of targets) {
    const put = (image: ImageData, mode: GlobalCompositeOperation) => {
      scratch.ctx.putImageData(image, 0, 0)
      target.save()
      target.setTransform(1, 0, 0, 1, 0, 0)
      target.imageSmoothingEnabled = false
      target.globalCompositeOperation = mode
      target.drawImage(scratch.canvas as CanvasImageSource, ox, oy)
      target.restore()
    }
    put(body, 'multiply')
    if (shaded) continue
    if (light.beam > 0.02) put(cast, 'multiply')
    put(lift, 'overlay')
  }
}
