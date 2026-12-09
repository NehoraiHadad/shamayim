import { smoothstep } from '../../../domain/smoothstep'
import type { LayerOf, RGB, Streak } from '../../model/types'
import { css, mix, type Ctx2D, type PaintEnv } from '../shared/base/hand'
import { loopAt, running, twinkling } from '../shared/land/water'
import { carve, type P } from './kit/carve'
import { pigment, skied } from './kit/palette'
import { layWater } from './waterInk'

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

type Glint = LayerOf<'water'>['glints'][number]

export function paintDrawnWater(ctx: Ctx2D, desc: LayerOf<'water'>, env: PaintEnv): void {
  const t = loopAt(desc, env), hair = Math.max(0.55, 1 / env.scale), { ruffle } = desc
  ctx.save()
  const cloud = desc.mirror
  desc.bands.forEach((band, n) => layWater(ctx, band, 71 + n,
    skied(mix(mix(band.stops[0][1], band.rim.rgb, 0.4), cloud?.rgb ?? band.rim.rgb, CLOUDS * (cloud?.cover ?? 0)))))
  ctx.globalCompositeOperation = 'source-atop'
  for (const { far, rim } of desc.bands) {
    if (far.length < 2) continue
    ctx.beginPath()
    far.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + hair / 2) : ctx.moveTo(x, y + hair / 2)))
    ctx.strokeStyle = css(skied(rim.rgb, 0.3), rim.alpha * smoothstep(0, 0.04, rim.alpha))
    ctx.lineWidth = hair * 1.5
    ctx.stroke()
  }
  dashes(ctx, running(ruffle.shade, t, ruffle.drift, 0), skied(ruffle.dark, -0.5), 1.1 * hair)
  dashes(ctx, running(ruffle.lit, t, ruffle.drift, 0.5), skied(ruffle.light, 0.2), 1.3 * hair)
  for (const glint of desc.glints) {
    path(ctx, glint, 1 + BREATHE * Math.sin(2 * Math.PI * t))
    dashes(ctx, twinkling(glint.sparks, t), pigment(glint.rgb, 0.4), 1.5 * hair, 1)
  }
  ctx.globalCompositeOperation = 'source-over'
  for (const band of desc.bands) shore(ctx, band, hair)
  ctx.restore()
}

/** The salt crust's tone, before the light of the hour. */
const SALT: RGB = [0.97, 0.95, 0.88]

/**
 * The near shore's key-line: white where the water meets the land in front (not the picture's own bottom), a salt lake's
 * crust wider and in patches.
 */
function shore(ctx: Ctx2D, band: LayerOf<'water'>['bands'][number], hair: number): void {
  const near = band.points.slice(band.far.length), salt = band.salt ?? 0, edge = band.bottom - 0.4
  const [r, g, b] = band.stops[0][1], day = Math.min(1, Math.max(0, (0.3 * r + 0.59 * g + 0.11 * b - 0.16) / 0.3))
  const ink = salt ? mix(SALT, band.stops[0][1], 0.3 + 0.5 * (1 - day)) : mix(band.rim.rgb, [1, 1, 1], 0.6 * day)
  ctx.beginPath()
  for (let i = 1; i < near.length; i++) {
    const [ax, ay] = near[i - 1], [bx, by] = near[i]
    if (Math.max(ay, by) >= edge || Math.abs(bx - ax) < 1e-3) continue
    // The salt's crust lies up the shore in front, wider and narrower along it; the surf's line on the water's edge.
    const wide = salt ? hair * (1 + 3.2 * (0.5 + 0.5 * Math.sin(ax * 0.37 + 2 * Math.sin(ax * 0.11)))) : hair
    const off = salt ? wide / 2 - hair * 0.5 : -hair * 0.6
    carve(ctx, [[ax, ay + off], [bx, by + off]], wide, i, 0)
  }
  ctx.fillStyle = css(ink, (salt ? 0.9 : 0.55) * (0.4 + 0.6 * day))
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
