import { hashId } from '../../../../data/landmarks/hash'
import { smoothstep } from '../../../../domain/smoothstep'
import { grainedSheetAlpha, veiledSheetAlpha } from '../../../model/cloudPaintBounds'
import type { LayerOf } from '../../../model/types'
import { deckOpenness } from '../../shared/cloud/deck'
import { ROW } from '../../shared/cloud/resampleRows'
import { cloudGrain, coverOf, makeOf, thickOf } from './grain'
import { softCover } from './softCover'

/*
 * A sheet's density on a raster: the model's coverage (where and how thick) as a soft body, its edge carried in and out by
 * the one grain of all clouds, its undersides cut flat. A closed deck keeps the model's own cover, a veil its mean.
 */

/** Raster px per sky px. */
export const RASTER = 0.5
/** How far over and under a point its underside is looked for, px overhead; how readily a step of cover is one. */
const FOOT = 12, STEP = 1.6
/** How far over its far rim a hole shows its wall, px overhead (the eye looks up at a slant, into the hole), its cover. */
const WALL = 11, WALL_COVER = 0.8
/** A sheet with up to this share of open sky is a deck with holes; from that one on, heaps with sides of their own. */
const DECK_UP_TO = 0.35, HEAPS_FROM = 0.65, CLEAR = 0.1
/** The share of open sky from which a deck has holes with edges of their own, and wholly does. */
const HOLED = [0.004, 0.03] as const
/** How calm the inside of a deck with holes is everywhere. */
const CALM = 0.36
/** The cover under which nothing is drawn; how far a veil's wisps part. */
const LEAST = 0.012, COMBED = 1.6
/** From this cover on no fine edge shows. */
const EDGELESS = 0.97
/** How far a cellular heap's outline (sc, ac) is thrown into heads overhead (sky px, at the noise's ±½), down against across; the least reach drawn. */
const HEADS = 150, THROWN_DOWN = 0.6, LEAST_REACH = 0.5
/** Low over the horizon a cloud is far: the shares of the sky's height from which and over which it has a body of its own. */
const FAR = [0.04, 0.37] as const

export interface SheetField {
  w: number; h: number
  /** Each row's scale: 1 overhead, small far off; how far its clouds are bodies of their own, not the far deck's mean (0–1). */
  scale: Float32Array; near: Float32Array
  /** Drawn opacity 0–1, the model's own soft cover, thickness 0–1, the model's tone 0–1, its source's share, the towns' light 0–1, the noise's bend. */
  alpha: Float32Array; cover: Float32Array; thick: Float32Array; tone: Float32Array; source: Float32Array; city: Float32Array; bend: Float32Array
  /** A hole's far wall, and the straight edge of an underside, 0–1. */
  wall: Float32Array; flat: Float32Array
  /** How open the deck is, 0–1: what is closed keeps the model's own cover and tone. */
  open: number
  /** How far it is one broad body, calm inside, wherever the point (0–1). */
  calm: number
  grain: ReturnType<typeof cloudGrain>
}

export function sheetField(desc: LayerOf<'cloudSheet'>): SheetField {
  const { xs, ys } = desc, width = xs[xs.length - 1] - xs[0], span = ys[ys.length - 1] - ys[0]
  const clear = desc.alpha.reduce((sum, a) => sum + 1 - smoothstep(0, CLEAR, a), 0) / desc.alpha.length
  // A deck with a hole or two is open there: its edge is a cloud's, torn by the grain, not a blur some 50 px wide, which
  // over the dark sky of a dusk made a formless smear of ink round every gap.
  const veiled = desc.lattice === 'high', open = veiled ? 0 : Math.max(deckOpenness(desc), smoothstep(HOLED[0], HOLED[1], clear))
  const kind = makeOf(desc, open)
  const holed = open * (1 - smoothstep(DECK_UP_TO, HEAPS_FROM, clear)), make = { ...kind, calm: CALM * holed }
  const { buf, cols, rows, scale } = softCover(desc, make.soft)
  const w = Math.ceil(width * RASTER) + 1, h = Math.ceil(span * RASTER) + 1, grid = () => new Float32Array(w * h)
  const field: SheetField = { w, h, scale: new Float32Array(h), near: new Float32Array(h), alpha: grid(), cover: grid(), thick: grid(), tone: grid(), source: grid(), city: grid(),
    bend: grid(), wall: grid(), flat: grid(), open, calm: make.calm, grain: cloudGrain(make, hashId(desc.id)) }
  const { alpha, grain } = field, next = cols * 4, colPx = width / (cols - 1), rowPx = span / (rows - 1), thrown: [number, number] = [0, 0]
  const heads = veiled || (desc.genus !== 'sc' && desc.genus !== 'ac') ? 0 : HEADS * open * (1 - make.calm)
  // The rows a point's underside and wall are read from, by its row, made once a raster row (a thrown point changes row
  // from one px to the next); and the throw itself, by place, kept for the sheet while its place and grain stand.
  const offsets = new Int32Array(rows * 3), made = new Int32Array(rows).fill(-1)
  const throws = heads ? thrownOf(desc, make, w, h, width, scale) : null
  for (let j = 0, p = 0; j < h; j++) {
    const gy0 = (j * (rows - 1)) / (h - 1), r0 = Math.min(rows - 2, Math.floor(gy0)), y = j / RASTER
    const size = field.scale[j] = scale[r0], near = field.near[j] = smoothstep(FAR[0], FAR[1], 1 - j / h)
    // A heap's outline thrown into heads, as far as it is near and large (its scale): the model's cell is a block of cover
    // with straight sides, and a cloud has none.
    const reach = heads * near * size * size
    let r = r0, ty = gy0 - r0, row = r * next, under = 0, over = 0, into = 0
    const rowsAt = () => {
      if (made[r] !== j) {
        const rowAt = (px: number) => Math.min(rows - 1, Math.max(0, r + Math.sign(px) * Math.max(1, Math.round((Math.abs(px) * size) / ROW)))) * next - row
        offsets[r * 3] = rowAt(FOOT)
        offsets[r * 3 + 1] = rowAt(-FOOT)
        offsets[r * 3 + 2] = rowAt(WALL)
        made[r] = j
      }
      under = offsets[r * 3]
      over = offsets[r * 3 + 1]
      into = offsets[r * 3 + 2]
    }
    rowsAt()
    grain.row(size)
    const known = throws?.done[j] === 1
    if (throws && reach > LEAST_REACH) throws.done[j] = 1
    for (let i = 0; i < w; i++, p++) {
      let gx = (i * (cols - 1)) / (w - 1)
      if (reach > LEAST_REACH) {
        const at = throws!.at
        if (known) {
          thrown[0] = at[2 * p]
          thrown[1] = at[2 * p + 1]
        } else {
          grain.warp(i / RASTER - width / 2, y, thrown)
          at[2 * p] = thrown[0]
          at[2 * p + 1] = thrown[1]
        }
        gx = Math.min(cols - 1, Math.max(0, gx + (thrown[0] * reach) / colPx))
        const gy = Math.min(rows - 1, Math.max(0, gy0 + (thrown[1] * reach * THROWN_DOWN) / rowPx)), k = Math.min(rows - 2, Math.floor(gy))
        ty = gy - k
        if (k !== r) {
          r = k
          row = r * next
          rowsAt()
        }
      }
      const c = Math.min(cols - 2, Math.floor(gx)), tx = gx - c, n = row + c * 4
      const across = (k: number) => buf[k] + (buf[k + 4] - buf[k]) * tx
      const texel = (k: number) => across(n + k) + (across(n + next + k) - across(n + k)) * ty
      const here = texel(3)
      // Open here and cloud just under: the far wall of a hole (of a deck: a heap's own sides are the model's).
      const rim = holed ? across(n + into + 3) : 0, wall = holed * Math.max(0, rim - here) * smoothstep(0.3, 0.8, rim), a = here + wall * WALL_COVER
      if (a < LEAST) continue
      const sure = Math.max(LEAST, here)
      field.tone[p] = texel(0) / sure
      field.source[p] = here < LEAST ? 1 : texel(1) / sure
      field.city[p] = texel(2) / sure
      alpha[p] = field.cover[p] = here
      if (!open && !veiled) continue
      const x = i / RASTER - width / 2, bend = field.bend[p] = grain.bend(x, y), wisp = grain.wisp(x, y, bend)
      if (veiled) {
        // A veil has no body to carry: its own cover, drawn out in wisps of the same mean.
        alpha[p] = Math.min(1, a * Math.max(0, 1 + COMBED * (1 - a) * (wisp - 0.5)))
        continue
      }
      // An underside: cloud over it, open air under it.
      const flat = Math.min(1, Math.max(0, STEP * (across(n + over + 3) - across(n + under + 3)))), noise = grain.noise(x, y, bend, wisp)
      const far = grainedSheetAlpha(veiledSheetAlpha(here, open), 0.25 + noise / 2, open), fine = near && a < EDGELESS ? grain.fine(x, y, bend) : 0
      alpha[p] = far + near * (here + open * (coverOf(make, a, noise + fine, wisp, flat) - here) - far)
      field.thick[p] = thickOf(make, a, noise, flat)
      field.flat[p] = flat * holed
      field.wall[p] = wall
    }
  }
  return field
}

/** The throws kept (by sheet, its raster, its rows' scales and its grain's make): a few sheets a scene. */
const THROWS = new Map<string, { at: Float64Array; done: Uint8Array }>()
const KEPT_THROWS = 8

/**
 * Where each raster px of a sheet reads its cover from (`grain.warp`, before its reach), as far as it has been read: the
 * same place, rows and grain give the same throw, so a sheet repainted for its light or its drift reads none again.
 */
function thrownOf(desc: LayerOf<'cloudSheet'>, make: { tile: number; along: number }, w: number, h: number, width: number,
  scale: readonly number[]) {
  const key = `${desc.id}|${make.tile},${make.along}|${w}x${h}|${width}|${scale.join(',')}`
  let kept = THROWS.get(key)
  if (!kept) {
    if (THROWS.size >= KEPT_THROWS) THROWS.delete(THROWS.keys().next().value!)
    THROWS.set(key, kept = { at: new Float64Array(2 * w * h), done: new Uint8Array(h) })
  }
  return kept
}
