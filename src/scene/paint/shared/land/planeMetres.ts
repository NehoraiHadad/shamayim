import type { Box, PlaneMetres } from '../../../model/types'

/**
 * Metres of the ground a css px spans across at css `x` of a plane's `bounds`, `v` of the way from its crest (0) to its
 * foot (1): the plane's true scale (`PlaneMetres`), read between its samples; `fallback` where the plane carries none.
 */
export function metresAt(metres: PlaneMetres | undefined, bounds: Box, x: number, v: number, fallback: number): number {
  if (!metres) return fallback
  const { cols, rows, at } = metres
  if (cols < 2 || rows < 2) return at[0] ?? fallback
  const u = Math.min(cols - 1, Math.max(0, (x - bounds.x) / Math.max(1, bounds.w) * cols - 0.5))
  const w = Math.min(rows - 1, Math.max(0, v * (rows - 1)))
  const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(w)), fu = u - i, fw = w - j
  const a = at[j * cols + i], b = at[j * cols + i + 1], c = at[(j + 1) * cols + i], d = at[(j + 1) * cols + i + 1]
  return (a + (b - a) * fu) * (1 - fw) + (c + (d - c) * fu) * fw
}
