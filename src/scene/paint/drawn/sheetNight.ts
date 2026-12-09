import { smoothstep } from '../../../domain/smoothstep'
import type { LayerOf, RGB } from '../../model/types'
import { css, mix, type Ctx2D } from '../shared/base/hand'
import type { CloudInks } from './cloudInks'
import { traceOver, type Frame, type Grid } from './kit/contour'
import { pigment, valued } from './kit/palette'
import { sizeAt } from './sheetCap'
import type { SheetField } from './sheetField'

/*
 * A broken sheet by night, as a night print cuts it (Hasui's moonlit clouds): over the night's calm wash, the moon's light
 * is a second printing along the edges of the cloud that face it, its outline offset in toward the mass (so every block of it
 * hangs on a lit edge and follows the cloud's own billows), a paler one inside that on the nearest of them. How much of it
 * there is is the model's: the moon's beam and where it stands. Pure: the desc, its cut and its inks.
 */

type Sheet = LayerOf<'cloudSheet'>
type Outline = { grid: Grid; frame: Frame }

/** The moon's beam that lights the edges fully (a bright full moon high up), and the altitude (degrees) it does so over. */
const MOON_FULL = 0.15, MOON_HIGH = [1, 12] as const
/** The edge's two printings: how deep each is against the hand's size there (least, most px), how much lighter than the
 *  model's own light it is cut (Oklab, at a full moon), its strength; a crest is printed only over this much moon. */
const FLANK = { deep: 0.55, least: 1.5, most: 6, lift: 0.05, strong: 0.85 } as const
const CREST = { deep: 0.22, least: 1, most: 2.5, lift: 0.1, strong: 0.9, from: 0.2 } as const
/** The way in from a lit edge: up, leaning this far (of up) to the moon's side, wholly that far (px) from it across; how far the
 *  billows bend the depth. */
const TOWARD = 0.6, ACROSS = 120, BEND = 0.6
/** How silver the moon's ink is, at most. */
const SILVER = 0.25
/** The fewest points a loop of a printing keeps: no specks. */
const LEAST = 10
/** The rows of the cut at the field's top where an edge is the field's, not the cloud's. */
const FIRST = 3
/** Half the run (px) over which an edge that stays level is the field's cut and not a cloud's top. */
const LEVEL = 12
/** How far the moon lights the edges facing it (0 none … 1 a full moon high up): the model's beam, as it is. */
export function moonOf({ lamp }: Sheet): number {
  if (!lamp || lamp.body !== 'moon') return 0
  return Math.min(1, lamp.strength / MOON_FULL) * smoothstep(MOON_HIGH[0], MOON_HIGH[1], lamp.altitude)
}

/** A night ink silvered by the moon and lifted by `lift` at a full moon (and somewhat under a weak one: an edge, never a mass). */
const silvered = (rgb: RGB, lift: number, moon: number): RGB => valued(mix(rgb, pigment([0.8, 0.84, 0.94], 0, 1), SILVER * moon), lift * (0.4 + 0.6 * moon))

/**
 * The moon's printings along the edges that face it, inside `block`: a place is in one where the cloud ends within its depth
 * toward the moon. `bend` the mass's billows at a px (about 0), which move that depth so the inner edge follows them.
 */
export function moonEdges(ctx: Ctx2D, block: Path2D, f: SheetField, past: Outline, desc: Sheet, t: CloudInks, moon: number, alpha: number, bend: (x: number, y: number) => number): void {
  const lamp = desc.lamp
  if (!lamp || moon < 0.02) return
  for (const step of moon >= CREST.from ? [FLANK, CREST] : [FLANK]) {
    const shape = facing(f, past, lamp, (x, y, gy) => {
      const by = step.deep * sizeAt(f, gy) * (1 + BEND * bend(x, y))
      return Math.min(step.most, Math.max(step.least, by))
    })
    if (!shape) continue
    ctx.save()
    ctx.clip(block)
    ctx.globalAlpha = alpha * step.strong * Math.sqrt(moon)
    ctx.fillStyle = css(silvered(t.lit, step.lift, moon))
    ctx.fill(shape)
    ctx.restore()
  }
}

/** The places of the cut whose edge toward the moon lies within `depth` px, as a path (null none). */
function facing(f: SheetField, { grid, frame }: Outline, lamp: { x: number }, depth: (x: number, y: number, gy: number) => number): Path2D | null {
  const { cols, rows, at } = grid, sx = frame.w / (cols - 1), sy = frame.h / (rows - 1), band = new Float32Array(at.length).fill(-1)
  const read = (i: number, j: number) => {
    // Over the field's top and past its sides the cloud goes on: those edges are the picture's, not the cloud's.
    j = Math.max(0, j)
    i = Math.min(cols - 1, Math.max(0, i))
    if (j > rows - 1) return -1
    const i0 = Math.floor(i), j0 = Math.floor(j), i1 = Math.min(cols - 1, i0 + 1), j1 = Math.min(rows - 1, j0 + 1), u = i - i0, v = j - j0
    const top = at[j0 * cols + i0] + (at[j0 * cols + i1] - at[j0 * cols + i0]) * u, foot = at[j1 * cols + i0] + (at[j1 * cols + i1] - at[j1 * cols + i0]) * u
    return top + (foot - top) * v
  }
  let any = false
  for (let j = 0; j < rows; j++) {
    const y = frame.y + j * sy
    if (y > f.y0 + f.height) break
    const gy = Math.min(f.rows - 1, Math.max(0, ((y - f.y0) / f.height) * (f.rows - 1)))
    for (let i = 0; i < cols; i++) {
      const n = j * cols + i
      if (at[n] <= 0) continue
      // Up, leaning to the moon's side: the moon stands over the horizon, so its light comes down on the tops.
      const x = frame.x + i * sx, ux = TOWARD * Math.tanh((lamp.x - x) / ACROSS), uy = -1, k = Math.hypot(ux, uy)
      const by = depth(x, y, gy)
      const up = j + ((uy / k) * by) / sy
      // An edge in the field's first rows is where the model's field begins, a level line, not a cloud's top.
      const across = i + ((ux / k) * by) / sx
      if (up <= FIRST || read(across, up) > 0) continue
      // A long level edge is the model's field cut straight (its far rows' foot), not a billow's top: no light on it.
      if (read(across - LEVEL / sx, up) <= 0 && read(across + LEVEL / sx, up) <= 0 && read(i - LEVEL / sx, j) > 0 && read(i + LEVEL / sx, j) > 0) continue
      band[n] = at[n]
      any = true
    }
  }
  if (!any) return null
  const shape = new Path2D()
  traceOver(shape, { cols, rows, at: band }, 0, frame, LEAST, 2)
  return shape
}
