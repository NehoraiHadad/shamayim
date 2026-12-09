import { smoothstep } from '../../../domain/smoothstep'
import { labOf, rgbOfLab } from '../../model/tone'
import type { RGB, Shine, Tones } from '../../model/types'
import { mix } from '../shared/base/hand'
import { KEY_STEP, type Tier } from './kit/lines'
import type { SkyForm } from './outsideOwn'
import { facesOf } from './outsideLight'

/*
 * The drawn town's light: two clear faces for every body, its front and the one side it shows, and its roof, each
 * one flat value from the model's own shares (the print's colour blocks; no value runs across a face, so no body turns
 * into a drum). An illustration never lets its two sides come out alike: where the direct light gives them little
 * difference (a high, hidden or facing sun), the brighter sky's side does, continuously, so the lit side turns with the
 * light and never jumps. Pure.
 */

/** How fast the side saturates with the light's lean; its least share with the sun out and under an even sky. */
const TURN = 2.6, LEAST = 0.55, LEAST_EVEN = 0.4
/** How far a side from the light goes to the shade, and to the deep; what the direct light adds. */
const SHADED = 0.55, SHADED_SUN = 0.3, DEEP = 0.35
/** The lit face's turn from its plaster to the light. */
const FRONT = 0.9
/** A roof's light with the sky alone, and with the light from above. */
const ROOF_SKY = 0.4, ROOF_SUN = 0.6

export interface TownLight {
  left: number; right: number; front: number; top: number; rim: number; on: number; glint: number; night: number
  /** The sky's warm sun side with no sun on the town (`Shine.glow`): its side (+1 right), its strength, its tint. */
  warm?: { right: boolean; k: number; tint: readonly [number, number, number] }
  /** By night, the moon's light on the town (its direct share in the dark, 0 with no moon up). */
  moon?: number
}

/** How much of the glow's lean a town takes as its warm side (with no direct light), and the least that shows. */
const WARM_TURN = 1.6, WARM_LEAST = 0.12
/** The least moonlight on a night town for the side turned to the moon to show its silver step (`MOONLIT`). */
const MOON_LEAST = 0.15

export function townLight(s: Shine, form: SkyForm): TownLight {
  const f = facesOf(s), day = 1 - s.night
  const lean = Math.tanh(TURN * (s.faces.across * f.on + (f.right - f.left) - form.side * form.strength * (1 - f.on)))
  const least = (LEAST_EVEN + (LEAST - LEAST_EVEN) * f.on) * (0.35 + 0.65 * day)
  // The sky's warm half about a low or set sun, on the walls turned to it, where the sun itself is not on them.
  const g = s.glow, warmK = g ? Math.min(1, WARM_TURN * g.k * Math.abs(g.across)) * (1 - f.on) * day : 0
  return { left: Math.max(f.left, least * Math.max(0, -lean)), right: Math.max(f.right, least * Math.max(0, lean)),
    front: f.front, top: Math.min(1, ROOF_SKY + ROOF_SUN * f.top), rim: f.rim, on: f.on, glint: f.glint * day, night: s.night,
    ...(g && warmK > WARM_LEAST ? { warm: { right: g.across > 0, k: warmK, tint: g.tint } } : {}),
    ...(s.night * f.on > MOON_LEAST && Math.abs(f.right - f.left) > 0.02 ? { moon: s.night * f.on } : {}) }
}

/** A body's plaster: its own stone (0…1). */
export const plasterOf = (t: Tones, stone: number): RGB => mix(mix(t.wall, t.shade, 0.35 * (1 - stone)), t.stone, 1.1 * stone)

/** The side a body shows against its width, at least and as it turns to the light, and at most (px); a lit side shown
 *  against the light, against the width: never more than about a third of the front, so the front stays the body's face. */
const SIDE = 0.17, SIDE_LIT = 0.08, SIDE_MAX = 3.2, SHOWN_LIT = 0.25, SHOWN_LIT_MAX = 4
/** The least step of value (Oklab L) between a body's two faces by day, in any air. */
const FACE_GAP = 0.075
/** The least step of value between a body's two faces under the sun: the print never lets them come out alike. */
const GAP = 0.4
/** How much of its sunlit step a body keeps under an even sky (overcast, rain, dusk): its faces close toward the plaster. */
const EVEN = 0.4
/** The lit face's least value under the sun, and how fast it takes the light: a lit wall reads as paper, never grey. */
const LIT_LEAST = 0.72, LIT_TURN = 1.6
/** The shade face's value under no light, how far its own light lifts it, and how far the direct light sinks it (a face
 *  turned from the sun is in the shade the sun makes, darker against the lit ground than under an even sky). */
const SHADE_LEAST = 0.52, SHADE_TURN = 0.35, SHADE_SUN = 0.2
/** The plaster's place on the faces' scale with no direct light (dusk, an even sky): a dull wall is the plaster gone a
 *  share of the way to its own shade, as the model's wall under a dull sky returns about what the ground does. */
const DULL_FACE = 0.35
/** The share of that sink a dull day keeps (overcast, rain, dusk): the masonry keeps the paper's value by day, only the
 *  night takes it down in full. */
const DULL_DAY = 0.25
/** A face's own direct light under which it is in its shade, and over which it is lit in full: a front turned from the sun
 *  (the sun in the view, behind the town) is printed at the shade value, never as sunlit paper. */
const FACE_SHADE = 0.05, FACE_LIT = 0.2
/** Against the light: a flat roof's slab goes this far to the light; the front's light under which the edge toward the
 *  sun takes a lit rim. */
const SLAB_LIT = 0.85, BACKLIT = 0.15
/** The paper's value a lit rim and a lit slab take at least against the light: the backlight is shown by them. */
const PAPER_LIT = 0.9
/**
 * By day, a face in the sun's shade (a front against the light, a side away from it) as the print keeps it: its stone's
 * own hue and chroma (the plaster a share toward its lit cream), at a step of value over the lit ground (front, side), with
 * a warm bounce from that ground: its share of the ground's hue and the warmth it adds (Oklab a, b).
 */
const SHADED_STONE = { cream: 0.35, front: 0.06, side: 0.0, ground: 0.25, warmA: 0.004, warmB: 0.014 } as const
/** By day: a lit side's least step over its front (paper against stone in shade); each body's own step of value either
 *  way from its seeded stone, so bodies with no lit side still stand apart from their neighbours; a small body's slab
 *  over its front. */
const DAY = { litSide: 0.15, apart: 0.04, smallSlab: 0.08 } as const

/**
 * The warm side as the print cuts it (dusk, dawn: `TownLight.warm`): its block one ink step off the anchored wall, lighter
 * by `by` and turned toward the glow's hue (Oklab a, b, scaled by the glow's tint), at the warm side's strength; the front
 * stays the cool block it was.
 */
const WARM = { by: 0.07, a: 0.05, b: 0.07 } as const
/** A moonlit night's side turned to the moon: a step over the front, a hair cooler (the night eye's silver). */
const MOONLIT = { by: 0.08, b: -0.012 } as const

/** Against the light: the front's light under this, and a side's this much over it. */
const AGAINST = 0.1, OVER = 0.35

/**
 * The one side a body shows, beside its front. The front is the lit face and the side away from the light shows in
 * shade, as an illustrator sets a street up; only against the light (the front dark, a side well lit) does the lit side
 * show, the front then its shade. The whole town shows the same
 * side, as the light is one.
 */
export function sideOf(l: TownLight): { right: boolean; k: number; lit: boolean } {
  // With the sun low or set to a side and none of it on the town, the side turned to its warm sky shows (`WARM`).
  if (l.warm) return { right: l.warm.right, k: l[l.warm.right ? 'right' : 'left'], lit: false }
  // By a moonlit night, the side turned to the moon (`MOONLIT`).
  if (l.moon) { const right = l.right > l.left; return { right, k: l[right ? 'right' : 'left'], lit: false } }
  const bright = l.left > l.right ? 'left' : 'right', dim = bright === 'left' ? 'right' : 'left'
  const lit = l.front < AGAINST && l[bright] > l.front + OVER
  const show = lit ? bright : dim
  return { right: show === 'right', k: l[show], lit }
}

/** The width (px) of the side a body `w` wide shows. */
export const sideWidth = (l: TownLight, w: number) => {
  const { k, lit } = sideOf(l)
  return lit ? Math.min(SHOWN_LIT_MAX, w * SHOWN_LIT) : Math.min(SIDE_MAX, w * (SIDE + SIDE_LIT * k))
}

/**
 * The ground the town stands on (`light/meet`): its ink and how far the town is anchored to it (1 with no direct light by
 * day, none in the sun or by night).
 */
export interface Anchor {
  ground: RGB; k: number
  /** The air over the town (its tier's mist): in a dull light the masonry keeps the paper's place between its ground and
   *  this air, so a town under an even sky or at dusk is a light print on its ground, never a dark slab against its sky. */
  air?: RGB
  /** How much of a full day's light the town stands in (direct light high, no night): its faces in the sun's shade keep
   *  their stone's colour, a warm step over the lit ground, never mud. */
  day?: number
  /** The share of the place's lying snow on its roofs (the model's): the roofs printed in the snow's white, the walls a
   *  clear step of value under it. */
  snow?: number
}

/**
 * A body's colour blocks: front, its one side, the roof seen from the front and its hip, the key's and the joins' ink;
 * against the light, the lit rim on the edge toward the sun; `tint` anchors any other block of the body to its ground as
 * its faces are (`by` its step of value from the ground's, `hue` how much of the ground's hue it takes).
 */
export interface Planes {
  front: RGB; side: RGB; right: boolean; roof: RGB; ink: RGB; joint: RGB
  /** Under lying snow: a roof's planes in the snow's white (lit and away), and its share. */
  snow?: { lit: RGB; shade: RGB; k: number }
  /** By day against the light, the roof's slab of a body too small to carry the paper-light one: a step over its front. */
  smallRoof: RGB
  rim: { rgb: RGB; right: boolean } | null
  tint: (rgb: RGB, by: number, hue?: number) => RGB
}

/** A face's step of value from its ground in a dull light: the front a hair over it, the side a step under, a flat roof's
 *  slab the sky's light on it; how much of the ground's hue they take. */
export const ANCHOR = { front: 0.02, side: -0.09, slab: 0.04, hue: 0.65 } as const

/** The blocks of a body of this plaster and stone: one value each, the lit one its stone in the light, the other its shade. */
export function planesOf(t: Tones, l: TownLight, plaster: RGB, stone: number, tier: Tier = 'far', anchor?: Anchor): Planes {
  const lit = mix(t.lit, t.stoneLit, 0.35 + 0.5 * stone)
  const dark = mix(mix(plaster, t.shade, SHADED + SHADED_SUN * l.on), t.deep, DEEP)
  const { right, k, lit: sideLit } = sideOf(l)
  const hi = Math.max(l.left, l.right, l.front), lo = Math.min(k, l.front)
  // The faces' values: 0 the shade's dark, 0.5 the plaster, 1 the light. Only the direct light lifts a face over its
  // plaster; with none (dusk, an even sky) the lit face sinks below it and the shade face further, a step apart.
  const sun = EVEN + (1 - EVEN) * l.on, gap = GAP * sun, direct = l.on * (1 - l.night)
  const mid = 0.5 - DULL_FACE * (1 - direct) * (DULL_DAY + (1 - DULL_DAY) * l.night)
  const up = (light: number) => mid + (LIT_LEAST - 0.5 + (1 - LIT_LEAST) * Math.min(1, LIT_TURN * light)) * direct
  // The lit face takes its own light in the sun, the sky's brighter side under an even one.
  const litUp = up(sideLit ? k : l.front * direct + hi * (1 - direct))
  const down = Math.max(0, Math.min(litUp - gap, (SHADE_LEAST * (0.8 + 0.2 * l.on) * (1 - SHADE_SUN * direct) + SHADE_TURN * lo) * (mid * 2)))
  // A front turned from the sun is in its shade, whatever the sky does behind it.
  const frontLit = sideLit ? 0 : Math.max(1 - direct, smoothstep(FACE_SHADE, FACE_LIT, l.front))
  const front = down + (litUp - down) * frontLit
  const side = sideLit ? litUp : Math.max(0, Math.min(down, front - gap * 0.5))
  const face = (v: number) => v >= 0.5 ? mix(plaster, lit, (v - 0.5) * 2 * FRONT) : mix(dark, plaster, v * 2)
  const backlit = direct * (1 - smoothstep(0, BACKLIT, l.front))
  const paper = atLeast(lit, PAPER_LIT)
  const roof = mix(mix(mix(plaster, t.rim, 0.5), mix(lit, t.rim, 0.25), l.top), paper, SLAB_LIT * backlit * l.top)
  const tint = anchorOf(anchor)
  // A face in the sun's shade takes the lit ground's colour back into it (its bounce): warm on a warm ground, never the
  // sky's blue alone. By day it keeps its stone's colour, a warm step over the ground.
  const day = anchor?.day ?? 0, stoneShade = mix(plaster, lit, SHADED_STONE.cream)
  const bounced = (v: number, by: number) => {
    if (!anchor || v >= 0.5) return face(v)
    const dull = hued(face(v), anchor.ground, BOUNCE * direct * (1 - v * 2))
    return day > 0 ? mix(dull, shadedStone(stoneShade, anchor.ground, by + DAY.apart * (2 * stone - 1)), day) : dull
  }
  const planes = snowed({ front: tint(bounced(front, SHADED_STONE.front), ANCHOR.front), side: tint(bounced(side, SHADED_STONE.side), ANCHOR.side), right,
    roof: tint(roof, ANCHOR.slab) }, plaster, t, anchor)
  // The print never lets its two faces come out alike, whatever the air has taken from the model's tones (a town into
  // the sun's glare, its tones all but its air's): the shaded face stands at least a step under the lit one.
  const apart = FACE_GAP * (1 - l.night), fl = labOf(planes.front).l, sl = labOf(planes.side).l
  if (sl > fl) planes.front = atMost(planes.front, sl - apart)
  else planes.side = atMost(planes.side, fl - apart)
  if (l.warm) planes.side = warmed(planes.side, labOf(planes.front).l, l.warm)
  else if (l.moon) {
    const lab = labOf(planes.side), front = labOf(planes.front).l, k = Math.min(1, l.moon)
    planes.side = rgbOfLab({ l: lab.l + (Math.max(lab.l, front) + MOONLIT.by - lab.l) * k, a: lab.a, b: lab.b + MOONLIT.b * k })
  }
  // By day a lit side is paper against the front in shade: a clear step over it.
  const frontL = labOf(planes.front).l
  if (day > 0 && sideLit) planes.side = atLeast(planes.side, frontL + DAY.litSide * day)
  const smallRoof = day > 0 && backlit > 0 ? atMost(planes.roof, frontL + DAY.smallSlab) : planes.roof
  // The key: the body's faces a step down, the step as small as they are dark (as the land's key is its block's,
  // `kit/lines` KEY_STEP), so a dusk town is never a lattice of dark lines; a join, under half that.
  // Against the light, the edge toward the sun catches it: a rim of paper light on the front, where no lit side shows.
  const rim = backlit > 0.5 && !sideLit && Math.abs(l.left - l.right) > 0.02 ? { rgb: paper, right: l.right > l.left } : null
  // By day the key is cut from the darker face, so the massing reads in the light; at dusk from the faces' middle.
  // By day the key is cut from the darker face at the full step, so the massing reads as boxes; the step scales with the
  // face's value only as the daylight falls.
  const darker = labOf(planes.front).l < labOf(planes.side).l ? planes.front : planes.side
  const body = mix(mix(planes.front, planes.side, 0.5), darker, day)
  return { ...planes, smallRoof, ink: keyStep(body, KEY_STEP[tier], day), joint: keyStep(body, KEY_STEP[tier] * 0.45, day), rim, tint }
}

/**
 * A snowy town as the print cuts it: the snow on its roofs and slabs the lightest block of the place, the model's snowy
 * roof (`illustratedTones`) a step lighter, never pulled down to its ground's ink as a dull light's blocks are; its walls a
 * clear step under that snow, their stone's warmth half kept (anchored to the ground, a dull light's walls came out of the
 * snow's value and read as ghosts of the town); the key cut from them is the darker for it. The steps (Oklab L) from the
 * roof's snow: on a roof facing the sky, on a roof's plane turned away, a front, a side; how much of its stone's hue a
 * wall keeps; and the least step a front and a side take under their own value (the air of a snowfall had lifted them to
 * the ground's).
 */
const SNOWED = { roof: 0.06, away: -0.04, front: -0.2, side: -0.3, stone: 0.6, frontDown: -0.09, sideDown: -0.13 } as const

function snowed<P extends { front: RGB; side: RGB; roof: RGB }>(planes: P, plaster: RGB, t: Tones, anchor?: Anchor): P & Pick<Planes, 'snow'> {
  const k = Math.min(1, anchor?.snow ?? 0)
  if (k <= 0) return planes
  const snow = labOf(t.roof), own = labOf(plaster)
  // The snow's own ink: the model's, all but hueless (a hair cool).
  const white = (by: number): RGB => rgbOfLab({ l: Math.min(0.97, snow.l + by), a: snow.a * 0.5, b: snow.b * 0.5 - 0.004 })
  const wall = (rgb: RGB, by: number, down: number): RGB => {
    const lab = labOf(rgb), l = Math.min(lab.l + down, snow.l + by)
    return rgbOfLab({ l: lab.l + (l - lab.l) * k, a: lab.a + (own.a - lab.a) * SNOWED.stone * k, b: lab.b + (own.b - lab.b) * SNOWED.stone * k })
  }
  return { ...planes, front: wall(planes.front, SNOWED.front, SNOWED.frontDown), side: wall(planes.side, SNOWED.side, SNOWED.sideDown), roof: mix(planes.roof, white(SNOWED.roof), k),
    snow: { lit: white(SNOWED.roof), shade: white(SNOWED.away), k } }
}

/**
 * The warm side's block: the anchored side's ink a step over the front (`front` its value), its hue turned toward the
 * glow's (the glow's tint read as an Oklab lean: its red over its blue warms `b`, over its green `a`).
 */
function warmed(rgb: RGB, front: number, { k, tint }: NonNullable<TownLight['warm']>): RGB {
  const lab = labOf(rgb), [r, g, b] = tint
  const da = WARM.a * Math.max(0, Math.min(1, (r - g) * 2)), db = WARM.b * Math.max(0, Math.min(1, (r - b) * 1.2))
  return rgbOfLab({ l: lab.l + (Math.max(lab.l, front) + WARM.by - lab.l) * k, a: lab.a + da * k, b: lab.b + db * k })
}

/** A colour at most this light (Oklab), its hue held. */
function atMost(rgb: RGB, l: number): RGB {
  const lab = labOf(rgb)
  return lab.l <= l ? rgb : rgbOfLab({ ...lab, l })
}

/** A colour at least this light (Oklab), its hue held. */
function atLeast(rgb: RGB, l: number): RGB {
  const lab = labOf(rgb)
  return lab.l >= l ? rgb : rgbOfLab({ ...lab, l })
}

/** A stone face in the day's shade: its own hue and chroma, a step `by` over its ground's value, warmed by that ground. */
function shadedStone(stone: RGB, ground: RGB, by: number): RGB {
  const s = labOf(stone), g = labOf(ground), k = SHADED_STONE.ground
  return rgbOfLab({ l: g.l + by,
    a: s.a + (g.a - s.a) * k + SHADED_STONE.warmA, b: s.b + (g.b - s.b) * k + SHADED_STONE.warmB })
}

/** How much of its ground's hue a face in the sun's shade takes back from it, at the shade's dark. */
const BOUNCE = 0.6

/** A colour's hue `k` of the way to another's, its value held. */
function hued(rgb: RGB, to: RGB, k: number): RGB {
  const lab = labOf(rgb), g = labOf(to)
  return rgbOfLab({ l: lab.l, a: lab.a + (g.a - lab.a) * k, b: lab.b + (g.b - lab.b) * k })
}

/** The value under which a key's step is made smaller, and its least share: no near-black line on a dusk block. */
const KEY_DIM = 0.6, KEY_DIMMEST = 0.4
/** By day the key is cut this much deeper than its tier's step: the faces in the day's shade are cream stone, a light
 *  block, and the massing reads only by a line that stands well under them (as the key did round grey shade). */
const KEY_DAY = 0.7

/** An ink a step of value from a block's, the step smaller on a dark block (as the land's `stepped`), its hue held. */
function keyStep(rgb: RGB, by: number, day = 0): RGB {
  const lab = labOf(rgb), scaled = Math.min(1, Math.max(KEY_DIMMEST, lab.l / KEY_DIM))
  return rgbOfLab({ ...lab, l: Math.max(0, lab.l + by * (scaled + (1 - scaled) * day) * (1 + KEY_DAY * day)) })
}

/**
 * How far up from its ground toward its air a dull light's faces stand (the masonry's paper kept, only its hue and ink
 * shifted), and how much of the hue they take is the air's rather than the ground's.
 */
export const LIFT = 0.48, AIR_HUE = 0.25

/**
 * A colour anchored to the ground by `a.k`: its value the ground's lifted `lift` of the way to its air (`LIFT`), and `by`;
 * its hue `hue` of the way to the ground's and air's.
 */
export function anchorOf(a: Anchor | undefined, lift = 1): Planes['tint'] {
  if (!a || a.k <= 0) return (rgb) => rgb
  const g = labOf(a.ground), air = a.air ? labOf(a.air) : g, k = Math.min(1, a.k)
  const l0 = g.l + (air.l - g.l) * LIFT * lift
  const ha = g.a + (air.a - g.a) * AIR_HUE, hb = g.b + (air.b - g.b) * AIR_HUE
  return (rgb, by, hue = ANCHOR.hue) => {
    const lab = labOf(rgb), h = hue * k
    return rgbOfLab({ l: lab.l + (Math.max(0, l0 + by) - lab.l) * k, a: lab.a + (ha - lab.a) * h, b: lab.b + (hb - lab.b) * h })
  }
}
