import { fractal } from '../shared/base/core'
import type { LayerOf } from '../../model/types'
import { spacingAt, type SheetField } from './sheetField'
import { traceOver, type Grid } from './kit/contour'
import { nearAt, type Tear } from './sheetEdge'

/*
 * A raining deck in the drawn hand: nimbostratus and stratus are no heaped cloud, so where they are broken they are cut as one
 * low ragged block, never capped. Its edge is torn along the wind, long and thin, more on its underside, where the deck hangs
 * in rags over the rain; the tear is a tear of the model's own alpha, so what is cloud and where stays the model's. Pure: the
 * field and the seed.
 */

/** The genera printed torn, not capped; and how wet an hour tears any low or mid deck (rain or snow falling at the place). */
const TORN = new Set(['ns', 'st']), WET = 0.5
/** How far the tear moves the cut's level (in alpha): a broad, calm swell of the main edge; and how much more an underside takes. */
const TEAR = 0.06, UNDER = 1.6
/** The swell's size against the rows' spacing: long along the wind, deep down. */
const ALONG = 22, DOWN = 4
/** The tatters: the longest (of the rows' spacing), each a thin strip down (of the spacing) that keeps its length a long way
 *  across, and the share of the strips that trail none (the edge stays calm between them). */
const TATTER = 30, TATTER_DOWN = 0.9, TATTER_ACROSS = 70, CALM = 0.58
/** The tear's noise seed. */
const SEED = 60_013

/** Whether a sheet is printed as a torn deck. */
export const tornDeck = (desc: Pick<LayerOf<'cloudSheet'>, 'genus' | 'lattice' | 'wet'>) =>
  desc.lattice !== 'high' && (TORN.has(desc.genus) || (desc.wet ?? 0) >= WET)

/** The strata along a torn deck's body: how far from the middle of their noise a band is cut, and how much more far off; their
 *  size against the rows' spacing, long along the wind and short down. */
const STRATA_CUT = 0.12, STRATA = 0.12, STRATA_ALONG = 30, STRATA_DOWN = 2.2

/** What the tear does to the cut at a place (px) with its place in its mass (`side`: 1 top … −1 foot): the cloud read off a
 *  place upwind (`dir` the way the wind carries it), by thin strips each its own length, so that its edges trail tatters of
 *  many lengths, all downwind, and between them the edge is the deck's own; and its level moved in a broad swell. */
export function tearOf(f: SheetField, seed: number, dir: number): Tear {
  const way = dir < 0 ? -1 : 1
  return (x, y, side) => {
    const gy = Math.min(f.rows - 1, Math.max(0, ((y - f.y0) / f.height) * (f.rows - 1))), s = Math.max(0.6, spacingAt(f, gy))
    // Far off a torn edge is a ruled line: it tears less there.
    const near = 0.35 + 0.65 * nearAt(f, gy), under = 1 + (UNDER - 1) * Math.max(0, -side)
    const strip = fractal(seed + SEED, x, y, 1 / (TATTER_ACROSS * s), 1 / (TATTER_DOWN * s), 2)
    // Each strip's length peaks in its middle and falls off to its sides: a tatter narrows to its tip, never a bar.
    const long = Math.max(0, (strip - CALM) / (1 - CALM))
    const lift = 2 * (fractal(seed + SEED + 2, x, y, 1 / (ALONG * s), 1 / (DOWN * s), 2) - 0.5)
    return [-way * TATTER * s * near * under * long * long, TEAR * near * under * lift] as const
  }
}

/** A torn deck's strata as two cut shapes over its block, lighter and darker bands along the wind, each a flat printing: on a
 *  grid of `cell` px over the field (far off they thin out, as far rows close). */
export function strataOf(f: SheetField, seed: number, cell: number): { light: Path2D; dark: Path2D } {
  const cols = Math.ceil(f.width / cell) + 1, rows = Math.ceil(f.height / cell) + 1, frame = { x: f.x0, y: f.y0, w: f.width, h: f.height }
  const light: Grid = { cols, rows, at: new Float32Array(cols * rows) }, dark: Grid = { cols, rows, at: new Float32Array(cols * rows) }
  for (let j = 0, n = 0; j < rows; j++) {
    const y = f.y0 + (j / (rows - 1)) * f.height, gy = (j / (rows - 1)) * (f.rows - 1), s = Math.max(0.6, spacingAt(f, gy))
    // Far off a band would be a ruled hairline: fewer and thinner there.
    const thin = STRATA * (1 - nearAt(f, gy))
    for (let i = 0; i < cols; i++, n++) {
      const x = f.x0 + (i / (cols - 1)) * f.width, v = fractal(seed + SEED + 1, x, y, 1 / (STRATA_ALONG * s), 1 / (STRATA_DOWN * s), 2)
      light.at[n] = v - (0.5 + STRATA_CUT + thin)
      dark.at[n] = 0.5 - STRATA_CUT - thin - v
    }
  }
  const lit = new Path2D(), shade = new Path2D()
  traceOver(lit, light, 0, frame)
  traceOver(shade, dark, 0, frame)
  return { light: lit, dark: shade }
}
