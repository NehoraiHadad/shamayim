import type { OutsideItem, RGB, SeaDesc, Shine } from '../../model/types'
import { rng } from '../shared/base/core'
import { css, mix, outline, type Ctx2D } from '../shared/base/hand'
import { along, twinkling } from '../shared/land/water'
import { carve, type P } from './kit/carve'
import { pigment, skied, valued } from './kit/palette'

/*
 * The coastal sea as a woodblock prints it (Hiroshige's and Hasui's seas): flat blocks of ink stepping lighter toward the
 * horizon, the last of them wiped to the sky's tone (bokashi); carved wave marks, rows of little arcs that close up and
 * thin toward the horizon; a printed light path of short dashes under a low sun or moon; a white key-line along the
 * horizon and the surf's white key-line along the shore. The colours are the model's (in the hand's inks, `inkedSea`).
 */

/** The blocks: how many, how much lighter each is toward the horizon (Oklab value), how much the near one is deepened. */
const BLOCKS = 5, STEP = 0.035, NEAR = 0.05
/** The bokashi at the horizon: its depth (share of the band) and strength. */
const WIPE = 0.4, WIPE_STRENGTH = 0.85
/** The wave marks' rows: the px between them far and near; an arc's width far and near (px); their strength. */
const ROW = [1, 4.4] as const, ARC = [2.4, 9] as const, MARKS = 0.7
/** The clouds' block on the far water: its strength of their cover. */
const CLOUDS = 0.5
/** How far a whole deck's grey takes the sea (of the cover, squared). */
const OVERCAST = 0.5

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

function inkAt(stops: readonly (readonly [number, RGB])[], u: number): RGB {
  let n = 1
  while (n < stops.length - 1 && stops[n][0] < u) n++
  const [t0, a] = stops[n - 1], [t1, b] = stops[n] ?? stops[n - 1]
  return mix(a, b, t1 > t0 ? clamp01((u - t0) / (t1 - t0)) : 0)
}

export function paintDrawnSea(ctx: Ctx2D, s: SeaDesc, shine: Shine, t: number, hair: number, items: readonly OutsideItem[] = []): void {
  const xs = s.points.map(([x]) => x), left = Math.min(...xs), right = Math.max(...xs), deep = Math.max(1, s.bottom - s.top)
  const day = 1 - shine.night, sky = s.horizon.rgb
  const far = s.mirror ? mix(sky, skied(s.mirror.rgb), CLOUDS * s.mirror.cover) : sky
  // Under a deck the whole sea is printed in its grey; under scattered cloud, barely.
  const deck = s.mirror ? OVERCAST * s.mirror.cover ** 2 : 0, grey = s.mirror ? skied(s.mirror.rgb) : sky
  const stops = s.stops.map(([u, rgb]): [number, RGB] => [u, mix(rgb, grey, deck * (1 - 0.4 * u))])
  ctx.save()
  outline(ctx, s.points)
  ctx.clip()
  // The blocks, near over far: each a flat ink from its own edge down, its edge a long low swell.
  for (let k = 0; k < BLOCKS; k++) {
    const u = (k / BLOCKS) ** 1.5, ink = valued(inkAt(stops, u + 0.5 / BLOCKS), STEP * (BLOCKS - 1 - k) - (k === BLOCKS - 1 ? NEAR : 0))
    const y0 = s.top + u * deep
    ctx.beginPath()
    ctx.moveTo(left - 1, s.bottom + 1)
    for (let x = left - 1; x <= right + 6; x += 6) ctx.lineTo(x, y0 + (k ? (0.3 + 1.2 * u) * Math.sin(x * (0.05 - 0.02 * u) + k * 1.7) : -1))
    ctx.lineTo(right + 6, s.bottom + 1)
    ctx.closePath()
    ctx.fillStyle = css(mix(ink, far, k ? 0 : 0.3 * day))
    ctx.fill()
  }
  // The bokashi: the far water wiped to the sky's tone at the horizon.
  const wipe = ctx.createLinearGradient(0, s.top, 0, s.top + deep * WIPE)
  wipe.addColorStop(0, css(far, WIPE_STRENGTH * (0.5 + 0.5 * day)))
  wipe.addColorStop(1, css(far, 0))
  ctx.fillStyle = wipe
  ctx.fillRect(left, s.top - 1, right - left, deep * WIPE + 1)
  marks(ctx, s, left, right, deep, hair, t, day)
  if (s.glint) path(ctx, s, deep, hair, t)
  if (shine.night > 0.3) reflections(ctx, s, items, hair, t, shine.night)
  ctx.restore()
  // The horizon's key-line.
  const hz = s.horizon
  if (hz.x1 - hz.x0 > 1) {
    ctx.fillStyle = css(mix(skied(hz.rgb), [1, 1, 1], 0.4 * day), Math.min(0.95, hz.alpha * 2.4 * (1 - 0.5 * shine.night)))
    ctx.fillRect(hz.x0, hz.y - hair * 0.3, hz.x1 - hz.x0, hair * 1.5)
  }
  surf(ctx, s, hair, shine)
}

/** The wave marks: rows of little carved arcs, the dark ink's under the light's, closing up and thinning toward the horizon. */
function marks(ctx: Ctx2D, s: SeaDesc, left: number, right: number, deep: number, hair: number, t: number, day: number): void {
  const r = rng(83), shift = 0.4 * (s.drift ?? 0) * Math.sin(2 * Math.PI * t)
  for (const [rgb, by, share] of [[valued(s.dark, -0.04), 0, 0.5], [mix(s.light, [1, 1, 1], 0.2 * day), -0.45, 0.25]] as const) {
    ctx.beginPath()
    for (let y = s.top + 0.9, n = 0; y < s.bottom + 1; n++) {
      const u = (y - s.top) / deep, w = ARC[0] + (ARC[1] - ARC[0]) * u ** 1.2, h = 0.1 + 0.45 * u, thick = hair * (0.6 + 1.3 * u)
      const gap = ROW[0] + (ROW[1] - ROW[0]) * u ** 1.4
      for (let x = left - w * r() + shift; x < right;) {
        const long = w * (0.7 + 0.6 * r())
        if (r() < share * (0.6 + 0.4 * u)) {
          const yy = y + by * gap
          carve(ctx, [0, 0.2, 0.4, 0.6, 0.8, 1].map((k): P => [x + k * long, yy - h * Math.sin(Math.PI * k ** 0.7)]), thick, n * 7 + Math.round(x), 0.85)
        }
        x += long * (1.15 + 0.5 * r())
      }
      y += gap * (0.85 + 0.3 * r())
    }
    ctx.fillStyle = css(rgb, MARKS * (0.55 + 0.45 * day))
    ctx.fill()
  }
}

/** The light's path: stacked short dashes under the light, wider toward the eye, its sparks flashing over the loop. */
function path(ctx: Ctx2D, s: SeaDesc, deep: number, hair: number, t: number): void {
  const g = s.glint!, foot = g.sparks.reduce((most, p) => Math.max(most, Math.abs(p.x + p.w / 2 - g.x)), 3), r = rng(97)
  const rgb = mix(g.rgb, [1, 1, 1], 0.35)
  ctx.beginPath()
  for (let y = s.top + 0.5, n = 0; y < s.bottom; n++) {
    const u = (y - s.top) / deep, half = 0.6 + foot * u, thick = hair * (0.9 + 1.6 * u)
    for (let x = g.x - half + r() * 2; x < g.x + half;) {
      const w = (0.8 + 3 * u) * (0.6 + 0.8 * r())
      if (r() < 0.75) carve(ctx, [[x, y], [x + w / 2, y], [x + w, y]], thick, n * 13 + 5, 1)
      x += w * (1.3 + 0.6 * r())
    }
    y += ROW[0] + (ROW[1] - ROW[0]) * u ** 1.4
  }
  ctx.fillStyle = css(rgb, Math.min(0.95, g.alpha * 0.9))
  ctx.fill()
  ctx.beginPath()
  for (const sp of twinkling(g.sparks, t)) if (sp.alpha > 0.25) carve(ctx, [[sp.x, sp.y], [sp.x + sp.w * 0.6, sp.y], [sp.x + sp.w * 1.2, sp.y]], hair * 1.6, 3, 1)
  ctx.fillStyle = css([1, 1, 1], Math.min(0.95, g.alpha))
  ctx.fill()
}

/** The surf: a white key-line along the shore, and a broken second line of little breaking lobes a step out. */
function surf(ctx: Ctx2D, s: SeaDesc, hair: number, shine: Shine): void {
  const at = along(s, 1.2), light = 1 - 0.55 * shine.night, foam = mix(s.shore, [1, 1, 1], 0.75 * (1 - 0.6 * shine.night))
  if (at.length < 2) return
  ctx.beginPath()
  ctx.moveTo(at[0].x, at[0].y)
  for (const p of at) ctx.lineTo(p.x + p.nx * 0.3, p.y + p.ny * 0.3)
  ctx.strokeStyle = css(foam, 0.95 * light)
  ctx.lineWidth = hair * 1.6
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.beginPath()
  for (let i = 0; i < at.length; i += 3) {
    const p = at[i], out = 1.2 + 2.2 * p.near
    if (Math.sin(i * 0.9 + p.x * 0.07) < -0.1) continue
    const w = 1.4 + 2.4 * p.near, x = p.x + p.nx * out, y = p.y + p.ny * out
    carve(ctx, [0, 0.33, 0.66, 1].map((k): P => [x + p.tx * w * k - p.nx * 0.6 * Math.sin(Math.PI * k), y + p.ty * w * k - p.ny * 0.6 * Math.sin(Math.PI * k)]), hair * (0.8 + 0.8 * p.near), i, 0.9)
  }
  ctx.fillStyle = css(foam, 0.75 * light)
  ctx.fill()
}

/** The lamps' ink on the water, and how far above the water's far edge a lit body may stand and still lie on it (px). */
const LAMP: RGB = [1, 0.8, 0.45], SHORE = 14

/** Where the water's far edge lies at `x`; null off the sea. */
function farEdge(points: SeaDesc['points'], x: number): number | null {
  let top: number | null = null
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[j], [bx, by] = points[i]
    if (ax <= x === bx <= x) continue
    const y = ay + (by - ay) * (x - ax) / (bx - ax)
    if (top === null || y < top) top = y
  }
  return top
}

/** The lit town by the water printed down it: a column of short level dashes under each, thinning as it goes. */
function reflections(ctx: Ctx2D, s: SeaDesc, items: readonly OutsideItem[], hair: number, t: number, strength: number): void {
  ctx.beginPath()
  for (const item of items) {
    const stand = item.kind === 'box' ? { x: item.x, foot: item.foot, w: item.w, seed: item.seed }
      : item.kind === 'tower' ? { x: item.x, foot: item.base, w: item.w, seed: item.seed } : null
    if (!stand) continue
    const r = rng(stand.seed ^ 0x51a), top = farEdge(s.points, stand.x + stand.w / 2)
    if (r() < 0.6 || top === null || stand.foot < top - SHORE || stand.foot > top + 2) continue
    const x = stand.x + stand.w * (0.2 + 0.6 * r()), reach = 5 + 12 * r()
    for (let y = Math.max(top, stand.foot) + 0.6, n = 0; y < top + reach; y += 1.1 + 0.5 * r(), n++) {
      const fade = 1 - (y - top) / reach, w = 0.6 + 2.4 * (1 - fade) * r(), on = Math.sin(2 * Math.PI * (t + r()))
      if (on < -0.3) continue
      carve(ctx, [[x - w / 2, y], [x, y], [x + w / 2, y]], hair * (0.9 + 0.8 * fade), n, 0.8)
    }
  }
  ctx.fillStyle = css(pigment(LAMP, 0.6), Math.min(0.8, 0.6 * strength))
  ctx.fill()
}
