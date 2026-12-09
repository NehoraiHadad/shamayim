import type { Grid } from './kit/contour'
import { piecesOf } from './sheetCloudlets'

/*
 * A broken sheet's pieces on level feet, as the print cuts a cumulus: where a piece hangs on below the foot most of its body
 * stands on (where, under its widest, it narrows), the cut stops a little under that foot, so that no soft leg of the model's
 * outline is left hanging and its round belly is cut level. A broad cover keeps its own. Pure: the cut grid.
 */

/** The share of its widest a piece narrows to where its body ends below; how far (px) under that the cut may still go, and how
 *  steeply (of the cut's own level, per px) it falls away past that; the least height (px) of a piece so stood. */
const BODY = 0.4, SLACK = 2, STEEP = 0.12, LEAST = 10
/** The share of the grid's width over which a piece is a broad cover, not a cloud: it keeps its own; so does one that goes on under the grid's foot. */
const BROAD = 0.6

/** The grid with its pieces' legs taken off, the legs alone (none if there are none), and whether a place (px) was on one. */
export function levelFeet(edge: Grid, x0: number, y0: number, sx: number, sy: number): { grid: Grid; legs: Grid | null; gone: (x: number, y: number) => boolean } {
  const { cols, rows, at } = edge, out = Float32Array.from(at), { pieces } = piecesOf(edge)
  for (const { cells, i0, i1, j0, j1 } of pieces) {
    if ((j1 - j0 + 1) * sy < LEAST || j1 >= rows - 1 || i1 - i0 > BROAD * cols) continue
    // Its width down its rows: its foot is where, under its widest, it narrows to a leg.
    const wide = new Float32Array(j1 - j0 + 1)
    for (const n of cells) wide[Math.floor(n / cols) - j0]++
    let top = 0
    for (let j = 1; j < wide.length; j++) if (wide[j] >= wide[top]) top = j
    let foot = Infinity
    for (let j = top + 1; j < wide.length; j++) {
      if (wide[j] >= BODY * wide[top]) continue
      foot = y0 + (j0 + j - 1 + (wide[j - 1] - BODY * wide[top]) / Math.max(1e-6, wide[j - 1] - wide[j])) * sy
      break
    }
    if (!Number.isFinite(foot)) continue
    for (const n of cells) {
      const j = Math.floor(n / cols), past = y0 + j * sy - foot - SLACK
      if (past > 0) out[n] = Math.min(at[n], -STEEP * past)
    }
  }
  const gone = (x: number, y: number) => {
    const i = Math.round((x - x0) / sx), j = Math.round((y - y0) / sy)
    if (i < 0 || j < 0 || i >= cols || j >= rows) return false
    const n = j * cols + i
    return at[n] > 0 && out[n] <= 0
  }
  const legs = at.map((v, n) => Math.min(v, -out[n])), any = legs.some((v) => v > 0)
  return { grid: { cols, rows, at: out }, legs: any ? { cols, rows, at: legs } : null, gone }
}
