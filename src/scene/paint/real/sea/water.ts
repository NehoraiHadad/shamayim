import type { LayerOf, Pt, RGB } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, outline, type Ctx2D, type PaintEnv } from '../../shared/base/hand'
import { hairOf, layGlints, layRim, loopAt } from '../../shared/land/water'
import { deepened, fillDown, layClouds, layHorizon, layPath, layTexture, type Field } from './surface'
import { layWaves, rising, sparkle, type Water } from './waves'

/*
 * A lake or a bay, as a photograph has it: the model's tones pulled apart down each band (far a pale mirror, near deeper
 * and richer), the clouds' undersides lying on it, a fine texture of wavelets closing up toward the far shore, the far
 * shore's light soft on the water and a bright line along it, the wind's waves, the light's path over them, and the near
 * shore's wet edge (a salt lake's white crust).
 */

/** The far rim's strokes: their width (px) and their share of its strength. */
const RIM = [[3.2, 0.3], [1.4, 0.55]] as const
const LONG = [2, 1.5] as const, STRONG = 1.1
/** The wavelets' strength by day and by night; the far line's of the model's rim. */
const TEXTURE = 0.85, TEXTURE_NIGHT = 0.45, FAR_LINE = 2.4
/** The salt crust's tone, before the light of the hour. */
const SALT: RGB = [0.95, 0.94, 0.88]

export function paintRealWater(ctx: Ctx2D, desc: LayerOf<'water'>, env: PaintEnv): void {
  const hair = hairOf(env), t = loopAt(desc, env), { ruffle } = desc
  const sky = desc.bands[0]?.rim.rgb ?? ruffle.light, day = dayOf(desc.bands[0]?.stops[0][1] ?? [0, 0, 0])
  for (const band of desc.bands) {
    const xs = band.points.map(([x]) => x)
    outline(ctx, band.points)
    const tones = deepened(band.stops, sky, desc.mirror, day), field = { left: Math.min(...xs), right: Math.max(...xs), top: band.top, bottom: band.bottom }
    // The milk is the white day's: an afterglow on the brine is the sky's own colour, as on any water.
    const white = band.salt ? band.salt * clear(band.stops[0][1]) : 0
    fillDown(ctx, field, white ? milky(tones, white, day) : tones)
    if (white) sheen(ctx, field, white * day)
  }
  if (!desc.bands.length) return
  const field: Field = { left: Math.min(...desc.bands.flatMap((b) => b.points.map(([x]) => x))), right: Math.max(...desc.bands.flatMap((b) => b.points.map(([x]) => x))),
    top: Math.min(...desc.bands.map((b) => b.top)), bottom: Math.max(...desc.bands.map((b) => b.bottom)) }
  const water: Water = { ...field, clear: desc.clear, long: LONG }
  const deep = desc.bands[0].stops[desc.bands[0].stops.length - 1][1]
  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  ctx.lineJoin = 'round'
  layClouds(ctx, field, desc.mirror, mix(deep, [0, 0, 0], 0.2), 43, day)
  layTexture(ctx, field, mix(ruffle.light, [1, 1, 1], 0.1 * day), mix(ruffle.dark, [0, 0, 0], 0.3), hair, t, 59, TEXTURE_NIGHT + (TEXTURE - TEXTURE_NIGHT) * day)
  for (const [width, share] of RIM) layRim(ctx, desc, hair, width, share)
  for (const band of desc.bands) if (band.far.length > 1) {
    const ys = band.far.map(([, y]) => y), level = Math.max(...ys) - Math.min(...ys) < 1.5
    // A level far edge is the water's own horizon (or a far shore low over it): the bright line where it meets the sky.
    if (level) layHorizon(ctx, Math.min(...ys), band.far[0][0], band.far[band.far.length - 1][0], band.rim.rgb, band.rim.alpha * FAR_LINE, hair)
  }
  layWaves(ctx, water, rising(ruffle.shade, t, ruffle.drift, 0), ruffle.dark, [ruffle.light, 0.3], hair, STRONG)
  layWaves(ctx, water, rising(ruffle.lit, t, ruffle.drift, 0.5), ruffle.light, [ruffle.dark, 0.5], hair, STRONG)
  for (const g of desc.glints) layPath(ctx, g.x, g.top, g.bottom, 0.5 + (g.bottom - g.top) * g.spread * 0.45, mix(g.rgb, [1, 1, 1], 0.3), g.alpha, hair, t, 71)
  layGlints(ctx, desc, t, hair * 1.6, sparkle)
  if (day < 0.3) for (const band of desc.bands) shoreLights(ctx, band, t, 1 - day / 0.3)
  ctx.restore()
  for (const band of desc.bands) nearShore(ctx, band, hair, day)
}

/** The brine by day: a milky pale aquamarine, the light it scatters back, far whiter (the haze over it) than near. */
const BRINE: RGB = [0.58, 0.82, 0.83], BRINE_FAR: RGB = [0.8, 0.89, 0.9], MILK = 0.68

/** How white the day's light on the water is (0 under a warm low sun or an afterglow … 1), by how much bluer than red its far tone is. */
const clear = ([r, , b]: RGB) => Math.min(1, Math.max(0, (b - r) * 12))

/** A salt lake's tones: the day's milk of its brine over the mirrored sky, as much as there is light to scatter. */
function milky(stops: readonly (readonly [number, RGB])[], salt: number, day: number): [number, RGB][] {
  return stops.map(([u, rgb]): [number, RGB] => [u, mix(rgb, mix(BRINE_FAR, BRINE, Math.sqrt(u)), MILK * salt * day * day * (0.75 + 0.25 * u))])
}

/** The brine's whitish sheen: a soft white wash over its far half, as still salt water lies under a hazy desert sky. */
function sheen(ctx: Ctx2D, f: Field, k: number): void {
  if (k < 0.02) return
  const g = ctx.createLinearGradient(0, f.top, 0, f.bottom)
  g.addColorStop(0, css([1, 1, 1], 0.22 * k))
  g.addColorStop(0.45, css([1, 1, 1], 0.08 * k))
  g.addColorStop(1, css([1, 1, 1], 0))
  ctx.fillStyle = g
  ctx.fill()
}

/** The far shore's lamps by night: the px of shore to one, their light, their columns' reach down the water (px, least and more). */
const LAMP_EVERY = 20, LAMP: RGB = [1, 0.76, 0.42], LAMP_REACH = [5, 12] as const

/**
 * The lit far shore of a lake by night (its villages and roads: the layer keeps no town of its own), drawn down the
 * water as a photograph has it: a column of broken level dashes under each lamp, wider toward the eye, swaying and
 * shimmering over the strip's loop. Seeded along the far edge; added light, on the water only (the caller's atop).
 */
function shoreLights(ctx: Ctx2D, band: LayerOf<'water'>['bands'][number], t: number, night: number): void {
  if (band.far.length < 2) return
  const line = [...band.far].sort((a, b) => a[0] - b[0]), x0 = line[0][0], x1 = line[line.length - 1][0], r = rng(311)
  const reachOf = band.bottom - band.top
  ctx.save()
  outline(ctx, band.points)
  ctx.clip()
  ctx.globalCompositeOperation = 'lighter'
  for (let x = x0 + LAMP_EVERY * r(); x < x1; x += LAMP_EVERY * (0.25 + 1.5 * r() ** 2)) {
    if (r() < 0.3) continue
    let i = 1
    while (i < line.length - 1 && line[i][0] < x) i++
    const [ax, ay] = line[i - 1], [bx, by] = line[i], top = ay + (by - ay) * ((x - ax) / Math.max(1e-3, bx - ax)) + 0.4
    const reach = Math.min(reachOf * 0.8, LAMP_REACH[0] + LAMP_REACH[1] * r()), k = night * (0.4 + 0.6 * r()), phase = r() * 7
    for (let y = top; y < top + reach; y += 0.7 + 0.5 * r()) {
      const down = (y - top) / reach, w = 0.6 + 2.2 * down * (0.4 + 0.6 * r()), on = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t + r()))
      ctx.fillStyle = css(LAMP, 0.5 * k * (1 - down) ** 0.8 * (0.35 + 0.65 * on))
      ctx.fillRect(x - w / 2 + 0.8 * down * Math.sin(y * 0.9 + 2 * Math.PI * t + phase), y, w, 0.45 + 0.2 * down)
    }
  }
  ctx.restore()
}

/** How much of the day's light the far water shows (0 night … 1), by its value: the layer keeps no hour. */
const dayOf = ([r, g, b]: RGB) => Math.min(1, Math.max(0, (0.3 * r + 0.59 * g + 0.11 * b - 0.16) / 0.3))

/** The near shore: the water's near edge where land stands in front (not the picture's own bottom), wet, foamed or salted. */
function nearShore(ctx: Ctx2D, band: LayerOf<'water'>['bands'][number], hair: number, day: number): void {
  const near: Pt[] = band.points.slice(band.far.length), salt = band.salt ?? 0
  if (near.length < 2) return
  const edge = band.bottom - 0.4, light = 0.35 + 0.65 * day
  if (salt) return saltFlats(ctx, near, edge, band, hair, day, salt)
  const ink = mix(band.rim.rgb, [1, 1, 1], 0.3 * day)
  // A soft wet band, then the crisp line broken along its length (the surf's foam).
  for (const [width, alpha, broken] of [[hair * 3, 0.16, 0], [hair * 1.3, 0.55, 1]] as const) {
    ctx.lineWidth = width
    for (let i = 1; i < near.length; i++) {
      const [ax, ay] = near[i - 1], [bx, by] = near[i]
      if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3) continue
      const k = broken ? Math.max(0, 0.35 + 0.65 * Math.sin(ax * 0.41 + 2 * Math.sin(ax * 0.13))) : 1
      if (k < 0.05) continue
      ctx.beginPath()
      ctx.moveTo(ax, ay - width / 3)
      ctx.lineTo(bx, by - width / 3)
      ctx.strokeStyle = css(ink, alpha * light * k)
      ctx.stroke()
    }
  }
}

/** The salt flats' reach up the shore in front (px, at most), and the px between their patches' marks. */
const FLATS = 7, PATCH = 1.6

/**
 * A salt lake's shore: a white crust along the water's edge, and beyond it the salt flats in patches up the shore in
 * front, wide where the shore is low, gone in places, thinning out the farther they lie; a pale turquoise shallow where
 * the brine meets them. Seeded by place.
 */
function saltFlats(ctx: Ctx2D, near: readonly Pt[], edge: number, band: LayerOf<'water'>['bands'][number], hair: number, day: number, salt: number): void {
  const crust = mix(SALT, band.stops[0][1], 0.15 + 0.6 * (1 - day)), shade = mix(crust, [0.55, 0.5, 0.42], 0.35)
  const light = (0.3 + 0.7 * day) * salt, r = rng(173)
  const reach = (x: number) => Math.max(0, 0.5 + 0.5 * Math.sin(x * 0.083 + 1.7 * Math.sin(x * 0.031)) + 0.25 * Math.sin(x * 0.29))
  const marks: [number, number, number, number][] = []
  for (let i = 1; i < near.length; i++) {
    const [ax, ay] = near[i - 1], [bx, by] = near[i]
    if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3) continue
    for (let x = Math.min(ax, bx); x < Math.max(ax, bx); x += PATCH * (0.6 + 0.8 * r())) {
      const y = ay + (by - ay) * (x - ax) / (bx - ax), k = reach(x), wide = hair * 1.2 + FLATS * k * (0.6 + 0.4 * r())
      marks.push([x, y + hair * 0.3, PATCH * 1.3, hair * (1.1 + 1.2 * k)])
      for (let d = hair * 2.2; d < wide; d += 1.4 + 2 * r()) if (r() < 0.6 - 0.45 * d / FLATS) marks.push([x + (r() - 0.5) * 2, y + d, PATCH * (1.5 + 3 * r()), 0.6 + 0.8 * r()])
    }
  }
  // The brine's pale turquoise shallows, a hair out on the water.
  ctx.beginPath()
  for (let i = 1; i < near.length; i++) {
    const [ax, ay] = near[i - 1], [bx, by] = near[i]
    if (Math.max(ay, by) >= edge) continue
    ctx.moveTo(ax, ay - hair * 1.2)
    ctx.lineTo(bx, by - hair * 1.2)
  }
  ctx.strokeStyle = css(mix(BRINE, [1, 1, 1], 0.4), 0.35 * light * day)
  ctx.lineWidth = hair * 2
  ctx.stroke()
  for (const [rgb, dy, alpha] of [[shade, 0.35, 0.3], [crust, 0, 0.9]] as const) {
    ctx.beginPath()
    for (const [x, y, w, h] of marks) {
      ctx.moveTo(x - w / 2, y + dy)
      ctx.quadraticCurveTo(x, y + dy - h * 0.7, x + w / 2, y + dy)
      ctx.quadraticCurveTo(x, y + dy + h * 0.7, x - w / 2, y + dy)
    }
    ctx.fillStyle = css(rgb, alpha * light)
    ctx.fill()
  }
}
