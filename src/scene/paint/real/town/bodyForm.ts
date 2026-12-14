import type { BuildingFaces, FaceTones } from '../../../model/buildingLight'
import type { RGB, Shine, Tones } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'
import type { Alley } from './alleys'

/*
 * The form of a built body in the real hand, at a few px: what separates one plastered box from the next where their
 * fronts share a normal and, after sunset, one sky. One light (the true sun's side, `Shine.faces.across`); each box its
 * own plaster (a seeded albedo, every face of it scaled alike, so it holds by day and by night); the street between two
 * bodies in shade on the far one beside the near one's edges (occlusion, never an outline); the parapet catching the
 * open sky; the foot losing sky and bounce down to the street, on a short plinth that runs into the ground (a hill
 * village's terrace wall), so no body hovers over a slope. Geometry never depends on the light: only colours and
 * alphas move with it. Screen px. Pure: randomness only from the body's seed.
 */

/** How far (± share) one body's plaster departs from the receiver's; in a stone town, its stone's own. */
const ALBEDO = .1, STONE_ALBEDO = .18
/**
 * A stone town's walls (Jerusalem limestone, the Judean hills' and the Dead Sea's villages): the receiver's grey plaster
 * turned to the limestone's albedo, channel by channel (`LIME`, a luminance of 1: red over green over blue), so the stone
 * takes the light on it (warm in the sun, cooler in the sky's shade, grey at dusk) and keeps its value; each body a
 * quarry's own hue about it (some honey, some grey).
 */
const LIME_HUE: RGB = [1.09, 1.0, .82], QUARRY: RGB = [.04, 0, -.07]
const LIME = LIME_HUE.map((c) => c / (.2126 * LIME_HUE[0] + .7152 * LIME_HUE[1] + .0722 * LIME_HUE[2])) as unknown as RGB
/** How far a glass front is drawn to its own grey by day (it mirrors a pale sky and the town, not a blue). */
const GLASS_GREY = .55
/** The street's shade on what stands behind a body: its depth under the sky, and more as the sun rakes along it and
 *  the bodies throw their shadows on their neighbours behind them (the one beside a body's edge, `town/alleys`). */
const ALLEY_SKY = .3, ALLEY_SUN = .26
/** The front's own turn away from the sun: the share of the width (at most, px) that darkens, and how much. */
const TURN = .4, TURN_MAX = 1.6, TURN_DEPTH = .1
/** Where the eave's shadow begins under the tile line (px, the tiles keep their own lower edge), and its depth: the
 *  overhang's own dark line (`EAVE_LINE`, px, at least a device px), then its softer shade down the wall. */
const EAVE_GAP = .05, EAVE = .52, EAVE_LINE = .45, EAVE_SOFT = .2, EAVE_FINE = .26
/** The parapet's sky-lit line (px) and its strength. */
const PARAPET = .4, PARAPET_SKY = .5
/** Under the parapet, its coping's drip shadow: a painter's one dark line (px, at least a device px) that parts the roof
 *  from the wall below it at any size, and its depth (in the sky's shade it is the cap's own shadow; in the sun, sharper). */
const LIP = .4, LIP_DEPTH = .34, LIP_SUN = .14
/**
 * A body against the sun (the light behind the town, `Shine.faces.rim`): its roof line catches the light the front does
 * not (a contre-jour town's bright outline), at most this much over the parapet's sky line.
 */
const RIM_ALPHA = .75
/** The street at the foot: the height (px, at most, and a share of the wall) that darkens, and how deep. */
const FOOT = 2.2, FOOT_SHARE = .3, FOOT_DEPTH = .32
/** The plinth under a body: its depth (px) against the body's width, at most, and its cover where it leaves the wall. */
const PLINTH = .22, PLINTH_MAX = 1.1, PLINTH_DEPTH = .9
/** The contact line at a body's foot: its height (px, at least a device px), its cover, and how much darker than the plinth. */
const CONTACT_H = .4, CONTACT = .55, CONTACT_DARK = .3

/**
 * A flat roof's cap: how far it goes from the wall's tone to the sky-lit top's, and at most how much brighter than the
 * lit wall it stands. A pale roof slab under a high sun takes the whole beam and sky a wall takes a slant share of: with
 * the sun behind the town (its fronts in the sky's shade) its caps are among the brightest things in the view, as in a
 * photograph of a village on a slope (they were held at 1.3 of the lit wall, under the sunlit ground beside them); still
 * held under 1.7 of it, so a city's many caps do not stripe it.
 */
const CAP_TOP = .8, CAP_OVER_WALL = 1.7
/** Under a sky without the sun (dusk, an overcast), the roofs take the open sky the walls see half of: the cap goes this
 *  much further to the sky-lit top, and may stand this much more over the walls, so the town's roofs part from its fronts. */
const CAP_SKY = .4, CAP_SKY_OVER = .9

/** A body's own plaster: −1…1 from its seed (its own draw, so the window grid's draws stay its own). */
export const albedoOf = (seed: number) => rng(seed * 31 + 7)() * 2 - 1

const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k]

const lum = (c: RGB) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2]

/** What a body's walls are, beyond the receiver's: the town's stone (0–1), the body's quarry (−1…1), a glass front by day (0–1). */
export interface Walls { stone: number; quarry: number; glass: number }
const PLAIN: Walls = { stone: 0, quarry: 0, glass: 0 }

/**
 * The receiver's faces in this body's own plaster: every face scaled alike (an albedo, not a light). Its clay keeps the
 * receiver's own value: the eave's shadow parts roof from wall (`frontForm`). In a stone town its walls are the stone's
 * (`Walls`); a glass front by day its own grey. Its roof keeps the receiver's colour.
 */
export function ownPlaster(f: BuildingFaces, own: number, walls: Walls = PLAIN): BuildingFaces {
  const k = 1 + (ALBEDO + (STONE_ALBEDO - ALBEDO) * walls.stone) * own
  const tint = [0, 1, 2].map((c) => k * (1 + walls.stone * (LIME[c] - 1 + walls.quarry * QUARRY[c])))
  const wall = (c: RGB): RGB => {
    const y = lum(c), grey = walls.glass ? mix(c, [y, y, y], GLASS_GREY * walls.glass) : c
    return [grey[0] * tint[0], grey[1] * tint[1], grey[2] * tint[2]]
  }
  const face = (t: FaceTones): FaceTones => ({ wall: wall(t.wall), foot: wall(t.foot), eave: wall(t.eave) })
  const front = face(f.front), shared = f.left === f.front
  return { ...f, front, left: shared ? front : face(f.left), right: shared ? front : face(f.right),
    unresolved: wall(f.unresolved), top: scale(f.top, k) }
}

/** How far a low sun's direct light dulls the clay toward its own grey (a raking light shows a roof's dust, not its red). */
const CLAY_DULL = .45

/** The body's clay under a low sun: its tiles' red dulled by the direct light that rakes them. */
export function dulledClay(f: BuildingFaces, s: Pick<Shine, 'direct' | 'faces'>): BuildingFaces {
  const k = CLAY_DULL * s.direct * Math.min(1, Math.max(0, (.5 - s.faces.top) / .4))
  if (!f.tile || k <= 0) return f
  const dull = (c: RGB): RGB => mix(c, [lum(c), lum(c), lum(c)], k)
  return { ...f, tile: [dull(f.tile[0]), dull(f.tile[1]), dull(f.tile[2])], ...(f.tileBase ? { tileBase: dull(f.tileBase) } : {}) }
}

/** A body's own quarry (−1…1), a draw of its own seed apart from its plaster's. */
export const quarryOf = (seed: number) => rng(seed * 53 + 11)() * 2 - 1

/** The roofs' open sky over the sun (0–1): none with the sun on the town, all of it at dusk, by night or under an overcast. */
export const skyShare = (s: Pick<Shine, 'faces'>) => 1 - Math.min(1, s.faces.top * 2.5)

/**
 * The flat roof's cap seen from a little above: the sky-lit plane, held near the lit wall so the caps do not stripe the
 * town as its brightest marks.
 */
export function capTone(f: BuildingFaces, sky = 0): RGB {
  const wall = f.front.wall, top = mix(f.unresolved, f.top, .75 + .25 * sky)
  // Held under the body's brightest wall, not its front: with the sun behind a town its sunlit roofs are its bright line.
  const bright = Math.max(lum(wall), lum(f.left.wall), lum(f.right.wall))
  const held = mix(wall, top, CAP_TOP + CAP_SKY * sky), over = lum(held) / Math.max(1e-3, bright * (CAP_OVER_WALL + CAP_SKY_OVER * sky))
  return over > 1 ? scale(held, 1 / over) : held
}

/**
 * The street's shade on the bodies standing behind this one, just outside its two edges (`town/alleys`): the street's
 * sky shade, deeper as the sun rakes along it.
 */
/** One body after another takes its tier's few shades: each made once while it repeats (a fill style is parsed per set). */
const styles = new Map<RGB, Map<number, string>>()
function shadeOf(c: RGB, alpha: number) {
  let byAlpha = styles.get(c)
  if (!byAlpha) {
    if (styles.size > 64) styles.clear()
    styles.set(c, byAlpha = new Map())
  }
  let style = byAlpha.get(alpha)
  if (style === undefined) {
    if (byAlpha.size > 16) byAlpha.clear()
    byAlpha.set(alpha, style = css(c, alpha))
  }
  return style
}

export function alleyShade(ctx: Ctx2D, rects: Alley | undefined,
  t: Pick<Tones, 'deep'>, s: Shine) {
  if (!rects) return
  const across = Math.abs(s.faces.across) * Math.min(1, s.direct * 4)
  ctx.fillStyle = shadeOf(t.deep, ALLEY_SKY * (1 - .6 * s.night) + ALLEY_SUN * across)
  if (rects.length === 1) {
    const [x, y, w, h] = rects[0]
    ctx.fillRect(x, y, w, h)
    return
  }
  // The strips in one fill: they lie a body's width apart (left, right) or one under another on the same side, never
  // overlapping (`town/alleys` merges a side's spans).
  ctx.beginPath()
  for (const [x, y, w, h] of rects) ctx.rect(x, y, w, h)
  ctx.fill()
}

/**
 * The front's form over its faces: the far side from the sun turning away, the parapet's sky line. `detail` fades it
 * with the facade's own resolution (an unresolved block takes neither); `roofed` (a tile roof's eave over it) drops the
 * parapet for the eave's shadow; `cap` (px) the flat roof's seen depth, under which its coping throws its line.
 */
export function frontForm(ctx: Ctx2D, x: number, top: number, w: number, foot: number, f: BuildingFaces,
  t: Pick<Tones, 'deep' | 'rim'>, s: Shine, detail: number, roofed: boolean, turn = true, scale = 0, cap = 0) {
  if (!detail) return
  const h = foot - top, band = Math.min(TURN_MAX, w * TURN)
  // A body drawn with its own return (`town/facets`) turns from the light by it: no band.
  if (turn) {
    const across = s.faces.across * Math.min(1, s.direct * 4)
    ctx.fillStyle = css(t.deep, TURN_DEPTH * detail * Math.max(0, across))
    ctx.fillRect(x, top, band, h)
    ctx.fillStyle = css(t.deep, TURN_DEPTH * detail * Math.max(0, -across))
    ctx.fillRect(x + w - band, top, band, h)
  }
  if (roofed) {
    // The eave's shadow on the wall under the tiles: the overhang's crisp dark line, then its softer shade.
    // Under a device px of its own (dpr 1) the line would grey its whole row: the soft shade alone, as it was.
    const k = Math.max(.4, detail) * (1 - .5 * s.night), line = Math.min(EAVE_LINE, h * .3)
    if (line * scale >= .9) {
      ctx.fillStyle = css(t.deep, EAVE * k)
      crispRect(ctx, x, top + EAVE_GAP, w, line, scale)
      ctx.fillStyle = css(t.deep, EAVE_SOFT * k)
      ctx.fillRect(x, top + EAVE_GAP + line, w, Math.min(.5, h * .25))
    } else {
      ctx.fillStyle = css(t.deep, EAVE_FINE * k)
      ctx.fillRect(x, top + .2, w, Math.min(.36, h * .3))
    }
  } else {
    // The parapet's sky line, and against the sun its rim: the sun behind the town lights the roof line the front does not
    // see (no edge on the sun's side: that is its return's, lit already, `town/facets`). One fill.
    const rim = RIM_ALPHA * s.faces.rim * Math.min(1, s.direct * 4) * (1 - s.night)
    const sky = PARAPET_SKY * (1 - .4 * s.night), alpha = sky + (1 - sky) * rim
    const tone = mix(mix(f.top, f.front.wall, .3 * (1 - skyShare(s))), t.rim, alpha > 0 ? (1 - sky) * rim / alpha : 0)
    const par = Math.min(PARAPET, h * .25)
    ctx.fillStyle = css(tone, alpha * detail)
    ctx.fillRect(x, top, w, par)
    // The coping's drip shadow under it, on the wall under the cap (`cap`: the roof's seen depth, px).
    if (h > 1.4 && cap + LIP < h * .5) {
      const sun = Math.max(0, s.faces.front) * Math.min(1, s.direct * 4)
      ctx.fillStyle = css(t.deep, (LIP_DEPTH + LIP_SUN * sun) * detail * (1 - .5 * s.night))
      crispRect(ctx, x, top + Math.max(par, cap), w, Math.min(LIP, h * .2), scale, 'drop')
    }
  }
}

/**
 * Where a body meets the ground, in one fill: the street's shade up its foot (lost sky and bounce), then the plinth it
 * stands on, its own wall darkened, running down into the ground (a hill village's terrace wall), so no body hovers.
 * `ground`: the dark of the ground it stands on (its shadowed ground's contact), else the town's deep shade.
 */
export function seat(ctx: Ctx2D, x: number, foot: number, w: number, h: number, f: BuildingFaces, t: Pick<Tones, 'deep'>, detail: number,
  ground?: RGB, scale = 0) {
  const up = Math.min(FOOT, h * FOOT_SHARE), down = Math.min(PLINTH_MAX, PLINTH * w + .2, .6 * h)
  const stone = mix(f.front.foot, ground ?? t.deep, .35), at = up / (up + down)
  const g = ctx.createLinearGradient(0, foot - up, 0, foot + down)
  g.addColorStop(0, css(stone, 0))
  g.addColorStop(at, css(stone, FOOT_DEPTH * (.5 + .5 * detail)))
  g.addColorStop(at, css(stone, PLINTH_DEPTH))
  g.addColorStop(1, css(stone, 0))
  ctx.fillStyle = g
  ctx.fillRect(x - .1, foot - up, w + .2, up + down)
  // The contact itself: one crisp dark line where the wall meets its ground (no sky reaches that corner), a painter's
  // last stroke under a house.
  if (scale && detail > 0) {
    ctx.fillStyle = css(mix(stone, [0, 0, 0], CONTACT_DARK), CONTACT * detail)
    crispRect(ctx, x - .1, foot - CONTACT_H, w + .2, CONTACT_H, scale, 'drop')
  }
}

/**
 * A painter's mark at the device's own resolution: a span (px) snapped to the device grid (`scale` device px a px), at
 * least one device px, so a window speck or an eave line is one crisp dot of colour, not an antialiased smear over two.
 * Below `least` device px of its own it keeps its fraction (a speck that small would be a whole px too heavy: dpr 1).
 */
export function snap(a: number, len: number, scale: number, least = .9): [number, number] {
  if (!scale || len * scale < least) return [a, len]
  const a0 = Math.round(a * scale), n = Math.max(1, Math.round(len * scale))
  return [a0 / scale, n / scale]
}

/** A crisp mark (`snap`); `fine`: what it does under a device px of its own: kept as its fraction, or left out (a line that
 *  thin would only grey its whole pixel row: at dpr 1 a house's foot is a third of its wall). */
export function crispRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, scale: number, fine: 'keep' | 'drop' = 'keep') {
  if (fine === 'drop' && (!scale || h * scale < .9)) return
  const [sx, sw] = snap(x, w, scale), [sy, sh] = snap(y, h, scale)
  ctx.fillRect(sx, sy, sw, sh)
}
