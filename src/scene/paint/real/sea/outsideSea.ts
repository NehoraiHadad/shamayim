import type { SeaDesc, Shine } from '../../../model/types'
import { css, mix, outline, type Ctx2D } from '../../shared/base/hand'
import { glintCore, layRainDimples, paintStreaks, twinkling } from '../../shared/land/water'
import { layShallows, layShore } from './shore'
import { deepened, fillDown, layClouds, layHorizon, layPath, layTexture, type Field } from './surface'
import { layWaves, rising, sparkle, type Water } from './waves'

/*
 * A coastal place's sea, as a photograph has it: the model's tones pulled apart down the band (the far water a pale
 * mirror of the low sky and its clouds, the near water deeper and richer), the clouds' undersides in long soft streaks,
 * a fine texture of wavelets closing up toward the horizon, the model's own waves over it, the far edge lying into the
 * air with a bright line where it meets the sky, the light's path under a low sun or moon, and the shore's foam.
 */

/** The far edge's air: how deep it lies on the water (px, and at most that share), its strength. */
const AIR_DEEP = 9, AIR_SHARE = 0.25, AIR = 0.35
/** How long a wave is of the model's ripple, far and near; its strength of the ripple's, the trough's of its crest's. */
const LONG = [18, 6] as const, STRONG = 4, TROUGH = 1
/** How far a crest's ink is taken to the sky low over the horizon, which it mirrors. */
const LOW_SKY = 0.8
/** The light path's half width at the near edge, when no spark shows it. */
const FOOT = 3
/** The wavelets' strength by day and by night; the horizon line's of the model's. */
const TEXTURE = 1, TEXTURE_NIGHT = 0.55, HORIZON = 1.7

export function paintRealSea(ctx: Ctx2D, s: SeaDesc, shine: Shine, t: number, hair: number): void {
  const { horizon: hz, glint } = s, water: Water = { top: s.top, bottom: s.bottom, clear: s.clear, long: LONG }, day = 1 - shine.night
  const xs = s.points.map(([x]) => x), field: Field = { left: Math.min(...xs), right: Math.max(...xs), top: s.top, bottom: s.bottom }
  const stops = deepened(s.stops, hz.rgb, s.mirror, day)
  outline(ctx, s.points)
  fillDown(ctx, field, stops)
  ctx.save()
  outline(ctx, s.points)
  ctx.clip()
  layClouds(ctx, field, s.mirror, mix(stops[stops.length - 1][1], [0, 0, 0], 0.2), 41, day)
  layShallows(ctx, s)
  const lit = mix(s.light, hz.rgb, LOW_SKY)
  layTexture(ctx, field, mix(lit, [1, 1, 1], 0.15 * day), mix(s.dark, [0, 0, 0], 0.25), hair, t, 53, TEXTURE_NIGHT + (TEXTURE - TEXTURE_NIGHT) * day)
  layWaves(ctx, water, rising(s.ripples, t, s.drift ?? 0, 0), lit, [s.dark, TROUGH], hair, STRONG * (1 - 0.5 * shine.night))
  const deep = Math.min(AIR_DEEP, (s.bottom - s.top) * AIR_SHARE), air = ctx.createLinearGradient(0, s.top, 0, s.top + deep)
  air.addColorStop(0, css(hz.rgb, AIR * (1 - 0.5 * shine.night)))
  air.addColorStop(1, css(hz.rgb, 0))
  ctx.fillStyle = air
  ctx.fillRect(field.left, s.top, field.right - field.left, deep)
  if (glint) {
    const foot = glint.sparks.reduce((most, p) => Math.max(most, Math.abs(p.x + p.w / 2 - glint.x)), FOOT)
    glintCore(ctx, { ...glint, top: s.top, bottom: s.bottom }, foot)
    layPath(ctx, glint.x, s.top, s.bottom, foot * 0.8, mix(glint.rgb, [1, 1, 1], 0.3), glint.alpha, hair, t, 67)
    paintStreaks(ctx, twinkling(glint.sparks, t), glint.rgb, hair * 1.6, sparkle)
  }
  layRainDimples(ctx, field, s.mirror?.rain ?? 0, t, mix(lit, [1, 1, 1], 0.2), mix(s.dark, [0, 0, 0], 0.3), hair, 223)
  ctx.restore()
  layHorizon(ctx, hz.y, hz.x0, hz.x1, hz.rgb, hz.alpha * HORIZON * (1 - 0.5 * shine.night), hair)
  layShore(ctx, s, shine)
}

/** Draws `paint` everywhere but on the water: no grain of the town's on the sea. Two parts, so only the sea's rows pay for its edge. */
export function offSea(ctx: Ctx2D, sea: SeaDesc | null | undefined, box: { x: number; y: number; w: number; h: number }, paint: () => void): void {
  if (!sea) return paint()
  const x = box.x - 9, y = box.y - 9, w = box.w + 18, row = Math.max(y, Math.floor(sea.top))
  for (const [from, to, edge] of [[y, row, false], [row, box.y + box.h + 9, true]] as const) {
    ctx.save()
    if (edge) outline(ctx, sea.points)
    else ctx.beginPath()
    ctx.rect(x, from, w, to - from)
    ctx.clip('evenodd')
    paint()
    ctx.restore()
  }
}
