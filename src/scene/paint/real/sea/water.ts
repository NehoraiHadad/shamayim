import type { LayerOf, Pt, RGB } from '../../../model/types'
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
    fillDown(ctx, { left: Math.min(...xs), right: Math.max(...xs), top: band.top, bottom: band.bottom }, deepened(band.stops, sky, desc.mirror, day))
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
  ctx.restore()
  for (const band of desc.bands) nearShore(ctx, band, hair, day)
}

/** How much of the day's light the far water shows (0 night … 1), by its value: the layer keeps no hour. */
const dayOf = ([r, g, b]: RGB) => Math.min(1, Math.max(0, (0.3 * r + 0.59 * g + 0.11 * b - 0.16) / 0.3))

/** The near shore: the water's near edge where land stands in front (not the picture's own bottom), wet, foamed or salted. */
function nearShore(ctx: Ctx2D, band: LayerOf<'water'>['bands'][number], hair: number, day: number): void {
  const near: Pt[] = band.points.slice(band.far.length), salt = band.salt ?? 0
  if (near.length < 2) return
  const edge = band.bottom - 0.4, light = 0.35 + 0.65 * day
  const ink = salt ? mix(SALT, band.stops[0][1], 0.35 + 0.4 * (1 - day)) : mix(band.rim.rgb, [1, 1, 1], 0.3 * day)
  // A soft wet band, then the crisp line broken along its length (the surf's foam, or the salt's crust in patches).
  for (const [width, alpha, broken] of [[hair * (salt ? 4.5 : 3), salt ? 0.3 : 0.16, 0], [hair * (salt ? 1.8 : 1.3), salt ? 0.9 : 0.55, 1]] as const) {
    ctx.lineWidth = width
    for (let i = 1; i < near.length; i++) {
      const [ax, ay] = near[i - 1], [bx, by] = near[i]
      if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3) continue
      const k = broken ? Math.max(0, 0.35 + 0.65 * Math.sin(ax * 0.41 + 2 * Math.sin(ax * 0.13))) : 1
      if (k < 0.05) continue
      // A salt crust lies up the shore in front, wider where it is whiter; the surf's line on the water's edge.
      const off = salt ? width * (0.2 + 0.6 * k) : -width / 3
      if (salt) ctx.lineWidth = width * (0.6 + 1.2 * k)
      ctx.beginPath()
      ctx.moveTo(ax, ay + off)
      ctx.lineTo(bx, by + off)
      ctx.strokeStyle = css(ink, alpha * light * k)
      ctx.stroke()
    }
  }
}
