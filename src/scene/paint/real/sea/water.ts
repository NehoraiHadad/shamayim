import type { LayerOf, Pt, RGB } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, outline, type Ctx2D, type PaintEnv } from '../../shared/base/hand'
import { hairOf, layGlints, layRainDimples, layRim, loopAt } from '../../shared/land/water'
import { cutBrows, type BrowHand } from '../../shared/land/waterBrow'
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
  layRainDimples(ctx, field, desc.mirror?.rain ?? 0, t, mix(ruffle.light, [1, 1, 1], 0.2), mix(ruffle.dark, [0, 0, 0], 0.3), hair, 211)
  ctx.restore()
  for (const band of desc.bands) nearShore(ctx, band, hair, day, desc.surf ?? 1)
  // Where land in front hides the water, that land's brow stands over it: its swell, its scrub and stones against the water.
  desc.bands.forEach((band, n) => {
    const lines = cutBrows(ctx, band, BROW, 401 + 37 * n)
    // The water's own dark just behind the brow: the land's crest stands on a thin shadowed line, not on a cut edge.
    if (!lines.length) return
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    ctx.beginPath()
    for (const line of lines) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.strokeStyle = css(mix(deep, [0, 0, 0], 0.45), 0.5)
    ctx.lineWidth = hair * 2.2
    ctx.lineJoin = 'round'
    ctx.stroke()
    ctx.restore()
  })
}

/** The brow of the land in front, as a photograph shows it: a low swell and fine scrub along it (px). */
const BROW: BrowHand = { swell: 1.1, wave: 13, apart: [1.1, 3], high: [0.35, 1.5], round: 1.1 }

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


/** How much of the day's light the far water shows (0 night … 1), by its value: the layer keeps no hour. */
const dayOf = ([r, g, b]: RGB) => Math.min(1, Math.max(0, (0.3 * r + 0.59 * g + 0.11 * b - 0.16) / 0.3))

/** The near shore: the water's near edge where land stands in front (not the picture's own bottom), wet, foamed or salted. */
function nearShore(ctx: Ctx2D, band: LayerOf<'water'>['bands'][number], hair: number, day: number, surf: number): void {
  const near: Pt[] = band.points.slice(band.far.length), salt = band.salt ?? 0
  if (near.length < 2) return
  // Only the water's own shore in sight takes a beach: where land in front hides the water, the edge is that land's.
  const shore = (i: number) => Math.min(band.shore?.[i - 1] ?? 1, band.shore?.[i] ?? 1)
  const edge = band.bottom - 0.4, light = 0.35 + 0.65 * day
  if (salt) return saltFlats(ctx, near, edge, band, hair, day, salt, shore)
  const ink = mix(band.rim.rgb, [1, 1, 1], 0.3 * day)
  // A soft wet band, then the crisp line broken along its length: the foam, only as much as the wind raises.
  for (const [width, alpha, broken] of [[hair * 3, 0.16, 0], [hair * 1.3, 0.55 * surf, 1]] as const) {
    if (alpha < 0.02) continue
    ctx.lineWidth = width
    for (let i = 1; i < near.length; i++) {
      const [ax, ay] = near[i - 1], [bx, by] = near[i]
      if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3 || shore(i) < 0.05) continue
      const k = shore(i) * (broken ? Math.max(0, 0.35 + 0.65 * Math.sin(ax * 0.41 + 2 * Math.sin(ax * 0.13))) : 1)
      if (k < 0.05) continue
      ctx.beginPath()
      ctx.moveTo(ax, ay - width / 3)
      ctx.lineTo(bx, by - width / 3)
      ctx.strokeStyle = css(ink, alpha * light * k)
      ctx.stroke()
    }
  }
}

/** The salt flats' reach down the shore in front (px, at most), the px between their marks, the mud's tone. */
const FLATS = 4, PATCH = 1.6, MUD: RGB = [0.42, 0.38, 0.32]
/** A shore steeper than this on the screen (px down per px across) is a hill's flank, not a beach: no flats on it. */
const STEEP = 1.2

/**
 * A salt lake's shore, as calm brine lies on it (the Dead Sea has no surf): a thin line of salt at the water's edge,
 * broken along it, a band of dark wet mud below it, and pale salt lying in thin level flakes on the flats, wide where the
 * shore is low, gone in places; a faint pale shallow where the brine meets them. Only on gentle stretches of the water's
 * own shore in sight. Seeded.
 */
function saltFlats(ctx: Ctx2D, near: readonly Pt[], edge: number, band: LayerOf<'water'>['bands'][number], hair: number, day: number, salt: number,
  shore: (i: number) => number): void {
  const crust = mix(SALT, band.stops[0][1], 0.2 + 0.6 * (1 - day)), mud = mix(MUD, band.stops[0][1], 0.25 + 0.5 * (1 - day))
  const light = (0.3 + 0.7 * day) * salt, r = rng(173)
  const reach = (x: number) => Math.max(0, 0.5 + 0.5 * Math.sin(x * 0.083 + 1.7 * Math.sin(x * 0.031)) + 0.25 * Math.sin(x * 0.29))
  const flakes: [number, number, number, number][] = [], line: [number, number, number, number, number][] = []
  for (let i = 1; i < near.length; i++) {
    const [ax, ay] = near[i - 1], [bx, by] = near[i]
    if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3 || shore(i) < 0.5) continue
    const gentle = Math.max(0, 1 - Math.abs((by - ay) / (bx - ax)) / STEEP)
    if (gentle < 0.05) continue
    line.push([ax, ay, bx, by, gentle])
    for (let x = Math.min(ax, bx); x < Math.max(ax, bx); x += PATCH * (0.8 + 1.2 * r())) {
      const y = ay + (by - ay) * (x - ax) / (bx - ax), wide = FLATS * reach(x) * gentle
      for (let d = hair * 2.4; d < wide; d += 1.2 + 1.6 * r()) if (r() < 0.55 - 0.4 * d / FLATS) flakes.push([x + (r() - 0.5) * 2, y + d, PATCH * (1.4 + 2.6 * r()), hair * (0.5 + 0.5 * r())])
    }
  }
  const stroke = (rgb: RGB, alpha: number, width: number, dy: number, by: (x: number) => number) => {
    ctx.lineWidth = width
    for (const [ax, ay, bx, by2, gentle] of line) {
      ctx.beginPath()
      ctx.moveTo(ax, ay + dy)
      ctx.lineTo(bx, by2 + dy)
      ctx.strokeStyle = css(rgb, alpha * gentle * by(ax))
      ctx.stroke()
    }
  }
  // The brine's faint pale shallows a hair out on the water, the wet mud below the edge, the salt line on the edge.
  stroke(mix(BRINE, [1, 1, 1], 0.4), 0.22 * light * day, hair * 2, -hair * 1.2, () => 1)
  stroke(mud, 0.4 * (0.4 + 0.6 * day) * salt, hair * 2.6, hair * 1.5, () => 1)
  stroke(crust, 0.6 * light, hair * 0.9, hair * 0.2, (x) => Math.min(1, 0.25 + reach(x)))
  ctx.beginPath()
  for (const [x, y, w, h] of flakes) {
    ctx.moveTo(x - w / 2, y)
    ctx.quadraticCurveTo(x, y - h * 0.6, x + w / 2, y)
    ctx.quadraticCurveTo(x, y + h * 0.6, x - w / 2, y)
  }
  ctx.fillStyle = css(crust, 0.45 * light)
  ctx.fill()
}
