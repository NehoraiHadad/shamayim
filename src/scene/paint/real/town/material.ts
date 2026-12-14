import type { BuildingFaces, FaceTones } from '../../../model/buildingLight'
import type { RGB } from '../../../model/types'
import { toLinear, toSrgb } from '../../../model/tone'
import { rng } from '../../shared/base/core'

/*
 * What a body is built of, in the real hand: an Israeli town seen through a long lens is not one grey but a mottle of
 * whitewash and off-white plaster, cream and sand render, a few ochre and peach fronts, weathered grey concrete. Each
 * body draws one finish from its own seed (its own draw, so its windows' and plaster's draws stay theirs); a stone town
 * draws among its quarry's few. The finish scales the wall's own light (the surface, before its air), so the sun turns a
 * white front near white and a cream one gold while the sky's shade keeps them close; the air laid over them at their
 * distance (`haze`, the tier's share, toward the air's colour `air`) is left as it was, so a far quarter keeps its veil
 * and loses its colours with it. Pure: from the seed alone.
 */

/**
 * A finish: its share of a town's bodies, and its reflectance against the receiver's plain plaster (linear, per channel).
 * The receiver's plaster is a warm mineral one (red over green about 1.06, blue .93, `WALL_ALBEDOS`): a white finish
 * takes that warmth back out (red .94 of its green, blue 1.07), so whitewash is white, its shade the sky's cool grey beside
 * the warm sunlit ground (it was a second cream over the plaster's, the town the ground's own tan).
 */
interface Finish { share: number; k: RGB }

const PLASTER: readonly Finish[] = [
  { share: .24, k: [1.39, 1.47, 1.57] }, // whitewash, white render
  { share: .22, k: [1.42, 1.22, .88] }, // off-white, cream
  { share: .16, k: [1.3, 1.03, .66] }, // sand render
  { share: .08, k: [1.22, .9, .54] }, // ochre
  { share: .07, k: [1.42, .95, .76] }, // peach
  { share: .16, k: [.8, .81, .84] }, // grey concrete
  { share: .07, k: [.6, .6, .6] }, // weathered, sooted concrete
]
/** A tower's: white and pale render, cladding greys (no ochre or peach high over a town). */
const TOWER: readonly Finish[] = [
  { share: .35, k: [1.31, 1.39, 1.49] },
  { share: .25, k: [1.22, 1.16, 1.02] },
  { share: .28, k: [.86, .88, .9] },
  { share: .12, k: [.7, .71, .72] },
]
/**
 * A stone town's: Jerusalem limestone is a bright stone (dressed, about .6 reflectance against the receiver's plaster's
 * .45 to .55), so every block is a step over the plain plaster; whiter dressed stone, the honey of the common quarry, a
 * rose cast, older greyer blocks. Its lime's hue (`LIME`) is laid on these with the body's quarry, on the surface alone
 * (the air over a far quarter stays the air's).
 */
const STONE: readonly Finish[] = [
  { share: .3, k: [1.4, 1.42, 1.46] },
  { share: .35, k: [1.42, 1.38, 1.3] },
  { share: .12, k: [1.46, 1.32, 1.36] },
  { share: .23, k: [1.1, 1.1, 1.12] },
]
/** A house under a clay roof (a village's, a moshav's): mostly whitewash, some cream, a few sand or peach. */
const HOUSE: readonly Finish[] = [
  { share: .52, k: [1.51, 1.6, 1.71] },
  { share: .26, k: [1.5, 1.38, 1.12] },
  { share: .12, k: [1.32, 1.14, .84] },
  { share: .1, k: [1.44, 1.06, .9] },
]
/**
 * The limestone's hue in linear light (a luminance of 1): Jerusalem stone in the sun runs from a cream of about sRGB .88,
 * .80, .67 (red over green over blue 1.23 : 1 : .66 in linear light) to the honey of .86, .75, .55 (1.4 : 1 : .5); each
 * body's quarry turns it about the mean (some honey, some grey), its finish whiter or older.
 */
const LIME_HUE: RGB = [1.28, 1.0, .64], QUARRY: RGB = [.06, 0, -.1]
const LIME = LIME_HUE.map((c) => c / (.2126 * LIME_HUE[0] + .7152 * LIME_HUE[1] + .0722 * LIME_HUE[2]))

function pick(list: readonly Finish[], u: number): RGB {
  for (const f of list) { if ((u -= f.share) < 0) return f.k }
  return list[list.length - 1].k
}

/**
 * The finish of a body: its reflectance per channel, between plaster and stone by how far the town is stone (`quarry`,
 * −1…1, the body's own stone); `house`, a body under a clay roof.
 */
export function finishOf(seed: number, stone: number, tower = false, quarry = 0, house = false): RGB {
  const u = rng(seed * 97 + 13)()
  const p = pick(tower ? TOWER : house ? HOUSE : PLASTER, u), q = pick(STONE, u)
  const lime = (i: number) => q[i] * LIME[i] * (1 + quarry * QUARRY[i])
  return [0, 1, 2].map((i) => p[i] + (lime(i) - p[i]) * stone) as unknown as RGB
}

/**
 * A clay roof's tiles in the real hand: Israeli terracotta, redder than the receiver's brown clay (sRGB .43, .28, .19),
 * its surface scaled channel by channel, the air over it left as it was. Seen across a valley a village's tile still reads
 * as tile: its chroma a little over the slope's beside it at the same distance (about 1.2 of it at the median, the
 * fresher roofs more, as in a photograph), not a sticker over it nor the ground's own colour; each body then weathers its
 * own (`clayOf`): seen together, a village's roofs are a mottle about a dulled red, not one red.
 */
const CLAY: RGB = [1.63, 1.1, .93]
/**
 * Not every roof is new: a village's clay runs from fresh red-orange to a sun-bleached, dusty or lichened tile that is
 * browner, greyer and paler, roof by roof. `DUST`: the weathered tile's reflectance against the receiver's clay (a dusty
 * grey-brown of about sRGB .52, .43, .36, the land's dust on an old tile); each body its own share of it (`dust`) and its
 * own light (`k`): a few fresh, most weathered some, a few old and grey.
 */
const DUST: RGB = [1.45, 2.2, 3.3]
const WEATHER: readonly { share: number; dust: number; k: number }[] = [
  { share: .2, dust: .08, k: 1 },
  { share: .4, dust: .28, k: .94 },
  { share: .25, dust: .44, k: 1.02 },
  { share: .15, dust: .6, k: .86 },
]

/** A body's own clay: the hand's terracotta weathered by its own draw (from the seed alone). */
export function clayOf(seed: number): RGB {
  let u = rng(seed * 71 + 29)()
  const w = WEATHER.find((f) => (u -= f.share) < 0) ?? WEATHER[WEATHER.length - 1]
  return CLAY.map((c, i) => (c + (DUST[i] - c) * w.dust) * w.k) as unknown as RGB
}
/**
 * The camera's curve on a hipped roof's three planes about their mean (`tileBase`): the plane turned from the light
 * deepens under the one turned to it, so a village's roofs read as small pyramids with a lit and a dark side, not flat
 * red specks (the receivers' planes differ by their incidence alone, a few per cent under a high sun).
 */
const TILE_CURVE = 2.6

/**
 * A photograph's tone curve on the town's surfaces: a face's light against the body's mean (its unresolved tone, its
 * finish's included) raised to this power where it is under that mean, so a return in its street's shade stands off its
 * front, as a camera's curve would; a lit face keeps its own light (the land about the town takes no curve), and the
 * air over them is not curved.
 */
const CURVE = 1.6

const lum = (c: readonly number[]) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2]

/** A seen colour in linear light, and the share of its light that is its surface's (the rest the air's: `air` × `haze`, by
 *  luminance, so the hue the light gave it is kept). */
function seenOf(c: RGB, air: readonly number[], haze: number) {
  const lin = [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])], y = lum(lin)
  const own = y > 0 ? Math.min(1, Math.max(0, 1 - lum(air) * haze / y)) : 0
  return { lin, own, surface: y * own }
}

/**
 * A seen colour with its surface scaled by `k` and curved about `pivot` (a surface luminance), its air left as it was;
 * `bounce`: light added to the surface (linear, per channel, already reflected by the wall).
 */
export function dressed(c: RGB, k: RGB, air: readonly number[], haze: number, pivot = 0, bounce?: readonly number[]): RGB {
  const { lin, own, surface } = seenOf(c, air, haze), y = surface * lum(k)
  // The curve deepens a face under its body's mean (the shade side, a grey wall by a white one) and lifts none over its
  // own light: the land beside the town takes no such curve, so a lifted sunlit return stood half again over the
  // sunlit ground under the same sun.
  const curve = pivot > 0 && y > 0 ? Math.min(1, (y / pivot) ** (CURVE - 1)) : 1
  const out: number[] = [0, 0, 0]
  for (let i = 0; i < 3; i++) out[i] = Math.max(0, lin[i] * (1 + own * (k[i] * curve - 1)) + (bounce?.[i] ?? 0))
  return gamut(out)
}

/**
 * A linear colour into sRGB, a channel over the top taken back with its hue held: toward its own luminance (white over
 * it), never clipped alone. A sunlit honey wall's red clipped alone and its green ran on: the stone came out lemon.
 */
function gamut(lin: number[]): RGB {
  const most = Math.max(lin[0], lin[1], lin[2])
  if (most > 1) {
    const y = Math.min(1, lum(lin)), k = (1 - y) / (most - y)
    for (let i = 0; i < 3; i++) lin[i] = y + (lin[i] - y) * k
  }
  return [toSrgb(Math.min(1, lin[0])), toSrgb(Math.min(1, lin[1])), toSrgb(Math.min(1, lin[2]))]
}

/**
 * A stone town's own bounce: its streets and its neighbours' sunlit walls are its limestone (about .6 against the dry
 * ground's .25 the receivers bounce), so every wall, a shaded front most of all, takes that much more light from below,
 * in the stone's colour. Of the sun-and-sky light on a flat roof (the receiver's lit top, through its .53 albedo), the
 * share a wall's half view of the ground adds: ½ × (.6 − .25) / .53 ≈ .33, times the wall's own plaster (≈ .5).
 */
const STONE_BOUNCE = .33 * .5

/** A finish with `grey` of its chroma taken, its luminance kept. */
function greyed(k: RGB, grey: number): RGB {
  if (!grey) return k
  const y = lum(k)
  return [k[0] + (y - k[0]) * grey, k[1] + (y - k[1]) * grey, k[2] + (y - k[2]) * grey]
}

/** A roof plane's seen colour curved about the roof's mean (`TILE_CURVE`), its air left as it was. */
function planed(c: RGB, base: RGB, air: readonly number[], haze: number): RGB {
  const p = seenOf(c, air, haze), b = seenOf(base, air, haze)
  if (p.surface <= 0 || b.surface <= 0) return c
  // As the walls' curve: the plane turned from the light deepens, the one turned to it keeps its own light (lifted to 1.8
  // of it, the lit planes of a village's roofs stood redder and brighter than fired clay in the sun can).
  const k = Math.min(1, Math.max(.4, (p.surface / b.surface) ** (TILE_CURVE - 1)))
  const out: number[] = [0, 0, 0]
  for (let i = 0; i < 3; i++) out[i] = Math.max(0, p.lin[i] * (1 + p.own * (k - 1)))
  return gamut(out)
}

/** A body's faces in its finish (the walls, and a clay roof in the real hand's terracotta; the flat roof and the openings
 *  keep theirs). */
export function dressFaces(f: BuildingFaces, own: RGB, mist: RGB, haze: number, stone = 0, ownClay: RGB = CLAY): BuildingFaces {
  // Under a sky of diffuse light the finishes lose the chroma the faces did (no sun warms the stone), and a snowed roof is white.
  const { grey = 0, snow = 0 } = f.weather ?? {}, k = greyed(own, grey)
  const air = [toLinear(mist[0]), toLinear(mist[1]), toLinear(mist[2])]
  // The curve's pivot is the body's mean in its own finish: the curve parts the faces' light about it, and leaves the
  // finish its reflectance (pivoted on the bare plaster, it raised a whitewash's to over 1 and sank a sooted one's).
  const pivot = seenOf(f.unresolved, air, haze).surface * lum(k)
  const ground = stone > 0 ? STONE_BOUNCE * stone * seenOf(f.top, air, haze).surface : 0
  const bounce = ground > 0 ? k.map((c) => c * ground) : undefined
  const wall = (c: RGB) => dressed(c, k, air, haze, pivot, bounce)
  const face = (t: FaceTones): FaceTones => {
    const w = wall(t.wall)
    return { wall: w, foot: t.foot === t.wall ? w : wall(t.foot), eave: t.eave === t.wall ? w : wall(t.eave) }
  }
  const front = face(f.front)
  const tiles = snow ? greyed(ownClay.map((v) => v + (1 - v) * snow) as unknown as RGB, grey) : greyed(ownClay, grey)
  const clay = (c: RGB) => dressed(c, tiles, air, haze)
  const base = f.tileBase ? clay(f.tileBase) : undefined
  const plane = (c: RGB) => base ? planed(clay(c), base, air, haze) : clay(c)
  return { ...f, front, left: f.left === f.front ? front : face(f.left), right: f.right === f.front ? front : face(f.right),
    unresolved: wall(f.unresolved),
    ...(f.tile ? { tile: [plane(f.tile[0]), plane(f.tile[1]), plane(f.tile[2])] as const } : {}),
    ...(base ? { tileBase: base } : {}) }
}
