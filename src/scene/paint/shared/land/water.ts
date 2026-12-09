import { smoothstep } from '../../../../domain/smoothstep'
import type { GlintPath, LayerOf, Pt, RGB, SeaDesc, Streak } from '../../../model/types'
import { css, outline, type Ctx2D, type PaintEnv } from '../base/hand'

/*
 * Water in the enriched hand (prototype `styleRich.ts`'s bay, after the anidoodle skill's craft notes). MEDIUM: the
 * scene's own hand, flat bodies, soft light, haze by distance, no outlines. ORDER: the surface as one wash down its depth
 * (the mirrored sky over the water's dark, as the model mixed it), then on the water only (`source-atop`, so every mark
 * takes the surface's own antialiased edge, no clip): the light rim along the far edge, the wind's ripples (light and dark
 * strokes, horizontal, shorter toward the far edge), the light's path (a soft core and its sparks). Every mark comes from the model: the painter only lays it down.
 */

/** How one stroke is traced: here level and square. */
export type Trace = (ctx: Ctx2D, streak: Streak, height: number, i: number) => void
const level: Trace = (ctx, s, height) => ctx.rect(s.x, s.y - height / 2, s.w, height)

/** Strokes of one tone, batched by strength (four steps: the eye cannot tell finer ones on a 1 px stroke). */
export function paintStreaks(ctx: Ctx2D, streaks: readonly Streak[], rgb: RGB, height: number, trace = level) {
  if (!streaks.length) return
  const steps = [0.25, 0.5, 0.75, 1]
  const peak = Math.max(...streaks.map((s) => s.alpha))
  if (peak <= 0.005) return
  for (const step of steps) {
    ctx.beginPath()
    let any = false
    for (let i = 0; i < streaks.length; i++) {
      const k = streaks[i].alpha / peak
      if (k > step || k <= step - 0.25) continue
      trace(ctx, streaks[i], height, i)
      any = true
    }
    if (!any) continue
    ctx.fillStyle = css(rgb, peak * (step - 0.125))
    ctx.fill()
  }
}

/** Where the water's loop stands (0–1) at this frame's phase (C7); 0 for a still. */
export function loopAt(desc: LayerOf<'water'>, env: PaintEnv): number {
  const frames = desc.animated?.frames
  if (!frames) return 0
  const loop = frames.count / frames.fps
  return ((env.phase / loop) % 1 + 1) % 1
}

/** A ripple's place in its own cycle: seeded by its index (golden ratio), one cycle per loop, so the loop has no seam. */
const cycle = (i: number, t: number, offset: number) => (t + i * 0.618034 + offset) % 1

/**
 * The ripples at this point of the loop: each runs `drift` px downwind over its cycle, rising and falling as it goes (a
 * ripple forms, travels and smooths out), so the water moves the way the wind does and every frame keeps as many.
 */
export function running(streaks: readonly Streak[], t: number, drift: number, offset: number): Streak[] {
  return streaks.map((s, i) => {
    const u = cycle(i, t, offset)
    return { ...s, x: s.x + drift * (u - 0.5), alpha: s.alpha * (0.3 + 0.7 * Math.sin(Math.PI * u)) }
  })
}

/** The glint's sparks coming and going: each flashes once or twice a loop at its own seeded moment. */
export function twinkling(sparks: readonly Streak[], t: number): Streak[] {
  return sparks.map((s, i) => {
    const k = 1 + (i % 2)
    const u = cycle(i, t * k, 0.25)
    return { ...s, alpha: s.alpha * (0.25 + 0.75 * (0.5 + 0.5 * Math.cos(2 * Math.PI * u))) }
  })
}

/** The surface: a wash from the far edge's mirrored horizon down to the near water's darker sky. */
export function layBody(ctx: Ctx2D, desc: LayerOf<'water'>): void {
  for (const band of desc.bands) {
    const gradient = ctx.createLinearGradient(0, band.top, 0, Math.max(band.top + 0.5, band.bottom))
    for (const [at, rgb] of band.stops) gradient.addColorStop(at, css(rgb))
    outline(ctx, band.points)
    ctx.fillStyle = gradient
    ctx.fill()
  }
}

/** The light rim along each far edge, `width` px wide at a share of its strength. */
export function layRim(ctx: Ctx2D, desc: LayerOf<'water'>, hair: number, width = hair * 1.5, share = 1): void {
  for (const band of desc.bands) {
    if (band.far.length < 2) continue
    ctx.beginPath()
    band.far.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + hair / 2) : ctx.moveTo(x, y + hair / 2)))
    ctx.strokeStyle = css(band.rim.rgb, band.rim.alpha * smoothstep(0, 0.04, band.rim.alpha) * share)
    ctx.lineWidth = width
    ctx.stroke()
  }
}

/** A light path's soft core: a wedge under the light, `foot` px to each side at the near edge, in two strengths (a soft edge, no filter). */
export function glintCore(ctx: Ctx2D, { x, top, bottom, rgb, alpha }: Pick<GlintPath, 'x' | 'top' | 'bottom' | 'rgb' | 'alpha'>, foot: number): void {
  for (const [k, a] of [[1, 0.16], [0.45, 0.26]] as const) {
    ctx.beginPath()
    ctx.moveTo(x - 0.35 * k, top)
    ctx.lineTo(x + 0.35 * k, top)
    ctx.lineTo(x + foot * k, bottom)
    ctx.lineTo(x - foot * k, bottom)
    ctx.closePath()
    ctx.fillStyle = css(rgb, alpha * a)
    ctx.fill()
  }
}

/** The light's path: its core, breathing a little with the waves over the loop, and its sparks. */
export function layGlints(ctx: Ctx2D, desc: LayerOf<'water'>, t: number, height: number, trace = level): void {
  for (const glint of desc.glints) {
    const breathe = 1 + 0.07 * Math.sin(2 * Math.PI * t)
    glintCore(ctx, glint, (0.5 + (glint.bottom - glint.top) * glint.spread * 0.55) * breathe)
    paintStreaks(ctx, twinkling(glint.sparks, t), glint.rgb, height, trace)
  }
}

/** Rain's rings on the water: how many per 100 px² at full rain, how wide (px) far and near. */
const DIMPLES = 2.2, RING = [0.5, 2.4] as const

/**
 * Rain falling on the water (`rain` 0–1): little rings, each opening and fading once over the loop at its own seeded
 * moment, smaller and closer toward the far edge (perspective); a light rim over a dark trough. Seeded, pure.
 */
export function layRainDimples(ctx: Ctx2D, field: { left: number; right: number; top: number; bottom: number }, rain: number,
  t: number, light: RGB, dark: RGB, hair: number, seed: number): void {
  if (rain < 0.02) return
  const w = field.right - field.left, deep = field.bottom - field.top
  const many = Math.min(900, Math.round(w * deep / 100 * DIMPLES * rain))
  let s = seed >>> 0
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  const groups: [number, number, number, number][][] = [[], [], []]
  for (let i = 0; i < many; i++) {
    const v = r() ** 0.8, x = field.left + r() * w, y = field.top + 0.4 + v * (deep - 0.4)
    const u = cycle(i, t, r()), group = Math.min(2, Math.floor(u * 3))
    groups[group].push([x, y, (RING[0] + (RING[1] - RING[0]) * v) * (0.35 + 0.65 * u), v])
  }
  ctx.lineWidth = hair
  groups.forEach((group, k) => {
    const fade = rain * (1 - k / 3) * 0.7
    for (const [rgb, dy, alpha] of [[dark, 0.25, 0.5], [light, -0.15, 1]] as const) {
      ctx.beginPath()
      for (const [x, y, rx] of group) {
        ctx.moveTo(x + rx, y + dy)
        ctx.ellipse(x, y + dy, rx, Math.max(0.2, rx * 0.28), 0, 0, 2 * Math.PI)
      }
      ctx.strokeStyle = css(rgb, fade * alpha)
      ctx.stroke()
    }
  })
}

/** A hair is the device's px: strokes on the water are one device px thick at least, never thinner. */
export const hairOf = (env: PaintEnv) => Math.max(0.5, 1 / env.scale)

export function paintWater(ctx: Ctx2D, desc: LayerOf<'water'>, env: PaintEnv): void {
  layBody(ctx, desc)
  const hair = hairOf(env)
  ctx.globalCompositeOperation = 'source-atop'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  layRim(ctx, desc, hair)
  const { ruffle } = desc
  const t = loopAt(desc, env)
  paintStreaks(ctx, running(ruffle.shade, t, ruffle.drift, 0), ruffle.dark, hair)
  paintStreaks(ctx, running(ruffle.lit, t, ruffle.drift, 0.5), ruffle.light, hair)
  layGlints(ctx, desc, t, hair * 1.2)
  ctx.globalCompositeOperation = 'source-over'
}

/** The sea's coast, for every hand. A point of the coast: its direction, the way to the sea, and how near it is (0 far … 1). */
export interface Stand { x: number; y: number; tx: number; ty: number; nx: number; ny: number; near: number }

/** The coast's points every few px; not where the sea runs along the picture's own edge. */
export function along({ coast, points, top, bottom }: SeaDesc, step: number): Stand[] {
  const xs = points.map(([x]) => x), ends = [Math.min(...xs), Math.max(...xs)]
  const out: Stand[] = []
  for (let i = 1; i < coast.length; i++) {
    const [ax, ay] = coast[i - 1], [bx, by] = coast[i], long = Math.hypot(bx - ax, by - ay)
    if (long < 1e-3 || ends.some((x) => Math.abs(ax - x) < 0.5 && Math.abs(bx - x) < 0.5)) continue
    const tx = (bx - ax) / long, ty = (by - ay) / long
    const side = within(points, (ax + bx) / 2 - ty * OFF, (ay + by) / 2 + tx * OFF) ? 1 : -1
    for (let n = 0, many = Math.ceil(long / step); n < many; n++) {
      const u = n / many, y = ay + (by - ay) * u
      out.push({ x: ax + (bx - ax) * u, y, tx, ty, nx: -ty * side, ny: tx * side, near: Math.min(1, Math.max(0, (y - top) / Math.max(1, bottom - top))) })
    }
  }
  return out
}

/** How far off the coast it is seen on which side the sea lies (px). */
const OFF = 0.3

function within(points: readonly Pt[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j]
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
  }
  return inside
}

/** A ribbon from `from` to `to` px off the coast (toward the sea), by how near it is. */
export function ribbon(ctx: Ctx2D, at: readonly Stand[], from: (s: Stand) => number, to: (s: Stand) => number) {
  const edge = (off: (s: Stand) => number) => at.map((s): Pt => [s.x + s.nx * off(s), s.y + s.ny * off(s)])
  ctx.beginPath()
  ;[...edge(from), ...edge(to).reverse()].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fill()
}
