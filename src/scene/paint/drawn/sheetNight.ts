import { smoothstep } from '../../../domain/smoothstep'
import { addLight } from '../../model/tone'
import type { LayerOf, RGB } from '../../model/types'
import { css, mix, type Ctx2D } from '../shared/base/hand'
import type { CloudInks } from './cloudInks'
import { traceOver, type Frame } from './kit/contour'
import { pigment, valued } from './kit/palette'
import { fieldAt } from './sheetField'
import type { Cut, Eased } from './sheetEdge'

/*
 * A broken sheet by night, as a night print cuts it (Hasui's moonlit clouds): not a smooth wipe but a few flat blocks of value
 * laid one over the other: the shaded feet a block darker, the lit flanks a block lighter, and where the moon is up its
 * light on the tops a last, palest block, on the side of the sky it stands; over a lit town, the bellies of the cloud the
 * town's light reaches a warm block. Every block is where the model's light is (its place in its mass, its own tone, the
 * moon's side, the towns' weight): the hand only cuts it into steps. Pure: the desc, its field and its light.
 */

type Sheet = LayerOf<'cloudSheet'>

/** Sky px per cell of the steps' grid. */
const CELL = 4
/** The fewest points a block's loop keeps: no small islands or holes. */
const LEAST = 24
/** The cells the light is eased over (each way) before it is cut. */
const SOFT = 4
/** The light (0 foot … 1 lit) under which a place is in the foot's block, and over which in the lit one, and the moon's. */
const FOOT = 0.32, LIT = 0.62, CREST = 0.78
/** The ink each block stands for (as `printed` reads a light), the foot's … the crest's. */
const STANDS = [0.12, 0.5, 0.74, 0.95] as const
/** How far down (px) from the field's top the light of a cloud that goes on over it comes in (none of that top is a cloud's
 *  top), and how near under the field's top (px) a cloud must stand to be one that goes on over it. */
const TOP = 110, TOP_NEAR = 12
/** How much lighter (Oklab value) the moonlit inks are cut than the model's own light (the crest's, the flank's), and how silver. */
const MOON_LIFT = { crest: 0.07, flank: 0.035 } as const, SILVER = 0.25
/** The moon's beam and its altitude (degrees) over which it lights the tops whole. */
const MOON_BEAM = [0.004, 0.03] as const, MOON_HIGH = [1, 10] as const
/** The blocks' strengths: the foot's, the lit flank's, the moon's crest; how far the billows bend their edges. */
const STRENGTH = { foot: 0.4, lit: 0.8, crest: 0.85 } as const, BEND = 0.35
/** The towns' light: the weight that is a full warm belly, the share of it laid on the half-tone's ink, the least weight that
 *  shows, the block's strength, how deep (px) the belly is over the cut's underside, the share of the most weight it is laid
 *  over, and the chroma its warm ink takes (a glow, not a stain). */
const TOWN = { full: 0.08, light: 0.6, least: 0.015, strong: 0.4, deep: 22, core: 0.55, gain: 1.8 } as const

/** How far the moon lights the tops (0 none … 1). */
export function moonOf({ lamp }: Sheet): number {
  if (!lamp || lamp.body !== 'moon') return 0
  return smoothstep(MOON_BEAM[0], MOON_BEAM[1], lamp.strength) * smoothstep(MOON_HIGH[0], MOON_HIGH[1], lamp.altitude)
}

/** A night's inks: the lit and the local lifted, silvered, by the moon (`moon` 0 … 1), as far as it is night (`dark`). */
export function moonlit(t: CloudInks, moon: number, dark: number): CloudInks {
  const k = moon * dark
  if (k < 0.01) return t
  const silver = (rgb: RGB, by: number) => valued(mix(rgb, pigment([0.8, 0.84, 0.94], 0, 1), SILVER * k), by * k)
  return { ...t, lit: silver(t.lit, MOON_LIFT.crest), local: silver(t.local, MOON_LIFT.flank) }
}

/**
 * The light the night's blocks are cut from at a px: the model's (`own`, at its place in its mass) bent by the mass's billows
 * (`bend`); where the cloud goes on over the field's top, that top is no cloud's top, and is not lit as one.
 */
export function nightLight(f: Eased['f'], cut: Cut, own: (x: number, y: number) => number, bend: (x: number, y: number) => number): (x: number, y: number) => number {
  return (x, y) => {
    const v = own(x, y) + BEND * bend(x, y)
    if (v <= 0.5 || cut.inside(x, f.y0 + TOP_NEAR) <= 0) return v
    return 0.5 + (v - 0.5) * smoothstep(0, TOP, y - f.y0)
  }
}

/** The light a block stands for, for what is laid over it (a cap, a cloudlet): the block's own, flat. */
export function stepped(u: number, moon: number): number {
  return u < FOOT ? STANDS[0] : u < LIT ? STANDS[1] : u < CREST || moon <= 0.05 ? STANDS[2] : STANDS[3]
}

/**
 * Lays the night's blocks inside `block`: `lightAt` the light at a px (`nightLight`), the moon's
 * strength; the towns' weight on the undersides.
 */
export function nightSteps(ctx: Ctx2D, block: Path2D, desc: Sheet, { f }: Eased, cut: Cut, t: CloudInks, lightAt: (x: number, y: number) => number, moon: number, alpha: number): void {
  const cols = Math.ceil(f.width / CELL) + 1, rows = Math.ceil(f.height / CELL) + 1, frame: Frame = { x: f.x0, y: f.y0, w: f.width, h: f.height }
  const u = new Float32Array(cols * rows), town = new Float32Array(cols * rows)
  let townMost = 0
  for (let j = 0, n = 0; j < rows; j++) {
    const y = f.y0 + (j / (rows - 1)) * f.height, gy = (j / (rows - 1)) * (f.rows - 1)
    for (let i = 0; i < cols; i++, n++) {
      const x = f.x0 + (i / (cols - 1)) * f.width, gx = (i / (cols - 1)) * (f.cols - 1)
      if (cut.inside(x, y) < -8) { u[n] = 0.5; continue }
      u[n] = lightAt(x, y)
      // The towns light the undersides: where the cloud ends a little below.
      if (desc.city && cut.inside(x, y + TOWN.deep) < 0) {
        town[n] = fieldAt(f.city, f.cols, f.rows, gx, gy)
        townMost = Math.max(townMost, town[n])
      }
    }
  }
  // Broad blocks: the light eased first, so no small island or hole of a step is cut.
  blur(u, cols, rows, SOFT)
  blur(u, cols, rows, SOFT)
  const lay = (level: number, below: boolean, ink: RGB, strength: number, grid = u) => {
    const at = below ? grid.map((v) => level - v) : grid.map((v) => v - level), shape = new Path2D()
    traceOver(shape, { cols, rows, at }, 0, frame, LEAST, 2)
    ctx.globalAlpha = alpha * strength
    ctx.fillStyle = css(ink)
    ctx.fill(shape)
  }
  ctx.save()
  ctx.clip(block)
  lay(FOOT, true, t.foot, STRENGTH.foot)
  lay(LIT, false, t.local, STRENGTH.lit)
  if (moon > 0.05) lay(CREST, false, t.lit, STRENGTH.crest * smoothstep(0.05, 0.4, moon))
  if (desc.city && townMost > TOWN.least) {
    const k = Math.min(1, townMost / TOWN.full)
    lay(TOWN.core * townMost, false, pigment(addLight(t.half, desc.city.rgb, TOWN.light * k), 1, TOWN.gain), TOWN.strong * smoothstep(TOWN.least, TOWN.full, townMost), town)
  }
  ctx.restore()
}

/** A box blur of a grid in place, `r` cells each way, along rows then columns. */
function blur(at: Float32Array, cols: number, rows: number, r: number): void {
  const line = new Float32Array(Math.max(cols, rows))
  for (const [count, length, step, stride] of [[rows, cols, 1, cols], [cols, rows, cols, 1]] as const) {
    for (let k = 0; k < count; k++) {
      const base = k * stride
      for (let i = 0; i < length; i++) {
        let sum = 0, n = 0
        for (let d = -r; d <= r; d++) { const m = i + d; if (m >= 0 && m < length) { sum += at[base + m * step]; n++ } }
        line[i] = sum / n
      }
      for (let i = 0; i < length; i++) at[base + i * step] = line[i]
    }
  }
}
