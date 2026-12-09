import type { CloudMirror, RGB } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'

/*
 * The photographic water's surface, shared by the sea and the lakes: the model's tones pulled apart down the depth (far
 * water a pale mirror of the low sky, near water its own deeper, richer colour), the clouds' undersides lying on it in
 * long soft streaks, a fine texture of wavelets whose rows close up and shrink toward the horizon, and the bright line
 * where the far water meets the sky. Pure: the model's tones and places, seeded by the caller.
 */

/** Where the water lies: its far and near rows, its left and right ends (px). */
export interface Field { left: number; right: number; top: number; bottom: number }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const lum = ([r, g, b]: RGB) => 0.3 * r + 0.59 * g + 0.11 * b
/** A colour's chroma scaled by `k` round its own grey. */
const saturate = (c: RGB, k: number): RGB => { const l = lum(c); return [l + (c[0] - l) * k, l + (c[1] - l) * k, l + (c[2] - l) * k] }

/** How far the far water is taken to the low sky it mirrors, the near water deepened and its colour raised. */
const PALE = 0.68, DEEPER = 0.3, RICHER = 0.85
/** The clouds' tint over the far water: a share of their cover. */
const CLOUD_TINT = 0.35
/** How far a whole deck's grey takes the surface (of the cover, squared: scattered cloud barely: cubed), and how much of the near water's depth and colour it puts out. */
const OVERCAST = 0.88, FLAT = 0.85
/** The silver of a deck mirrored: its grey, a little lifted, its colour mostly gone. */
const silver = (rgb: RGB): RGB => saturate(rgb, 0.25).map((v) => clamp01(v * 1.06)) as unknown as RGB

/**
 * The surface's tones down its depth, pulled apart: the far rows toward `sky` (the low sky at the horizon, and the
 * clouds' underside as far as they cover it), the near rows darker and richer. Under a whole deck the sea is a flat
 * grey-silver mirror of it, scarcely darker near. `day` 0 at night … 1.
 */
export function deepened(stops: readonly (readonly [number, RGB])[], sky: RGB, mirror: CloudMirror | undefined, day: number): [number, RGB][] {
  const cover = (mirror?.cover ?? 0) ** 3, far = mirror ? mix(mix(sky, mirror.rgb, CLOUD_TINT * mirror.cover), silver(mirror.rgb), 0.5 * cover) : sky
  const clouded: RGB = mirror ? silver(mirror.rgb) : sky, flat = 1 - FLAT * cover
  const at = (u: number): RGB => {
    let n = 1
    while (n < stops.length - 1 && stops[n][0] < u) n++
    const [t0, a] = stops[n - 1], [t1, b] = stops[n] ?? stops[n - 1]
    // Under a deck the whole surface mirrors its grey, the near water a shade darker; under scattered cloud, the far water most.
    const c = mix(mix(a, b, t1 > t0 ? clamp01((u - t0) / (t1 - t0)) : 0), mix(clouded, [0, 0, 0], 0.08 + 0.12 * u), OVERCAST * cover * (1 - 0.25 * u))
    const paled = mix(c, far, PALE * (1 - u) ** 2.2 * (0.5 + 0.5 * day))
    const k = u ** 1.4
    return saturate(paled, 1 + RICHER * k * day * day * flat).map((v) => clamp01(v * (1 - DEEPER * k * flat))) as unknown as RGB
  }
  return [0, 0.04, 0.12, 0.25, 0.42, 0.62, 0.82, 1].map((u) => [u, at(u)])
}

/** Fills the current path with the tones down `field`. */
export function fillDown(ctx: Ctx2D, field: Field, stops: readonly (readonly [number, RGB])[]): void {
  const g = ctx.createLinearGradient(0, field.top, 0, Math.max(field.top + 0.5, field.bottom))
  for (const [u, rgb] of stops) g.addColorStop(u, css(rgb))
  ctx.fillStyle = g
  ctx.fill()
}

/** The clouds' streaks: how many per 100 px of width, their length (px) far and near, their strength. */
const STREAKS = 5, STREAK_LONG = [70, 30] as const, CLOUD = 0.32, GAP = 0.22

/**
 * The clouds mirrored: long flat soft streaks of their underside's tone, stronger toward the horizon (the mirror is
 * brighter there), with darker gaps of the water between, as many as the clouds cover. Each streak three nested flat
 * ellipses, so its edge is soft without a filter.
 */
export function layClouds(ctx: Ctx2D, field: Field, mirror: CloudMirror | undefined, deep: RGB, seed: number, day: number): void {
  if (!mirror || mirror.cover < 0.08) return
  const r = rng(seed), w = field.right - field.left, deepness = field.bottom - field.top
  const many = Math.round(w / 100 * STREAKS * (0.4 + mirror.cover))
  for (const [rgb, strength, share] of [[mirror.rgb, CLOUD * (0.4 + 0.6 * day), 0.65], [deep, GAP * day, 0.35]] as const) {
    for (let i = 0; i < many * share; i++) {
      const v = r() ** 1.3, x = field.left + r() * w, y = field.top + 0.3 + v * deepness
      const long = (STREAK_LONG[0] + (STREAK_LONG[1] - STREAK_LONG[0]) * v) * (0.5 + r()), high = 0.8 + 4.5 * v * (0.6 + 0.8 * r())
      const alpha = strength * mirror.cover * (1 - 0.55 * v) / 3
      ctx.fillStyle = css(rgb, alpha)
      for (const k of [1, 0.66, 0.36]) {
        ctx.beginPath()
        ctx.ellipse(x, y, long * k / 2, high * (0.5 + k / 2) / 2, 0, 0, 2 * Math.PI)
        ctx.fill()
      }
    }
  }
}

type Rect = [number, number, number, number]
function fillRects(ctx: Ctx2D, rects: readonly Rect[], style: string): void {
  if (!rects.length) return
  ctx.beginPath()
  // A wavelet: a flat lens, pointed at its ends.
  for (const [x, y, w, h] of rects) {
    ctx.moveTo(x, y + h / 2)
    ctx.quadraticCurveTo(x + w / 2, y - h / 2, x + w, y + h / 2)
    ctx.quadraticCurveTo(x + w / 2, y + h * 1.5, x, y + h / 2)
  }
  ctx.fillStyle = style
  ctx.fill()
}

/** The wavelets' rows: the px between them at the horizon and at the near edge, and their dashes' length far and near (px). */
const ROW = [0.42, 3.4] as const, DASH = [1.1, 7] as const
/** Their strength, the light face's and the dark's, and how much a slick takes away. */
const LIT = 0.3, SHADE = 0.36, SLICK = 0.6

/** Where the wind's gusts lie on the water (1) and its slicks (down to 1 − SLICK): slow along it, quicker down. */
const gust = (x: number, y: number) =>
  1 - SLICK * clamp01(0.5 - 0.5 * (Math.sin(x * 0.043 + 2.1 * Math.sin(y * 0.21)) + Math.sin(x * 0.11 - y * 0.37 + 1.3)))

/**
 * The wavelets: rows of short level dashes, each a lit face catching the low sky over a dark one turned to the high,
 * the rows closing up and the dashes shortening and fading toward the horizon (perspective), gathered in gusts with
 * slicks between. Each dash rises and falls once over the loop at its own seeded moment (`t` 0…1), so it has no seam.
 * `strength` 0 glassy … 1.
 */
export function layTexture(ctx: Ctx2D, field: Field, lit: RGB, shade: RGB, hair: number, t: number, seed: number, strength: number): void {
  if (strength <= 0.01) return
  const r = rng(seed), deep = Math.max(1, field.bottom - field.top), steps = 4
  const lights: Rect[][] = [[], [], [], []], darks: Rect[][] = [[], [], [], []]
  for (let y = field.top + 0.3, n = 0; y < field.bottom; n++) {
    const u = (y - field.top) / deep, high = hair * (0.7 + 1.1 * u), long = DASH[0] + (DASH[1] - DASH[0]) * u ** 1.2
    const gap = ROW[0] + (ROW[1] - ROW[0]) * u ** 1.35
    for (let x = field.left - long * r(); x < field.right;) {
      const w = long * (0.4 + 1.1 * r()), phase = r(), a = gust(x, y) * (0.55 + 0.45 * Math.sin(2 * Math.PI * (t + phase)))
      const step = Math.min(steps - 1, Math.floor(a * steps)), dy = (r() - 0.5) * 0.7 * gap
      if (a > 0.08) {
        lights[step].push([x, y + dy - high, w, high])
        darks[step].push([x + w * (0.3 * r() - 0.1), y + dy + high * 0.4, w * (0.6 + 0.5 * r()), high * 1.2])
      }
      x += w * (0.9 + 1.6 * r())
    }
    y += gap * (0.8 + 0.4 * r())
  }
  for (let n = 0; n < steps; n++) {
    const k = (n + 0.5) / steps
    fillRects(ctx, darks[n], css(shade, SHADE * strength * k))
    fillRects(ctx, lights[n], css(lit, LIT * strength * k))
  }
}

/** The horizon's line: a bright hairline where the far water meets the sky, a soft glow of the low sky under it. */
export function layHorizon(ctx: Ctx2D, y: number, x0: number, x1: number, rgb: RGB, alpha: number, hair: number): void {
  if (x1 - x0 < 1 || alpha <= 0.01) return
  const glow = ctx.createLinearGradient(0, y, 0, y + 3.2)
  glow.addColorStop(0, css(rgb, 0.45 * alpha))
  glow.addColorStop(1, css(rgb, 0))
  ctx.fillStyle = glow
  ctx.fillRect(x0, y, x1 - x0, 3.2)
  ctx.fillStyle = css(mix(rgb, [1, 1, 1], 0.35), Math.min(0.95, alpha))
  ctx.fillRect(x0, y - hair * 0.2, x1 - x0, hair * 1.4)
}

/** The light's path as broken bright bars on the wavelets' rows, wider toward the eye: `foot` px half width at the near edge. */
export function layPath(ctx: Ctx2D, x: number, top: number, bottom: number, foot: number, rgb: RGB, alpha: number, hair: number, t: number, seed: number): void {
  if (alpha <= 0.02) return
  const r = rng(seed), deep = Math.max(1, bottom - top), steps = 3, paths: Rect[][] = [[], [], []]
  for (let y = top + 0.4; y < bottom;) {
    const u = (y - top) / deep, half = 0.6 + foot * u, high = hair * (0.9 + 1.6 * u)
    for (let n = 0, many = 1 + Math.round(half / 2.2); n < many; n++) {
      const across = (r() + r() - 1) * half, w = (0.6 + 2.6 * u) * (0.5 + r())
      const a = Math.exp(-((across / half) ** 2) * 1.5) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (t * (1 + n % 2) + r())))
      paths[Math.min(steps - 1, Math.floor(a * steps))].push([x + across - w / 2, y - high / 2, w, high])
    }
    y += ROW[0] + (ROW[1] - ROW[0]) * u ** 1.35
  }
  paths.forEach((p, n) => fillRects(ctx, p, css(rgb, Math.min(1, alpha * (0.35 + 0.65 * (n + 0.5) / steps) * 1.2))))
}
