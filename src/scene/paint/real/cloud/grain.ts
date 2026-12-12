import { smoothstep } from '../../../../domain/smoothstep'
import type { LayerOf } from '../../../model/types'
import { noiseAt, placeOf, puffTile, swellTile, wispTile } from './noise'

/*
 * How a kind of cloud is made: a soft cover in, its edge carried by perspective noise out. A full core and an open sky stay
 * what they are: the noise works on the rim and, a little, on the core's light.
 */

/** How far a soft cover is spread (px overhead); how far the noise carries its edge; the noise tile's width (px) and its
 *  stretch across; the puffs' part in the noise (the rest wisps); the rim's softness; how much the noise thins it;
 *  how far it is one broad body, whole inside (0–1). */
export interface Make { soft: number; carry: number; tile: number; along: number; puff: number; rim: number; thin: number; calm: number }
const HEAP: Make = { soft: 11, carry: 1, tile: 230, along: 1.1, puff: 0.62, rim: 0.84, thin: 0.3, calm: 0 }
const FLEECE: Make = { soft: 13, carry: 1.15, tile: 170, along: 1.15, puff: 0.6, rim: 0.95, thin: 0.34, calm: 0 }
const DECK: Make = { soft: 14, carry: 1, tile: 210, along: 1.25, puff: 0.5, rim: 1, thin: 0.2, calm: 0 }
/** A high veil has no edge to carry: the grain only combs it. */
const VEIL: Make = { soft: 6, carry: 0, tile: 300, along: 3, puff: 0, rim: 1, thin: 0, calm: 0 }

/** The make of a sheet's cloud, a closed deck's (`open` 0) to its genus's own (1). */
export function makeOf({ lattice, genus }: LayerOf<'cloudSheet'>, open: number): Make {
  if (lattice === 'high') return VEIL
  const own = genus === 'st' || genus === 'ns' || genus === 'as' ? DECK : lattice === 'mid' ? FLEECE : HEAP
  const mixed = { ...DECK }
  for (const key of Object.keys(mixed) as (keyof Make)[]) mixed[key] += (own[key] - mixed[key]) * open
  return mixed
}

/** How far the rim stands back from the faintest cover, so a mass keeps its mean cover. */
const BIAS = 0.06
/** A cloud's heads, big and small: the noise's rate, how far toward the light a slope is taken (tile widths), its part. */
const HEADS = [[0.62, 0.1, 0.8], [1.35, 0.07, 0.36]] as const
/** The rate of the noise that throws a mass's outline into heads (against the tile's). */
const WARP_RATE = 0.9
/** The fine torn edge over the broad one: its rate and its part; how much of a core's thickness the noise takes, for the light in it. */
const FINE_RATE = 2.7, FINE = 0.4, HOLLOW = 0.38
/** In a broad body: from this cover to this the noise goes, and what is left of it and of the hollows. */
const CALM = [0.6, 0.85] as const, CALM_KEPT = 0.2, HOLLOW_KEPT = 0.25
/** From this cover to this the inside is whole: no noise lets the sky through it. */
const WHOLE = [0.6, 0.95] as const

/** Between two octaves of the noise's size, where the one gives way to the other (both are read there). */
const BLEND = [0.3, 0.7] as const
/** From this soft cover to this a point is the full core, whatever its rim. */
const CORE = [0.75, 1] as const

/** A cloud's noise by place (px). A row first: its size steps down the sky in octaves, two blended (a size sliding with the
 *  row would shear to streaks). */
export function cloudGrain(make: Make, seed: number) {
  const { u, v } = placeOf(seed)
  // Each tile as it is first read: a closed deck reads none, a veil the wisps alone.
  let puffs: Float32Array | undefined, wisps: Float32Array | undefined, swell: Float32Array | undefined
  let part = 0, ax = 1, ay = 1, au = 0, av = 0, bx = 1, by = 1, bu = 0, bv = 0
  const read = (tile: Float32Array, x: number, y: number, rate: number, a: number, b: number) => {
    if (part === 1) return noiseAt(tile, x * rate * bx + a + bu, y * rate * by + b + bv)
    const near = noiseAt(tile, x * rate * ax + a + au, y * rate * ay + b + av)
    return part ? near + (noiseAt(tile, x * rate * bx + a + bu, y * rate * by + b + bv) - near) * part : near
  }
  return {
    /** The row's scale: 1 overhead, small far off. */
    row(scale: number) {
      const level = Math.min(2.999, -Math.log2(0.1 + 0.9 * Math.min(1, scale))), step = Math.floor(level), size = make.tile * 2 ** -step
      part = smoothstep(BLEND[0], BLEND[1], level - step)
      ax = 1 / (size * make.along)
      bx = 2 * ax
      ay = (1 + 0.3 * step) / size
      by = (2 * (1.3 + 0.3 * step)) / size
      au = u + 0.37 * step
      bu = au + 0.37
      av = v + 0.61 * step
      bv = av + 0.61
    },
    /** What bends the noise there, about 0. */
    bend: (x: number, y: number) => read(wisps ??= wispTile(), x, y, 0.5, 0.31, 0.17) - 0.5,
    wisp: (x: number, y: number, bend: number) => read(wisps ??= wispTile(), x, y, 1, bend * 0.22, bend * 0.16),
    /** The whole noise, over its `wisp`. */
    noise: (x: number, y: number, bend: number, wisp: number) =>
      wisp + (read(puffs ??= puffTile(), x, y, 1.1, bend * 0.1 + 0.2, -bend * 0.08) - wisp) * make.puff,
    /** Where a point reads its cover from, about 0 each way (share of a tile): a mass's outline thrown into heads. */
    warp: (x: number, y: number, out: [number, number]) => {
      out[0] = read(swell ??= swellTile(), x, y, WARP_RATE, 0.13, 0.71) - 0.5
      out[1] = read(swell ??= swellTile(), x, y, WARP_RATE, 0.57, 0.29) - 0.5
      return out
    },
    /** The fine noise of a rim, about 0. */
    fine: (x: number, y: number, bend: number) => FINE * (read(wisps ??= wispTile(), x, y, FINE_RATE, bend * 0.3, bend * 0.2) - 0.5),
    /** How far the heads face away from the light at (ux, uy): a slope that rises toward it is a head's far side. */
    relief(x: number, y: number, ux: number, uy: number, bend: number) {
      let sum = 0
      for (const [rate, slope, weight] of HEADS) {
        sum += weight * (read(swell ??= swellTile(), x, y, rate, bend * 0.05 + slope * ux, slope * uy - bend * 0.04)
          - read(swell ??= swellTile(), x, y, rate, bend * 0.05, -bend * 0.04))
      }
      return sum
    },
  }
}

const openOf = (a: number) => 1 - smoothstep(WHOLE[0], WHOLE[1], a)
const edgeOf = (make: Make, a: number, noise: number, flat: number) =>
  a + make.carry * (1 - make.calm * (1 - CALM_KEPT) * smoothstep(CALM[0], CALM[1], a)) * (1 - 0.4 * flat) * Math.min(1, 4.4 * a * (1 - a)) * (noise - 0.5) - BIAS

/** How thick a soft cover `a` is there (0–1); `flat` 0–1: an underside, cut straight by the level it condenses at. */
export function thickOf(make: Make, a: number, noise: number, flat: number): number {
  return Math.min(1, Math.max(0, edgeOf(make, a, noise, flat))) * (1 - Math.max(HOLLOW * (1 - make.calm * (1 - HOLLOW_KEPT)), make.thin * openOf(a)) * (1 - noise))
}

/** The drawn cover there: `noise` with its fine one. Here crisp, there soft (`wisp`): no cloud has one edge all round. */
export function coverOf(make: Make, a: number, noise: number, wisp: number, flat: number): number {
  const rim = make.rim * (0.55 + 0.9 * wisp) * (1 - 0.15 * flat), whole = smoothstep(CORE[0], CORE[1], a)
  const drawn = smoothstep(0, 1, Math.max(0, edgeOf(make, a, noise, flat) - BIAS) / rim), hollow = Math.max(0, 1 - noise)
  return (drawn + (1 - drawn) * whole) * (1 - make.thin * 0.75 * openOf(a) * hollow * Math.sqrt(hollow))
}
