import type { Grid } from './kit/contour'
import { piecesOf } from './sheetCloudlets'

/*
 * A broken sheet's pieces on level feet, as the print cuts a cumulus: where a piece hangs on below the foot most of its body
 * stands on (where, under its widest, it narrows), the cut stops a little under that foot, so that no soft leg of the model's
 * outline is left hanging and its round belly is cut nearly level: the foot wavers a little and rounds up at its ends, never a
 * ruler's line with square corners. Only a medium cloud standing alone is so cut: a large one, a broad cover, or one that meets
 * the frame keeps its own. Pure: the cut grid.
 */

/** The share of its widest a piece narrows to where its body ends below; how far (px) under that the cut may still go, and how
 *  steeply (of the cut's own level, per px) it falls away past that; the least height (px) of a piece so stood. */
const BODY = 0.4, SLACK = 2, STEEP = 0.12, LEAST = 10
/** The most height and width (px) of a piece so stood: a larger one keeps its own, as does one that meets the frame. */
const TALLEST = 110, WIDEST = 230
/** How far the foot wavers (of the piece's height, at most px), and how far in from its ends (of the height) it rounds up, and how high. */
const WAVER = 0.06, WAVER_MOST = 3, ROUND = 0.45, ROUND_UP = 0.35
/** The most share of a piece's cells a cut may take: more, and what hangs is its body, not a leg. */
const LEG = 0.15

/** The grid with its pieces' legs taken off, the legs alone (none if there are none), and whether a place (px) was on one. */
export function levelFeet(edge: Grid, x0: number, y0: number, sx: number, sy: number): { grid: Grid; legs: Grid | null; gone: (x: number, y: number) => boolean } {
  const { cols, rows, at } = edge, out = Float32Array.from(at), { pieces } = piecesOf(edge)
  for (const { cells, i0, i1, j0, j1 } of pieces) {
    const tall = (j1 - j0 + 1) * sy
    if (tall < LEAST || tall > TALLEST || (i1 - i0 + 1) * sx > WIDEST || i0 <= 0 || j0 <= 0 || i1 >= cols - 1 || j1 >= rows - 1) continue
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
    // The foot's own ends: the columns of the body at it.
    const row = Math.min(j1, Math.floor((foot - y0) / sy))
    let left = i1, right = i0
    for (const n of cells) if (Math.floor(n / cols) === row) { left = Math.min(left, n % cols); right = Math.max(right, n % cols) }
    const waver = Math.min(WAVER_MOST, WAVER * tall), round = ROUND * tall
    const cut: [number, number][] = []
    for (const n of cells) {
      const i = n % cols, j = (n - i) / cols, along = (i - i0) * sx, end = Math.max(0, 1 - Math.min(i - left, right - i) * sx / round)
      // Wavering by the piece's own width across, so that it goes with the cloud.
      const at_ = foot + waver * (0.6 * Math.sin(along / 9 + 1.3) + 0.4 * Math.sin(along / 4.1 + 2.2)) - ROUND_UP * round * end * end
      const past = y0 + j * sy - at_ - SLACK
      if (past > 0) cut.push([n, Math.min(at[n], -STEEP * past)])
    }
    // A leg is a small part of its cloud: where the cut would take much of it, it is its body, and stays.
    if (cut.length <= LEG * cells.length) for (const [n, v] of cut) out[n] = v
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
