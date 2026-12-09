import { linearRgbToSrgb, shadeLinearRgb } from '../../../model/landRadiance'
import { fieldSample, shadowBeam, skyLight, type FieldSample } from '../../../model/planeField'
import { TEXEL } from '../../../model/planeBands'
import { labOf, rgbOfLab } from '../../../model/tone'
import type { RGB } from '../../../model/types'
import { smoothstep } from '../../../../domain/smoothstep'
import { fractal } from '../../shared/base/core'
import { samplePlaneTexel, type PlaneTexelCtx } from '../../shared/land/planeTexel'
import { traceFacets } from '../kit/contour'
import { ease } from '../kit/ease'
import { distances } from '../kit/distance'
import type { Tier } from '../kit/lines'
import { skied } from '../kit/palette'
import { aired } from './air'
import { frameOf, type Ground } from './pots'

/*
 * The shade blocks: the model's own light on the plane (sun on the slope's facing, moon and sky) read where the land truly
 * lies, cut where the slopes turn from the sun: a hillside's shade side runs from its ridge or spur down to the foot or the
 * next fold, as far as the land's own relief makes one. A plane of little relief takes no shade block (its light is even);
 * islands under the least area go back to the block round them, and every block is knife-edged. Its ink is the pot's base
 * ink stepped in value only (same hue), by the model's own step or at least a visible one while the sun is in the beam.
 * Every beam gets its own inks on the same shapes.
 */

/**
 * The blocks: base, lit, shade. The base is the lit side as the plate prints it; a lit block of its own read as pale
 * stains, so none is cut. Which tiers take a shade block at all.
 */
export const BASE = 0, LIT = 1, SHADE = 2
/*
 * The far plane takes its shade side too: its mountains' flanks turn from the sun as the near hills' do, and the light
 * moving over them through the day is what the print shows of the hour (Yoshida's and Hasui's mid-distance ranges carry
 * a shade block); the back plane stays one flat block in its air.
 */
const SHADED: Readonly<Record<Tier, boolean>> = { near: true, far: true, back: false }
/**
 * The relief that makes a shade side: the spread of the plane's light (its 80th less its 20th percentile, against its mean;
 * the sky's even light is in it, so a steep sunny hillside spreads it by a tenth or so) under which no block is cut, and at
 * which the most is; the most of the plane it may hold; where between the mean and the
 * dark the cut stands, as a share of the spread (the turn of the slope from the sun is the steepest fall of its light, at
 * the mean, so the edge runs down the ridge or the spur).
 */
const RELIEF = { least: 0.045, full: 0.12 } as const, MOST = 0.46, TURN = 0.2
/**
 * A run of shade is a hillside's when it reaches within this depth of the ridge (share of the plane's depth). Down the
 * hillside the cut is drawn in by this much of the spread at the foot (a little: the land flattens toward the foot and takes
 * more of the sky), but never closed to a point: the run ends in a bokashi wipe toward the foot (`WIPE`). The least
 * half-width of a run across the slope (cells); the longest a run may be against its mean width (a longer one is a ruled
 * strip or a tongue, not a hillside's side).
 */
const RIDGE = 0.15, TAPER = 0.3, NARROW = 1, LONG = 2.4
/** The wipe at a run's foot: where it starts down the run (share of its depth), and how far past its foot it reaches (px). */
const WIPE = { from: 0.4, past: 1 } as const
/** The least step of value (Oklab, a share of the base's) a lit and a shade block take in full sun; their chroma against the base's. */
const STEP = { lit: 0.06, shade: -0.16 } as const, CHROMA = { lit: 1.02, shade: 0.88 } as const
/** The cool a shade block's ink leans to (Oklab b, at full sun): the print's shade is a blue-violet of the block's hue. */
const COOL = -0.018
/** The step of value (Oklab) at which a block shows in full. */
const SHOWN = 0.04
/** The least area a block keeps (cells, and share of the plane), the reach its outline is eased over (cells), the least points of a shape. */
const AREA = 40, AREA_SHARE = 0.025, SOFT = 1, LEAST_SHAPE = 6
/** How far a block's knife facets may stand off its traced edge (px). */
const FACET = 2.2
/** The light's ease across (cells); how far its edge swings either way at the foot (px), and the noise's scale (px across, down). */
const ACROSS = 3, FACETS = { px: 32, across: 40, down: 9, lean: 14 } as const, SEED = 9137

interface Light extends FieldSample { n: number }
/** A block: its outline (none for the base), its inks by target and pot, the clear air in front of it, how plainly it shows by target (0 … 1). */
interface Level { path: Path2D | null; inks: RGB[][]; air: number; shown: number[] }
/** A shade run's foot, wiped toward the base block: across (px), and down from where the wipe starts to where it ends (px). */
export interface Wipe { x0: number; x1: number; y0: number; y1: number }
/** Each block, the light of every cell, how far in from the shade block's edge each cell lies (cells; below 0 outside), the shade runs' wipes. */
export interface Shading { levels: (Level | null)[]; levelAt: Uint8Array; light: Float32Array; inside: Float32Array; wipes: Wipe[] }

const lum = (rgb: RGB) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]

export function shadingOf(t: PlaneTexelCtx, ground: Ground, tier: Tier, paired: boolean): Shading {
  const { litField: f } = t, { light, fields } = lightOn(t, ground), { levelAt: cells, wipes } = levelsOf(t, ground, light, tier)
  const bands = SHADED[tier] ? 0 : airBands(t, ground, fields[3], cells), ids = Array.from({ length: NEARER + bands }, (_, v) => v)
  // Each block's outline is its cells eased; a place is in the block its outline holds, so marks and inks follow the cut edge.
  const soft = ids.map((v) => (v === BASE || !cells.includes(v) ? null : softened(t, cells, v))), levelAt = new Uint8Array(cells.length)
  soft.forEach((at, v) => at?.forEach((k, n) => { if (k > 0.5) levelAt[n] = v }))
  const inside = soft[SHADE] ? distances({ cols: t.wPx, rows: t.hPx, at: soft[SHADE]!.map((k) => k - 0.5) }).at : new Float32Array(cells.length).fill(-1)
  const lights = ids.map((): Light => ({ ...fieldSample(), n: 0 }))
  for (let n = 0; n < light.length; n++) {
    if (!ground.on[n]) continue
    const l = lights[levelAt[n]]
    l.n++
    l.sVis += fields[0][n]
    l.mVis += fields[1][n]
    l.vSky += fields[2][n]
    l.haze += fields[3][n]
    l.glow! += fields[4][n]
  }
  const cut = lights.map((l) => (l.n ? { n: l.n, sVis: l.sVis / l.n, mVis: l.mVis / l.n, vSky: l.vSky / l.n, haze: l.haze / l.n, glow: l.glow! / l.n } : null))
  if (!cut[BASE]) cut[BASE] = cut.find((c) => c) ?? { ...fieldSample(), glow: 0, n: 0 }
  // One air for the plane's blocks of light, cut in one wood (the air is in the base ink); a nearer ground's block its own.
  const air = cut.map((l, v) => Math.round((v >= NEARER && l ? l : cut[BASE]!).haze * 20) / 20)
  const beams = paired ? [f.eSun, shadowBeam(f)] : [f.eSun], inks = beams.map((beam) => inksOf(t, ground, cut, beam, air, tier))
  // A block whose ink is (nearly) the base's shows no edge and takes no hatches: no outline of a shade that is not there.
  const shown = (v: number) => inks.map((by) => Math.min(1, Math.abs(labOf(by[v][0]).l - labOf(by[BASE][0]).l) / SHOWN))
  return { levelAt, light, inside, wipes, levels: cut.map((l, v) => l && { path: soft[v] ? outlined(t, soft[v]!) : null, inks: inks.map((by) => by[v]), air: 1 - air[v], shown: shown(v) }) }
}

/** The light of every cell against the plane's mean, where it truly lies, and the four fields it comes from. */
function lightOn(t: PlaneTexelCtx, { pots, label, on }: Ground) {
  const { wPx: cols, hPx: rows, litField: f, bounds } = t, cells = cols * rows
  const fields = [0, 1, 2, 3, 4].map(() => new Float32Array(cells)), light = new Float32Array(cells)
  const s = { ...fieldSample(), rho: [0, 0, 0] as [number, number, number] }, sun = lum(f.eSun), moon = lum(f.eMoon), sky = lum(f.eSky)
  let sum = 0, held = 0
  for (let j = 0, n = 0; j < rows; j++) for (let i = 0; i < cols; i++, n++) {
    samplePlaneTexel(t, i, bounds.x + (i + 0.5) * TEXEL, bounds.y + (j + 0.5) * TEXEL, pots[label[n]].rho, s)
    fields[0][n] = s.sVis
    fields[1][n] = s.mVis
    fields[2][n] = s.vSky
    fields[3][n] = s.haze
    fields[4][n] = s.glow ?? 0
    light[n] = sun * s.sVis + moon * s.mVis + sky * s.vSky
    if (!on[n]) continue
    sum += light[n]
    held++
  }
  const mean = Math.max(1e-9, sum / Math.max(1, held))
  for (let n = 0; n < cells; n++) light[n] /= mean
  // The model's light steps from column to column of its own field: eased wide across, so a shade side is a hillside's
  // and not one column's, then its edge broken into the knife's facets (`warped`).
  ease(light, cols, rows, Array<number>(rows).fill(ACROSS), Array<number>(rows).fill(0.7))
  return { light: warped(t, light), fields }
}

/**
 * The light read a little to one side or the other, by a noise that runs down the slope in short facets and swings wider
 * toward the foot: a field that varies only across (a hillside lit from one side) would cut a plumb line; read so, its
 * edge is a run of facets that lean and step as a knife's would.
 */
function warped({ wPx: cols, hPx: rows, bounds, crestY, footY, seed }: PlaneTexelCtx, light: Float32Array): Float32Array {
  const out = new Float32Array(light.length)
  for (let j = 0, n = 0; j < rows; j++) for (let i = 0; i < cols; i++, n++) {
    const x = bounds.x + (i + 0.5) * TEXEL, y = bounds.y + (j + 0.5) * TEXEL
    const deep = Math.min(1, Math.max(0, (y - crestY[i]) / Math.max(1, footY[i] - crestY[i])))
    // The side of a hill's shade leans out toward the lit side down the slope, as a ridge's spur falls away from its peak.
    const g = light[j * cols + Math.min(cols - 1, i + 3)] - light[j * cols + Math.max(0, i - 3)], lean = -Math.sign(g) * Math.min(1, Math.abs(g) / 0.04)
    const swing = (2 * fractal(SEED + seed, x, y, 1 / FACETS.across, 1 / FACETS.down, 3) - 1) * FACETS.px * (0.65 + 0.35 * deep) + FACETS.lean * lean * deep
    const at = Math.min(cols - 1, Math.max(0, i + swing / TEXEL)), k = Math.min(cols - 2, Math.floor(at)), f = at - k
    out[n] = cols > 1 ? light[j * cols + k] * (1 - f) + light[j * cols + k + 1] * f : light[n]
  }
  return out
}

/**
 * Each cell's block. The shade is where the light falls past the slope's turn from the sun, as much of it as the relief
 * makes, and only as a hillside's side is: a run that hangs from the ridge, never a pool in mid-slope or a tongue up from
 * the foot; its sides are the light's own iso-line at a cut drawn in downhill (`TAPER`), so they run along the spur or the
 * fold and close toward the foot, never down a plumb line the flat ground does not have. Slivers narrower than the least width are cut away, islands
 * under the least area go to the block round them. Above the crest each column takes the block under it, so a shade side
 * that meets the skyline runs up into the key line and leaves no lit strip under it.
 */
function levelsOf(t: PlaneTexelCtx, { on }: Ground, light: Float32Array, tier: Tier): { levelAt: Uint8Array; wipes: Wipe[] } {
  const levelAt = new Uint8Array(light.length), held = light.filter((_, n) => on[n]).sort(), wipes: Wipe[] = []
  const q = (k: number) => held[Math.min(held.length - 1, Math.floor(k * held.length))] ?? 1
  const spread = q(0.8) - q(0.2), relief = smoothstep(RELIEF.least, RELIEF.full, spread)
  if (!SHADED[tier] || !held.length || relief <= 0) return { levelAt, wipes }
  // The turn below the mean, and never more of the plane than the relief allows; drawn in toward the foot.
  const low = Math.min(1 - TURN * spread, q(MOST * relief))
  const { wPx: cols, hPx: rows, bounds, crestY, footY } = t
  const depth = (n: number) => {
    const i = n % cols, y = bounds.y + (Math.floor(n / cols) + 0.5) * TEXEL
    return Math.min(1, Math.max(0, (y - crestY[i]) / Math.max(1, footY[i] - crestY[i])))
  }
  const dark = opened(cols, Uint8Array.from(light, (v, n) => (on[n] && v < low - TAPER * spread * depth(n) ? 1 : 0)), NARROW)
  for (const run of runs(cols, rows, dark)) {
    if (run.reduce((most, n) => Math.min(most, depth(n)), Infinity) > RIDGE) continue
    let i0 = cols, i1 = 0, j0 = rows, j1 = 0
    for (const n of run) {
      const i = n % cols, j = (n - i) / cols
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j)
    }
    // A run far longer down the slope than it is wide is a strip or a tongue: the print leaves the hillside lit there.
    const long = j1 - j0 + 1, wide = run.length / long
    if (long > LONG * wide) continue
    for (const n of run) levelAt[n] = SHADE
    const top = bounds.y + j0 * TEXEL, foot = bounds.y + (j1 + 1) * TEXEL
    wipes.push({ x0: bounds.x + i0 * TEXEL, x1: bounds.x + (i1 + 1) * TEXEL, y0: top + WIPE.from * (foot - top), y1: foot + WIPE.past })
  }
  for (let i = 0; i < cols; i++) {
    const top = Math.max(0, Math.min(rows - 1, Math.floor((crestY[i] - bounds.y) / TEXEL) + 1))
    for (let j = 0; j < top; j++) levelAt[j * cols + i] = levelAt[top * cols + i]
  }
  const least = Math.max(AREA, AREA_SHARE * held.length)
  for (let pass = 0; pass < 2; pass++) islands(cols, rows, levelAt, least)
  return { levelAt, wipes }
}

/** A mask with every run narrower than `reach` cells either side (across the slope) cut away: eroded, then grown back. */
function opened(cols: number, mask: Uint8Array, reach: number): Uint8Array {
  const pass = (from: Uint8Array, all: boolean) => Uint8Array.from(from, (_, n) => {
    const i = n % cols
    for (let d = -reach; d <= reach; d++) {
      const k = Math.min(cols - 1, Math.max(0, i + d)), w = from[n - i + k]
      if (all ? !w : w) return all ? 0 : 1
    }
    return all ? 1 : 0
  })
  return pass(pass(mask, true), false)
}

/** The connected runs (four ways) of a mask's set cells. */
function runs(cols: number, rows: number, mask: Uint8Array): number[][] {
  const seen = new Uint8Array(mask.length), out: number[][] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    const run: number[] = [], stack = [start]
    seen[start] = 1
    while (stack.length) {
      const n = stack.pop()!, i = n % cols, j = (n - i) / cols
      run.push(n)
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, jj = j + dj, m = jj * cols + ii
        if (ii < 0 || jj < 0 || ii >= cols || jj >= rows || !mask[m] || seen[m]) continue
        seen[m] = 1
        stack.push(m)
      }
    }
    out.push(run)
  }
  return out
}

/** Every connected run of one block smaller than `least` cells takes the block most of its rim stands in. */
function islands(cols: number, rows: number, levelAt: Uint8Array, least: number) {
  const seen = new Uint8Array(levelAt.length), stack: number[] = []
  for (let start = 0; start < levelAt.length; start++) {
    if (seen[start]) continue
    const v = levelAt[start], run: number[] = [], rim = [0, 0, 0]
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const n = stack.pop()!, i = n % cols, j = (n - i) / cols
      run.push(n)
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, jj = j + dj
        if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue
        const m = jj * cols + ii
        if (levelAt[m] !== v) rim[levelAt[m]]++
        else if (!seen[m]) { seen[m] = 1; stack.push(m) }
      }
    }
    if (run.length >= least || !(rim[0] + rim[1] + rim[2])) continue
    const to = rim.indexOf(Math.max(...rim))
    for (const n of run) levelAt[n] = to
  }
}

/**
 * A far plane is one block of one air, but its ground is not all at its ridge's distance: a low shore or plain under the
 * ridge (the Lisan under Moab) is nearer, and in the ridge's ink the water beside it read as torn patches on the
 * mountain. Its cells as much nearer than their own ridge as `AIR_STEP` of the model's haze (the farthest of their
 * column) are cut as a block of their own, in their own air, up to `AIR_BANDS` of them; islands under the least area
 * go back to the block round them.
 */
const AIR_STEP = 0.12, AIR_BANDS = 2
/** How far each nearer block turns from its tier's air to the near plane's (a print's clear step toward the eye). */
const BAND_TURN = 0.45
/** The first nearer ground's block. */
const NEARER = 3

function airBands(t: PlaneTexelCtx, { on }: Ground, haze: Float32Array, levelAt: Uint8Array): number {
  const { wPx: cols, hPx: rows } = t, ridge = new Float32Array(cols)
  let held = 0
  for (let n = 0; n < haze.length; n++) if (on[n]) { ridge[n % cols] = Math.max(ridge[n % cols], haze[n]); held++ }
  if (!held) return 0
  const least = Math.max(AREA, AREA_SHARE * held)
  let bands = 0
  for (let n = 0; n < haze.length; n++) {
    const k = on[n] ? Math.min(AIR_BANDS, Math.floor((ridge[n % cols] - haze[n]) / AIR_STEP)) : 0
    if (k > 0) {
      levelAt[n] = NEARER + k - 1
      bands = Math.max(bands, k)
    }
  }
  // From the nearest band out, a run too small for a block of its own goes to the next farther one.
  for (let k = bands; k > 0; k--) {
    const v = NEARER + k - 1
    for (const run of runs(cols, rows, Uint8Array.from(levelAt, (l) => (l === v ? 1 : 0)))) {
      if (run.length < least) for (const n of run) levelAt[n] = k > 1 ? v - 1 : BASE
    }
  }
  return levelAt.some((l) => l >= NEARER) ? bands : 0
}

function softened(t: PlaneTexelCtx, levelAt: Uint8Array, v: number): Float32Array {
  const at = Float32Array.from(levelAt, (l) => (l === v ? 1 : 0))
  ease(at, t.wPx, t.hPx, Array<number>(t.hPx).fill(SOFT), Array<number>(t.hPx).fill(SOFT * 0.7))
  return at
}

function outlined(t: PlaneTexelCtx, at: Float32Array): Path2D {
  const path = new Path2D()
  traceFacets(path, { cols: t.wPx, rows: t.hPx, at }, 0.5, frameOf(t), LEAST_SHAPE, FACET)
  return path
}

/** The inks of every block and pot under one beam: the base the model's, the others its value stepped, hue held. */
function inksOf({ litField: f }: PlaneTexelCtx, { pots }: Ground, cut: readonly (Light | null)[], beam: RGB, airs: readonly number[], tier: Tier): RGB[][] {
  const air = airs[BASE], labOn = (rho: RGB, l: Light, by = air) =>
    labOf(linearRgbToSrgb(shadeLinearRgb(rho, beam, f.eMoon, skyLight(f, l.glow), l.sVis, l.mVis, l.vSky, f.yHorizon, by, f.hazeLin)))
  // How much the sun is the light here: none in a cloud's shadow or at night, where no step is made that the model does not make.
  const sunny = smoothstep(0.25, 0.65, lum(beam) / Math.max(1e-6, lum(beam) + lum(f.eSky) + lum(f.eMoon)))
  const sky = linearRgbToSrgb(f.hazeLin)
  return cut.map((l, v) => pots.map(({ rho }) => {
    // A nearer ground's block: the base's ink in its own air, a step of the hand's air toward the near plane's each.
    if (l && v >= NEARER) return aired(skied(rgbOfLab(labOn(rho, l, airs[v])), 0, airs[v]), tier, sky, 1 - BAND_TURN * (v - NEARER + 1))
    const base = labOn(rho, cut[BASE]!)
    if (!l || v === BASE) return aired(skied(rgbOfLab(base), 0, air), tier, sky)
    const own = labOn(rho, l), least = (v === LIT ? STEP.lit : STEP.shade) * base.l * sunny
    const step = v === LIT ? Math.max(own.l - base.l, least) : Math.min(own.l - base.l, least), k = v === LIT ? CHROMA.lit : CHROMA.shade
    const cool = v === SHADE ? COOL * sunny : 0
    return aired(skied(rgbOfLab({ l: Math.min(1, Math.max(0, base.l + step)), a: base.a * k, b: base.b * k + cool }), 0, air), tier, sky)
  }))
}
