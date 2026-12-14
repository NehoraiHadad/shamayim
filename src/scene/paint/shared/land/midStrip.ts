import type { NearStripForm } from '../../../model/nearStrip'
import type { MidSpec } from './midForm'
import { holdsOf } from './stripMarks'

/*
 * The near plane's strip as the middle-scale form reads it (`midForm.ts`, `MidSpec.below`), for both hands: its true
 * scale and how face-on it lies from its own ground (`nearStrip.ts`: its distance, its rise toward the eye), and what
 * covers it from its cover classes (`stripMarks.ts`), so the plane's forms carry on down it.
 */

/** The eye's height over the ground at its feet (m): how steeply it looks down at the strip's nearest ground. */
const EYE_M = 2
/** The angle (rad) of the line of sight to the ground at which it lies square to the eye, for this form's steepness. */
const SQUARE = 0.5

/** A strip's grid read at a css px (bilinear between its nodes), its columns spread over `width` from `x0`. */
function reader(form: NearStripForm, x0: number, width: number) {
  const { cols, rows, y0, dy } = form, step = width / Math.max(1, cols - 1)
  return (x: number, y: number, field: ArrayLike<number>) => {
    const gx = Math.min(cols - 1.001, Math.max(0, (x - x0) / step)), gy = Math.min(rows - 1.001, Math.max(0, (y - y0) / dy))
    const c = Math.floor(gx), r = Math.floor(gy), tx = gx - c, ty = gy - r, k = r * cols + c
    const a = field[k] + (field[k + 1] - field[k]) * tx, b = field[k + cols] + (field[k + cols + 1] - field[k + cols]) * tx
    return a + (b - a) * ty
  }
}

/**
 * The strip under `top` (css px) as `MidSpec.below`, and its ground's cover there (`MidSpec.cover`'s rock, scrub, green,
 * open, field); `plane` gives the cover above `top`.
 */
export function stripBelow(form: NearStripForm, top: number, x0: number, width: number, plane: MidSpec['cover']): Pick<MidSpec, 'below' | 'cover'> {
  const read = reader(form, x0, width), n = form.cols * form.rows
  // scrub, stone, grass, green, cleared (`stripMarks.ts`), each a field over the strip's nodes.
  const part = (f: number) => Float32Array.from({ length: n }, (_, k) => holdsOf(form.cover[k]).form[f])
  const scrub = part(0), stone = part(1), green = part(3), cleared = part(4)
  return {
    below: {
      top, bottom: form.y0 + (form.rows - 1) * form.dy,
      metres: (x, y) => Math.max(0.01, read(x, y, form.dist) * form.radPerPx),
      steep: (x, y) => {
        const d = Math.max(1, read(x, y, form.dist)), rise = read(x, y, form.ahead)
        return Math.min(1, Math.max(0, (Math.atan(rise) + Math.atan(EYE_M / d)) / SQUARE))
      },
    },
    cover: (x, y, out) => {
      if (y <= top) return plane(x, y, out)
      out[0] = read(x, y, stone); out[1] = read(x, y, scrub); out[2] = read(x, y, green); out[3] = 1 - read(x, y, cleared); out[4] = 0
    },
  }
}
