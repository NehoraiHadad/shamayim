import type { LayerOf } from '../../../model/types'
import { soften } from '../../shared/base/soften'
import { resampleRows, ROW } from '../../shared/cloud/resampleRows'
import { OVERHEAD_FINE, OVERHEAD_ROWS } from '../../../model/cloudSheetGrid'

/** Sky px over which a step of the model's rows is smoothed into a scale of their own; the least scale. */
const SMOOTH = 16, SMALLEST = 0.06
/** A cover's softness down against across: masses stretch along the horizon, as a deck seen at a slant does. */
const SOFT_DOWN = 0.5

/**
 * The model's uneven grid as a soft one on even rows, ROW px apart: [tone, source, towns' light] each times its cover, and
 * the cover, the quantities that interpolate without dark fringes. `soft`: how far it is spread (px overhead), less toward
 * the horizon, where the rows crowd: far rows stay small puffs.
 */
export function softCover(desc: LayerOf<'cloudSheet'>, soft: number) {
  const { xs, ys } = desc, cols = xs.length, span = ys[ys.length - 1] - ys[0]
  const texels = Array.from({ length: cols * ys.length }, (_, n) => {
    const a = Math.min(1, Math.max(0, desc.alpha[n] ?? 0))
    return [(desc.tone[n] ?? 0) * a, (desc.source?.[n] ?? 1) * a, (desc.city?.weight[n] ?? 0) * a, a]
  })
  const rows = Math.max(2, Math.ceil(span / ROW) + 1), { buf } = resampleRows(texels, cols, ys, rows)
  const { grid, own } = spacings(desc, rows)
  const wide = Math.max(...grid), colPx = (xs[cols - 1] - xs[0]) / (cols - 1), rowPx = span / (rows - 1)
  // Where the model splits its rows (a cellular sheet overhead, `OVERHEAD_FINE`), the cover is spread by its own rows'
  // spacing: as sharp as they resolve it, not blurred by the reach that hid the plain grid's steps. Its scale (the size
  // of its cloud) is the plain grid's, as the sky is.
  const radius = grid.map((s, k) => soft * Math.sqrt(s / wide) * (own[k] / s) ** FINE_SHARP)
  soften(buf, cols, rows, radius.map((r) => r / colPx), radius.map((r) => (SOFT_DOWN * r) / rowPx))
  return { buf, cols, rows, scale: rowScale(grid.map((s) => Math.sqrt(s / wide))) }
}

/** How far a split row's own spacing takes its spread down (a power of the split). */
const FINE_SHARP = 1

/**
 * Each even row's source spacing: its own (`own`), and the plain grid's (`grid`), the rows the model splits overhead
 * (`OVERHEAD_FINE`) taken whole again.
 */
function spacings({ ys, genus }: LayerOf<'cloudSheet'>, out: number) {
  const fine = genus === 'sc' || genus === 'ac' ? OVERHEAD_FINE : 1, y0 = ys[0], span = ys[ys.length - 1] - y0
  const grid: number[] = [], own: number[] = []
  for (let k = 0, r = 0; k < out; k++) {
    const y = y0 + (k * span) / (out - 1)
    while (r + 2 < ys.length && ys[r + 1] < y) r++
    // Both halves of a split interval use the same parent spacing. Using just
    // the first half for the even rows put horizontal bands through dense banks.
    const step = r < OVERHEAD_ROWS ? fine : 1
    const whole = r - (r % step)
    own.push(ys[r + 1] - ys[r])
    grid.push(ys[Math.min(ys.length - 1, whole + step)] - ys[whole])
  }
  return { grid, own }
}

/** Each row's scale by its spacing, smooth down the sky (the model's rows change spacing in steps). */
function rowScale(raw: readonly number[]): number[] {
  const reach = Math.round(SMOOTH / ROW)
  return raw.map((_, r) => {
    const near = raw.slice(Math.max(0, r - reach), r + reach + 1)
    return Math.max(SMALLEST, near.reduce((sum, s) => sum + s, 0) / near.length)
  })
}
