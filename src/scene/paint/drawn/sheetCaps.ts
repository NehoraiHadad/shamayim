import { smoothstep } from '../../../domain/smoothstep'
import type { LayerOf } from '../../model/types'
import { rng } from '../shared/base/core'
import { DRAWN, HEADS, headsAt, sizeAt, type SheetCap } from './sheetCap'
import { nearAt, type Cut, type Eased } from './sheetEdge'
import { fieldAt } from './sheetField'
import { placesOf, type Places } from './sheetPlaces'
import { OUT, rimAt, RIMS } from './sheetRim'

/*
 * Where a broken sheet's caps stand: on lattices of the cloud's own air, each twice as wide as the one before, so that a cap
 * goes with its cloud as the wind carries it and never jumps. Where a lattice is wide for the hand's size there its places are
 * heads, where it is narrow they are the rim's. Pure: the desc, its field and its seed.
 */

type Sheet = LayerOf<'cloudSheet'>

/** The brightest channel of a sheet's light under which it is night's, and over which it is day's. */
const DARK = [0.42, 0.7] as const
/** How far a cap strays (of the pitch). */
const STRAY = 0.85
/** Keeps the lattices' places apart in the seed. */
const EAST = 7919, NORTH = 104_729, TIER = 1_299_709, LOWEST = 64
/** The places along and across that are one group on a rim, and its own seed. */
const GROUP = 3, GROUPS = 179_424_673
/** Far off a broad cover's caps thin to a few, so that the far rows close into flat banks (a lone cloud keeps its own): the share
 *  kept farthest, the nearness (`nearAt`) from which all are and under which the fewest, the cloud round a place (its wide
 *  alpha) that is a broad cover, how far one fades as its place nears its draw, and the draw's own seed. */
const THIN = { far: 0.14, near: [0.12, 0.6], banked: [0.45, 0.8], ease: 0.12, seed: 32_452_843 } as const

/** The caps, the mass's top first, so that a lower one stands before it. */
export function sheetCaps(desc: Sheet, read: Eased, cut: Cut, seed: number): SheetCap[] {
  const { air, ys } = desc, { f } = read, out: SheetCap[] = []
  if (!air) return out
  const dark = 1 - smoothstep(DARK[0], DARK[1], Math.max(...desc.lit)), places = placesOf(desc, air), tiers = tiersOf(places, air.ranges, ys.map((y) => sizeAt(f, ((y - f.y0) / f.height) * (f.rows - 1))))
  for (const { d, weight } of air.frames) {
    if (!weight) continue
    for (const { level, from, to } of tiers) {
      const pitch = 2 ** level, reach = to + pitch, [i0, i1, j0, j1] = [-reach - d[0], reach - d[0], -reach - d[1], reach - d[1]].map((v) => Math.floor(v / pitch))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (!places.near((i + 0.5) * pitch + d[0], (j + 0.5) * pitch + d[1], pitch, from, to)) continue
        const own = seed + i * EAST + j * NORTH + (level + LOWEST) * TIER, random = rng(own)
        const at = places.seen((i + 0.5 + STRAY * (random() - 0.5)) * pitch + d[0], (j + 0.5 + STRAY * (random() - 0.5)) * pitch + d[1])
        if (!at) continue
        const spot = { x: at.x, y: at.y, half: (pitch / 2) * at.perKm, weight: weight * at.there, seed: own }
        const rim = rimAt(read, cut, spot, random, () => rng(seed + GROUPS + Math.floor(i / GROUP) * EAST + Math.floor(j / GROUP) * NORTH + level)())
        for (const cap of rim ? [rim] : headsAt(read, cut, spot, random, dark)) {
          const banked = smoothstep(THIN.banked[0], THIN.banked[1], fieldAt(read.wide, f.cols, f.rows, cap.gx, cap.gy))
          const kept = 1 - (1 - THIN.far) * banked * (1 - smoothstep(THIN.near[0], THIN.near[1], nearAt(f, cap.gy))), r = cap.r * smoothstep(0, THIN.ease, kept - rng(cap.seed + THIN.seed)())
          if (r > DRAWN) out.push({ ...cap, r })
        }
      }
    }
  }
  return out.sort((a, b) => a.y - 0.2 * a.r - (b.y - 0.2 * b.r))
}

/** The lattices (a power of two km) that are anywhere on the sheet, and the ground ranges each is at. */
function tiersOf({ perKm, nearest }: Places, ranges: readonly number[], sizes: readonly number[]): { level: number; from: number; to: number }[] {
  const at = new Map<number, { from: number; to: number }>()
  for (let r = 0; r < ranges.length; r++) {
    if (!(perKm[r] > 0)) continue
    const pitch = (2 * sizes[r]) / perKm[r], lowest = Math.log2(pitch * RIMS[0]), hi = Math.ceil(Math.log2(pitch * HEADS[3]))
    if (OUT[1] * sizes[r] > DRAWN) for (let level = Math.floor(lowest); level <= hi; level++) {
      const { from, to } = at.get(level) ?? { from: Infinity, to: 0 }
      at.set(level, { from: Math.min(from, Math.max(nearest, ranges[Math.max(0, r - 1)])), to: Math.max(to, ranges[Math.min(ranges.length - 1, r + 1)]) })
    }
  }
  return [...at].map(([level, t]) => ({ level, ...t }))
}
