import type { OutsideItem, RGB, SeaDesc, Shine } from '../../model/types'
import { rng } from '../shared/base/core'
import { css, mix, outline, type Ctx2D } from '../shared/base/hand'
import { along, layRainDimples, twinkling } from '../shared/land/water'
import { carve, type P } from './kit/carve'
import { pigment, skied, valued } from './kit/palette'

/*
 * The coastal sea as a woodblock prints it (Hiroshige's and Hasui's seas): flat blocks of ink stepping lighter toward the
 * horizon, the last of them wiped to the sky's tone (bokashi); carved wave crests, long thin swells hooked at their lee
 * end in loose rows that close up and thin toward the horizon; a printed light path of short dashes under a low sun or moon; a white key-line along the
 * horizon and the surf's white key-line along the shore. The colours are the model's (in the hand's inks, `inkedSea`).
 */

/** The blocks: how many, how much lighter each is toward the horizon (Oklab value), how much the near one is deepened. */
const BLOCKS = 5, STEP = 0.035, NEAR = 0.05
/** The bokashi at the horizon: its depth (share of the band) and strength. */
const WIPE = 0.4, WIPE_STRENGTH = 0.85
/** The light path's rows: the px between them far and near. */
const ROW = [1, 4.4] as const
/** The wave crests' rows: the px between them far and near; a crest's length far and near (px); their strength. */
const CREST_ROW = [1.5, 5.5] as const, CREST = [6, 30] as const, MARKS = 0.85
/** The clouds' block on the far water: its strength of their cover. */
const CLOUDS = 0.5
/** How far a whole deck's grey takes the sea (of the cover, cubed: scattered cloud barely). */
const OVERCAST = 0.95

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
/** A deck's grey as the sea mirrors it: silver, most of its colour gone. */
const silver = (rgb: RGB): RGB => { const l = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]; return mix(rgb, [l, l, l], 0.7).map((v) => Math.min(1, v * 1.05)) as unknown as RGB }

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
  const deck = s.mirror ? OVERCAST * s.mirror.cover ** 3 : 0, grey = s.mirror ? silver(skied(s.mirror.rgb)) : sky
  const stops = s.stops.map(([u, rgb]): [number, RGB] => [u, mix(rgb, valued(grey, -0.04 * u), deck * (1 - 0.2 * u))])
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
  layRainDimples(ctx, { left, right, top: s.top, bottom: s.bottom }, s.mirror?.rain ?? 0, t, mix(skied(s.light), [1, 1, 1], 0.2), valued(s.dark, -0.07), hair * 1.1, 229)
  ctx.restore()
  // The horizon's key-line.
  const hz = s.horizon
  if (hz.x1 - hz.x0 > 1) {
    ctx.fillStyle = css(mix(skied(hz.rgb), [1, 1, 1], 0.4 * day), Math.min(0.95, hz.alpha * 2.4 * (1 - 0.5 * shine.night)))
    ctx.fillRect(hz.x0, hz.y - hair * 0.3, hz.x1 - hz.x0, hair * 1.5)
  }
  surf(ctx, s, hair, shine)
}

/**
 * The wave marks, as the carver cuts them (Hiroshige's and Hasui's seas): long thin crests in loose rows, each a low
 * swell that rises slowly, tips over and hooks down at its lee end, broken where the knife lifted; the dark ink's cut
 * under the crest, the light's riding a step above on fewer of them. The rows come in sets, as a swell does: a few rows of
 * long, high, curled crests, then calmer rows of short low ones; along a row the crests bunch and part. Each is cut its own:
 * long or short, low or high, curled or barely hooked. Near, on the set's crests, the knife leaves a white cap of foam on
 * the hook. The crests shorten, thin and close up toward the horizon.
 */
function marks(ctx: Ctx2D, s: SeaDesc, left: number, right: number, deep: number, hair: number, t: number, day: number): void {
  const shift = 0.4 * (s.drift ?? 0) * Math.sin(2 * Math.PI * t), foam: { pts: P[]; w: number; seed: number }[] = []
  for (const [rgb, by, share, seed] of [[valued(s.dark, -0.07), 0, 0.72, 83], [mix(s.light, [1, 1, 1], 0.45 * day), -0.38, 0.45, 89]] as const) {
    const r = rng(seed), dark = by === 0
    ctx.beginPath()
    for (let y = s.top + CREST_ROW[0], n = 0; y < s.bottom + 2; n++) {
      const u = clamp01((y - s.top) / deep), long = CREST[0] + (CREST[1] - CREST[0]) * u ** 1.3
      const gap = CREST_ROW[0] + (CREST_ROW[1] - CREST_ROW[0]) * u ** 1.5, thick = hair * (0.45 + 1.05 * u), rise = 0.15 + 1.7 * u ** 1.4
      // The set this row is in: 1 on its crest rows, 0 in the calm between.
      const set = Math.max(0, Math.cos((2 * Math.PI * (n + SET.phase)) / SET.rows)) ** SET.sharp, swell = Math.min(1, SET.calm + SET.near * u + (1 - SET.calm) * set)
      for (let x = left - long * (0.3 + 0.7 * r()) + shift + (n % 2) * long * 0.5; x < right + long;) {
        const w = long * (0.3 + 1.5 * r() ** 1.5) * (0.6 + 0.6 * swell), curl = r()
        const go = r() < share * (0.7 + 0.3 * u) * (0.7 + 0.3 * swell)
        const at = y + by * gap + 0.6 * gap * Math.sin(x * 0.021 + n * 1.3), high = rise * (0.45 + 1.1 * r()) * (0.6 + 0.6 * swell)
        if (go) crestCut(ctx, x, at, w, high, thick * (0.8 + 0.4 * swell), n * 31 + Math.round(x), r, curl)
        // The foam on a set's near crest: a white cut along its top where it tips over.
        if (go && dark && u > FOAM.from && set > FOAM.set && curl > 1 - FOAM.share && w > 10) {
          foam.push({ pts: SWELL.slice(3, 9).map(([a, b]): P => [x + a * w, at + b * high - thick * 0.9]), w: thick * FOAM.thick, seed: n * 7 + Math.round(x) })
        }
        x += w * (0.7 + 1.8 * r() ** 2)
      }
      y += gap * (0.85 + 0.3 * r())
    }
    ctx.fillStyle = css(rgb, MARKS * (0.55 + 0.45 * day))
    ctx.fill()
  }
  ctx.beginPath()
  for (const cap of foam) carve(ctx, cap.pts, cap.w, cap.seed, 0.9)
  ctx.fillStyle = css(mix(s.shore, [1, 1, 1], 0.8), FOAM.alpha * (0.35 + 0.65 * day))
  ctx.fill()
}

/** The swell's sets: the rows from one to the next and where the first falls, how sharp a set's crest rows are, and what the calm keeps of a crest, and the more the nearer. */
const SET = { rows: 4.6, phase: 1.3, sharp: 1.5, calm: 0.5, near: 0.3 } as const
/** The foam caps: the nearness (of the band) they come in from, the set's strength they need, the share of crests (the most
 *  curled), their width against the crest's, their strength. */
const FOAM = { from: 0.3, set: 0.4, share: 0.45, thick: 1.6, alpha: 0.9 } as const

/** A crest's line from its windward foot to its hooked lee end, as shares of its length and of its rise (up is −). */
const SWELL: readonly P[] = [[0, 0], [0.18, -0.12], [0.36, -0.32], [0.54, -0.58], [0.7, -0.84], [0.8, -0.98], [0.88, -0.98], [0.94, -0.78], [0.97, -0.5], [0.96, -0.3]]

/** One carved crest, `w` long and `rise` high, broken once or twice where the knife lifted; `curl` (0 … 1) how far its hook goes down. */
function crestCut(ctx: Ctx2D, x: number, y: number, w: number, rise: number, thick: number, seed: number, r: () => number, curl = 1): void {
  const pts = SWELL.map(([a, b]): P => [x + a * w, y + b * rise])
  // The hook is cut only on the longer, nearer crests, as far down as it curls; the far ones are a bare low swell.
  const end = w > 10 ? 7 + Math.round(3 * curl) : 7
  const cut = r() < 0.55 ? 2 + Math.floor(r() * 3) : -1
  if (cut < 0) return carve(ctx, pts.slice(0, end), thick, seed, 0.8)
  carve(ctx, pts.slice(0, cut + 1), thick, seed, 0.8)
  carve(ctx, pts.slice(cut + 1, end), thick, seed + 1, 0.8)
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
  // The wind's surf: a calm sea's wash a fine line and few lobes, a gale's a bold line and many.
  const surf = s.surf ?? 1
  if (at.length < 2) return
  ctx.beginPath()
  ctx.moveTo(at[0].x, at[0].y)
  for (const p of at) ctx.lineTo(p.x + p.nx * 0.3, p.y + p.ny * 0.3)
  ctx.strokeStyle = css(foam, (0.55 + 0.4 * surf) * light)
  ctx.lineWidth = hair * (1 + 0.6 * surf)
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.beginPath()
  for (let i = 0; i < at.length; i += 3) {
    const p = at[i], out = 1.2 + 2.2 * p.near
    if (Math.sin(i * 0.9 + p.x * 0.07) < 0.9 - 1.8 * surf) continue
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
