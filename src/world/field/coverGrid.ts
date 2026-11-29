import { smoothstep } from './genus'
import { lambdaOf, occupancyOf, splitLowCover } from './occupancy'
import type { Lattice } from './types'

/*
 * Cover by place for the cloud field (plan `docs/plans/sky-now.md`, B): the observed map (`domain/observedSky.ts`) as
 * grids over the place, read by the lattices where they place their cells (`visitDay`), by the expected density beyond
 * them (`density.ts`) and by the far strips (`farDensity.ts`). Precomputed once a field, so the hot loops read numbers,
 * never call closures.
 */

/** Values at nodes `stepKm` apart, `n` a side, centred on the place (row-major, north row first); `outside` beyond. */
export class KmGrid {
  readonly n: number
  readonly stepKm: number
  readonly values: Float32Array
  readonly outside: number
  constructor(n: number, stepKm: number, values: Float32Array, outside: number) {
    this.n = n
    this.stepKm = stepKm
    this.values = values
    this.outside = outside
  }

  /** The value at a point, km east and north of the place: bilinear between nodes, `outside` beyond the grid's cells. */
  at(x: number, y: number): number {
    const n = this.n
    const u = x / this.stepKm + n / 2 - 0.5
    const w = n / 2 - 0.5 - y / this.stepKm
    if (u < -0.5 || w < -0.5 || u > n - 0.5 || w > n - 0.5) return this.outside
    const i0 = u < 0 ? 0 : u >= n - 1 ? n - 2 : Math.floor(u)
    const j0 = w < 0 ? 0 : w >= n - 1 ? n - 2 : Math.floor(w)
    const fu = Math.min(1, Math.max(0, u - i0)), fw = Math.min(1, Math.max(0, w - j0))
    const v = this.values, k = j0 * n + i0
    const top = v[k] + (v[k + 1] - v[k]) * fu
    const bottom = v[k + n] + (v[k + n + 1] - v[k + n]) * fu
    return top + (bottom - top) * fw
  }

  /** The same grid with every value (and the outside) mapped. */
  map(f: (v: number) => number): KmGrid {
    return new KmGrid(this.n, this.stepKm, this.values.map(f), f(this.outside))
  }

  max(): number {
    let top = this.outside
    for (const v of this.values) if (v > top) top = v
    return top
  }
}

/** The observed covers (0–1) by place for a field: per layer and in all, the model's beyond the map. */
export interface FieldCoverMap {
  low: KmGrid
  mid: KmGrid
  high: KmGrid
  total: KmGrid
  /** Which map, motion and minute: part of the field's cache keys. */
  key: string
}

/** One lattice's cover by place, with what its cells are drawn from (`occupancyOf`) at every node. */
export interface LayerCoverAt {
  cover: KmGrid
  Q: KmGrid
  /** Radius multiplier. */
  g: KmGrid
  /** Boolean-model intensity of the cover (`lambdaOf`), for the expected density and the far strips. */
  lambda: KmGrid
  /** The largest Q and g anywhere: the bounds the visits search by. */
  qMax: number
  gMax: number
  key: string
}

/** Towers stand only where the map has cloud: none on a node this clear, all from this much. */
const TOWER_GATE = [0.05, 0.25] as const

/** Steps of the cover tables: the grids read Q, g and λ off them rather than calling `occupancyOf` 4096 times a field. */
const TABLE_STEPS = 1024
const tables = new Map<Lattice, { Q: Float64Array; g: Float64Array; lambda: Float64Array }>()

function tableOf(lattice: Lattice) {
  let table = tables.get(lattice)
  if (!table) {
    table = { Q: new Float64Array(TABLE_STEPS + 1), g: new Float64Array(TABLE_STEPS + 1), lambda: new Float64Array(TABLE_STEPS + 1) }
    for (let k = 0; k <= TABLE_STEPS; k++) {
      const c = k / TABLE_STEPS
      const { Q, g } = occupancyOf(lattice, c)
      table.Q[k] = Q
      table.g[k] = g
      table.lambda[k] = lambdaOf(c)
    }
    tables.set(lattice, table)
  }
  return table
}

/** One node's cover, Q, g and λ for a lattice, into `out` (no allocation). */
function nodeOf(lattice: Lattice, c: number, convLow: number, tower: { Q: number; g: number } | undefined,
  table: ReturnType<typeof tableOf> | null, out: Float64Array) {
  if (!table) {
    const gate = smoothstep(TOWER_GATE[0], TOWER_GATE[1], c)
    out[0] = gate
    out[1] = gate * (tower?.Q ?? 0)
    out[2] = tower?.g ?? 1
    out[3] = 0
    return
  }
  const own = lattice === 'low' ? splitLowCover(c, convLow).low : c
  const at = Math.min(1, Math.max(0, own)) * TABLE_STEPS
  const i = Math.min(TABLE_STEPS - 1, Math.floor(at)), f = at - i
  out[0] = own
  out[1] = table.Q[i] + (table.Q[i + 1] - table.Q[i]) * f
  out[2] = table.g[i] + (table.g[i + 1] - table.g[i]) * f
  out[3] = table.lambda[i] + (table.lambda[i + 1] - table.lambda[i]) * f
}

/**
 * A lattice's cover by place from the observed map. The low cover is split with the towers as the layer's is
 * (`splitLowCover`); the towers keep their own occupancy (`buildField`), gated off where the map is clear. One pass over
 * the nodes: a field is built every minute the map moves.
 */
export function layerCoverAt(lattice: Lattice, map: FieldCoverMap, convLow: number,
  tower?: { Q: number; g: number }): LayerCoverAt {
  const source = lattice === 'tower' ? map.total : lattice === 'low' ? map.low : map[lattice]
  const size = source.values.length
  const grids = [new Float32Array(size), new Float32Array(size), new Float32Array(size), new Float32Array(size)]
  const table = lattice === 'tower' ? null : tableOf(lattice)
  const out = new Float64Array(4)
  nodeOf(lattice, source.outside, convLow, tower, table, out)
  const outside = [out[0], out[1], out[2], out[3]]
  let qMax = outside[1], gMax = outside[2]
  for (let k = 0; k < size; k++) {
    nodeOf(lattice, source.values[k], convLow, tower, table, out)
    grids[0][k] = out[0]
    grids[1][k] = out[1]
    grids[2][k] = out[2]
    grids[3][k] = out[3]
    if (out[1] > qMax) qMax = out[1]
    if (out[2] > gMax) gMax = out[2]
  }
  const grid = (i: number) => new KmGrid(source.n, source.stepKm, grids[i], outside[i])
  return { cover: grid(0), Q: grid(1), g: grid(2), lambda: grid(3), qMax, gMax, key: map.key }
}
