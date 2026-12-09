import type { Grid } from './kit/contour'
import type { Tear } from './sheetEdge'

/*
 * The holes in a broken deck: clear sky the cut closes round on every side. A hole is no cloud's top nor foot but a rent in one
 * printed sheet, so the print tears its rim as it tears a ragged deck (`sheetTorn`) and stands no caps on it: capped all round
 * it read as a cut-out with scalloped edges, its flat top a stencil's. Pure: the cut's grid.
 */

/** How far (cells of the cut's grid) round a hole its rim is torn in full, and over how many more the tear eases out. */
const RIM = 2, EASE = 4

/** Where the cut's holes are: per cell of its grid, 1 on and round a hole's rim … 0 away from any; null when it has none. */
export function holesOf(edge: Grid): Float32Array | null {
  const { cols, rows, at } = edge, outside = new Uint8Array(cols * rows), stack: number[] = []
  const seed = (n: number) => {
    if (at[n] > 0 || outside[n]) return
    outside[n] = 1
    stack.push(n)
  }
  // Clear sky that reaches the field's sides, its top or its foot is open sky, not a hole.
  for (let i = 0; i < cols; i++) { seed(i); seed((rows - 1) * cols + i) }
  for (let j = 0; j < rows; j++) { seed(j * cols); seed(j * cols + cols - 1) }
  while (stack.length) {
    const n = stack.pop()!, i = n % cols, j = (n - i) / cols
    if (i > 0) seed(n - 1)
    if (i < cols - 1) seed(n + 1)
    if (j > 0) seed(n - cols)
    if (j < rows - 1) seed(n + cols)
  }
  // Distance (cells, chessboard) to the nearest hole cell, in two sweeps.
  const far = RIM + EASE + 1, d = new Float32Array(cols * rows).fill(far)
  let any = false
  for (let n = 0; n < d.length; n++) if (at[n] <= 0 && !outside[n]) { d[n] = 0; any = true }
  if (!any) return null
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const n = j * cols + i
    if (i > 0) d[n] = Math.min(d[n], d[n - 1] + 1)
    if (j > 0) d[n] = Math.min(d[n], d[n - cols] + 1, i > 0 ? d[n - cols - 1] + 1 : far, i < cols - 1 ? d[n - cols + 1] + 1 : far)
  }
  for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) {
    const n = j * cols + i
    if (i < cols - 1) d[n] = Math.min(d[n], d[n + 1] + 1)
    if (j < rows - 1) d[n] = Math.min(d[n], d[n + cols] + 1, i < cols - 1 ? d[n + cols + 1] + 1 : far, i > 0 ? d[n + cols - 1] + 1 : far)
  }
  const near = new Float32Array(cols * rows)
  for (let n = 0; n < d.length; n++) {
    const t = Math.min(1, Math.max(0, (RIM + EASE - d[n]) / EASE))
    near[n] = t * t * (3 - 2 * t)
  }
  return near
}

/** The share of the hole's rim at a place (px) on the cut's grid laid over the field at (x0, y0), `sx` × `sy` px a cell. */
export function holeAt(near: Float32Array, edge: Grid, x0: number, y0: number, sx: number, sy: number) {
  const { cols, rows } = edge
  return (x: number, y: number) => {
    const i = Math.round((x - x0) / sx), j = Math.round((y - y0) / sy)
    return i < 0 || j < 0 || i >= cols || j >= rows ? 0 : near[j * cols + i]
  }
}

/** A tear laid only round the holes, by their rim's share there. */
export const tearRound = (tear: Tear, rim: (x: number, y: number) => number): Tear => (x, y, side) => {
  const w = rim(x, y)
  if (!w) return NONE
  const [shift, lift] = tear(x, y, side)
  return [shift * w, lift * w] as const
}
const NONE = [0, 0] as const
