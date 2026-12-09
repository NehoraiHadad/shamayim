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

/** A finish: its share of a town's bodies, and its reflectance against the receiver's plain plaster (linear, per channel). */
interface Finish { share: number; k: RGB }

const PLASTER: readonly Finish[] = [
  { share: .26, k: [1.5, 1.47, 1.4] }, // whitewash, white render
  { share: .22, k: [1.36, 1.22, .94] }, // off-white, cream
  { share: .15, k: [1.24, 1.06, .74] }, // sand render
  { share: .07, k: [1.16, .92, .6] }, // ochre
  { share: .07, k: [1.34, .96, .8] }, // peach
  { share: .17, k: [.8, .81, .84] }, // grey concrete
  { share: .06, k: [.62, .62, .62] }, // weathered, sooted concrete
]
/** A tower's: white and pale render, cladding greys (no ochre or peach high over a town). */
const TOWER: readonly Finish[] = [
  { share: .35, k: [1.4, 1.39, 1.36] },
  { share: .25, k: [1.22, 1.16, 1.02] },
  { share: .28, k: [.86, .88, .9] },
  { share: .12, k: [.7, .71, .72] },
]
/** A stone town's (on its lime): whiter dressed stone, the honey of the common quarry, a rose cast, older greyer blocks. */
const STONE: readonly Finish[] = [
  { share: .3, k: [1.14, 1.13, 1.1] },
  { share: .35, k: [1.06, 1.0, .9] },
  { share: .12, k: [1.08, .97, .9] },
  { share: .23, k: [.86, .86, .86] },
]

function pick(list: readonly Finish[], u: number): RGB {
  for (const f of list) { if ((u -= f.share) < 0) return f.k }
  return list[list.length - 1].k
}

/** The finish of a body: its reflectance per channel, between plaster and stone by how far the town is stone. */
export function finishOf(seed: number, stone: number, tower = false): RGB {
  const u = rng(seed * 97 + 13)()
  const p = pick(tower ? TOWER : PLASTER, u), q = pick(STONE, u)
  return [p[0] + (q[0] - p[0]) * stone, p[1] + (q[1] - p[1]) * stone, p[2] + (q[2] - p[2]) * stone]
}

/**
 * A photograph's tone curve on the town's surfaces: a face's light against the body's mean (its unresolved tone) (its finish's included) raised
 * to this power, so a sunlit return stands off a front in the sky's shade, and a white wall off a grey one, as a camera's
 * curve would; the air over them is not curved.
 */
const CURVE = 1.4

const lum = (c: readonly number[]) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2]

/** A seen colour in linear light, and the share of its light that is its surface's (the rest the air's: `air` × `haze`, by
 *  luminance, so the hue the light gave it is kept). */
function seenOf(c: RGB, air: readonly number[], haze: number) {
  const lin = [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])], y = lum(lin)
  const own = y > 0 ? Math.min(1, Math.max(0, 1 - lum(air) * haze / y)) : 0
  return { lin, own, surface: y * own }
}

/** A seen colour with its surface scaled by `k` and curved about `pivot` (a surface luminance), its air left as it was. */
export function dressed(c: RGB, k: RGB, air: readonly number[], haze: number, pivot = 0): RGB {
  const { lin, own, surface } = seenOf(c, air, haze), y = surface * lum(k)
  const curve = pivot > 0 && y > 0 ? Math.min(2, (y / pivot) ** (CURVE - 1)) : 1
  const out: number[] = [0, 0, 0]
  for (let i = 0; i < 3; i++) out[i] = Math.min(1, Math.max(0, toSrgb(lin[i] * (1 + own * (k[i] * curve - 1)))))
  return out as unknown as RGB
}

/** A body's faces in its finish (the walls; the roof, the openings and a tile roof keep theirs). */
export function dressFaces(f: BuildingFaces, k: RGB, mist: RGB, haze: number): BuildingFaces {
  const air = [toLinear(mist[0]), toLinear(mist[1]), toLinear(mist[2])]
  const pivot = seenOf(f.unresolved, air, haze).surface
  const wall = (c: RGB) => dressed(c, k, air, haze, pivot)
  const face = (t: FaceTones): FaceTones => {
    const w = wall(t.wall)
    return { wall: w, foot: t.foot === t.wall ? w : wall(t.foot), eave: t.eave === t.wall ? w : wall(t.eave) }
  }
  const front = face(f.front)
  return { ...f, front, left: f.left === f.front ? front : face(f.left), right: f.right === f.front ? front : face(f.right),
    unresolved: wall(f.unresolved) }
}
