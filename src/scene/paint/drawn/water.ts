import { smoothstep } from '../../../domain/smoothstep'
import type { LayerOf, RGB, Streak } from '../../model/types'
import { css, mix, type Ctx2D, type PaintEnv } from '../shared/base/hand'
import { layRainDimples, loopAt, running, twinkling } from '../shared/land/water'
import { carve, type P } from './kit/carve'
import { pigment, skied, valued } from './kit/palette'
import { layWater } from './waterInk'
import { cutBrows, type BrowHand } from '../shared/land/waterBrow'

/*
 * Water as a wipe of ink that deepens to the near, with level wave cuts; the wind as carved dashes, the light's path as
 * stacked lozenges and its sparks. Places, colours, strengths and motion are the model's.
 */

/** The share of the wind's strokes that are cut, each cut whole and longer; the strength of a dash by the strongest of its kind. */
const KEEP = 0.55, LONGER = 1.6, FAINT = 0.22, BY_PEAK = 1.1, NONE = 0.005
/** The light's path: the px between its lozenges, how far its width breathes over the loop, its strength. */
const APART = 2.6, BREATHE = 0.07, GLINT = 0.55, GLINT_MOST = 0.8
/** The clouds' tint in the bokashi at the far edge: a share of their cover. */
const CLOUDS = 0.4
/** How far a whole deck's grey takes the water (of the cover, cubed: scattered cloud barely). */
const OVERCAST = 0.8
/** How much darker (Oklab value) the far edge's key-line is cut than the water under it. */
const KEY = 0.13
/** A deck's grey as the water mirrors it: silver, most of its colour gone. */
const silver = (rgb: RGB): RGB => { const l = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]; return mix(rgb, [l, l, l], 0.7).map((v) => Math.min(1, v * 1.05)) as unknown as RGB }

type Glint = LayerOf<'water'>['glints'][number]

export function paintDrawnWater(ctx: Ctx2D, desc: LayerOf<'water'>, env: PaintEnv): void {
  const t = loopAt(desc, env), hair = Math.max(0.55, 1 / env.scale), { ruffle } = desc
  ctx.save()
  const cloud = desc.mirror
  // Under a deck the water is printed in its silver grey, a shade deeper near; under scattered cloud, barely.
  const deck = cloud ? OVERCAST * cloud.cover ** 3 : 0, grey = cloud ? silver(cloud.rgb) : [0, 0, 0] as RGB
  const greyed = deck > 0.01 ? desc.bands.map((b) => ({ ...b, stops: b.stops.map(([u, rgb]): [number, RGB] => [u, mix(rgb, mix(grey, [0, 0, 0], 0.1 * u), deck)]) })) : desc.bands
  const bands = greyed.map((b) => (b.salt ? { ...b, stops: brined(b.stops, b.salt * clear(b.stops[0][1]), dayOf(b.stops[0][1])) } : b))
  bands.forEach((band, n) => layWater(ctx, band, 71 + n,
    skied(mix(mix(band.stops[0][1], band.rim.rgb, 0.4), cloud?.rgb ?? band.rim.rgb, CLOUDS * (cloud?.cover ?? 0)))))
  ctx.globalCompositeOperation = 'source-atop'
  // The far edge's one key-line, on the water's own edge: under a far shore the water's ink cut darker (the shore's
  // shadow on it), so the bokashi under it reads as water and not as a pale band; on a level open horizon, the light's.
  for (const { far, rim, stops } of bands) {
    if (far.length < 2) continue
    const ys = far.map(([, y]) => y), open = Math.max(...ys) - Math.min(...ys) < 1.5
    ctx.beginPath()
    far.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + hair * 0.6) : ctx.moveTo(x, y + hair * 0.6)))
    ctx.strokeStyle = open ? css(skied(rim.rgb, 0.3), rim.alpha * smoothstep(0, 0.04, rim.alpha))
      : css(skied(valued(stops[0][1], -KEY)), 0.85)
    ctx.lineWidth = hair * 1.2
    ctx.stroke()
  }
  dashes(ctx, running(ruffle.shade, t, ruffle.drift, 0), skied(ruffle.dark, -0.5), 1.1 * hair)
  dashes(ctx, running(ruffle.lit, t, ruffle.drift, 0.5), skied(ruffle.light, 0.2), 1.3 * hair)
  for (const glint of desc.glints) {
    path(ctx, glint, 1 + BREATHE * Math.sin(2 * Math.PI * t))
    dashes(ctx, twinkling(glint.sparks, t), pigment(glint.rgb, 0.4), 1.5 * hair, 1)
  }
  const rain = cloud?.rain ?? 0
  if (rain > 0.02) {
    const xs = bands.flatMap((b) => b.points.map(([x]) => x))
    layRainDimples(ctx, { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...bands.map((b) => b.top)), bottom: Math.max(...bands.map((b) => b.bottom)) },
      rain, t, skied(ruffle.light, 0.2), skied(ruffle.dark, -0.5), hair * 1.1, 227)
  }
  ctx.globalCompositeOperation = 'source-over'
  for (const band of bands) shore(ctx, band, hair, desc.surf ?? 1)
  // Where land in front hides the water, that land's block stands over it: its brow cut in a few broad lobes, with the
  // print's key line along it, as every block's top has (`land/crest.ts`).
  bands.forEach((band, n) => {
    const lines = cutBrows(ctx, band, BROW, 401 + 37 * n)
    if (!lines.length) return
    ctx.beginPath()
    for (const line of lines) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + hair * 0.3) : ctx.moveTo(x, y + hair * 0.3)))
    ctx.strokeStyle = css(mix(valued(band.stops[band.stops.length - 1][1], -BROW_KEY), BROW_INK, 0.55), 0.7 * (0.5 + 0.5 * dayOf(band.stops[0][1])))
    ctx.lineWidth = hair * 1.1
    ctx.lineJoin = 'round'
    ctx.stroke()
  })
  ctx.restore()
}

/** The brine by day, as the drawn hand inks it: a pale milky aquamarine, near whiter (the haze over it) far; how far the day's
 *  white light takes the water to it. */
const BRINE: RGB = [0.5, 0.8, 0.8], BRINE_FAR: RGB = [0.76, 0.89, 0.88], MILK = 0.72

/** How white the day's light on the water is (0 under a warm low sun or an afterglow … 1), by how much bluer than red its far tone is. */
const clear = ([r, , b]: RGB) => Math.min(1, Math.max(0, (b - r) * 12))
/** How much of the day's light the far water shows (0 night … 1), by its value: the layer keeps no hour. */
const dayOf = ([r, g, b]: RGB) => Math.min(1, Math.max(0, (0.3 * r + 0.59 * g + 0.11 * b - 0.16) / 0.3))

/** A salt lake's inks: the day's milk of its brine over the mirrored sky, as much as there is white light for it to scatter. */
function brined(stops: readonly (readonly [number, RGB])[], salt: number, day: number): [number, RGB][] {
  return stops.map(([u, rgb]): [number, RGB] => [u, mix(rgb, mix(BRINE_FAR, BRINE, Math.sqrt(u)), MILK * salt * day * day * (0.75 + 0.25 * u))])
}

/** The brow of the land in front as the print cuts it: a swell and a few broad lobes (px); its key line's step darker than the
 *  near water and the earth's dark it turns to. */
const BROW: BrowHand = { swell: 1.3, wave: 18, apart: [2.8, 6], high: [0.5, 1.5], round: 1.7 }, BROW_KEY = 0.3, BROW_INK: RGB = [0.2, 0.17, 0.13]

/** The salt crust's tone, before the light of the hour. */
const SALT: RGB = [0.97, 0.95, 0.88]

/**
 * The near shore's key-line where the water meets its own shore in sight (not land in front hiding it, nor the
 * picture's own bottom): the surf's white as much as the wind raises it, on a calm day the water's own ink cut a shade
 * darker (the beach's wet line); a salt lake's crust wider and in patches.
 */
function shore(ctx: Ctx2D, band: LayerOf<'water'>['bands'][number], hair: number, surf: number): void {
  const near = band.points.slice(band.far.length), salt = band.salt ?? 0, edge = band.bottom - 0.4
  const day = dayOf(band.stops[0][1])
  const foam = mix(band.rim.rgb, [1, 1, 1], 0.6 * day), wet = skied(valued(band.stops[band.stops.length - 1][1], -KEY))
  const ink = salt ? mix(SALT, band.stops[0][1], 0.5 + 0.4 * (1 - day)) : mix(wet, foam, surf)
  const on = (i: number) => Math.min(band.shore?.[i - 1] ?? 1, band.shore?.[i] ?? 1) >= 0.5
  ctx.beginPath()
  for (let i = 1; i < near.length; i++) {
    const [ax, ay] = near[i - 1], [bx, by] = near[i]
    if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3 || !on(i)) continue
    // The salt's crust lies flat on the shore in front, thin, wider and narrower along it (only where the shore is a
    // gentle beach: a steep stretch is a hill's flank); the surf's line on the water's edge.
    if (salt && Math.abs((by - ay) / (bx - ax)) > 1.2) continue
    const wide = salt ? hair * (0.6 + 0.9 * (0.5 + 0.5 * Math.sin(ax * 0.37 + 2 * Math.sin(ax * 0.11)))) : hair
    const off = salt ? wide / 2 - hair * 0.5 : -hair * 0.6
    carve(ctx, [[ax, ay + off], [bx, by + off]], wide, i, 0)
  }
  ctx.fillStyle = css(ink, (salt ? 0.55 : 0.4 + 0.25 * surf) * (0.4 + 0.6 * day))
  ctx.fill()
}

/** Tapered dashes: a stroke's strength is its thickness. */
function dashes(ctx: Ctx2D, streaks: readonly Streak[], rgb: RGB, thick: number, keep = KEEP) {
  const peak = Math.max(0, ...streaks.map((s) => s.alpha))
  if (peak <= NONE) return
  ctx.beginPath()
  streaks.forEach((s, i) => {
    if ((i * 0.618034) % 1 > keep) return
    const w = s.w * LONGER, h = thick * (0.45 + 0.55 * (s.alpha / peak))
    carve(ctx, [0, 0.2, 0.4, 0.6, 0.8, 1].map((u): P => [s.x + u * w, s.y + 0.5 * h * Math.sin(6.3 * u + i)]), h, i, 0.9)
  })
  ctx.fillStyle = css(rgb, Math.min(1, peak * (BY_PEAK + FAINT / Math.max(peak, FAINT))))
  ctx.fill()
}

/** The light's path as a stack of lozenges, wider toward the eye. */
function path(ctx: Ctx2D, { x, top, bottom, spread, rgb, alpha }: Glint, breathe: number) {
  const deep = bottom - top, many = Math.max(3, Math.round(deep / APART))
  ctx.beginPath()
  for (let n = 0; n < many; n++) {
    const u = (n + 0.5) / many, odd = (n * 0.618034) % 1, half = (0.8 + u * deep * spread * 0.5) * (0.5 + 0.7 * odd) * breathe
    const y = top + u * deep, cx = x + ((n * 0.754878) % 1 - 0.5) * half
    ctx.moveTo(cx - half, y)
    ctx.quadraticCurveTo(cx, y - 1.1, cx + half, y)
    ctx.quadraticCurveTo(cx, y + 1.1, cx - half, y)
  }
  ctx.fillStyle = css(pigment(rgb, 0.4), Math.min(GLINT_MOST, alpha * GLINT))
  ctx.fill()
}
