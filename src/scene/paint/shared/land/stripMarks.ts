import { COVER } from '../../../../data/land/grid'
import type { NearStripForm } from '../../../model/nearStrip'

/*
 * What the foreground strip's ground holds (`model/nearStrip.ts`), for both hands: each cover class's form as the ground
 * reads it, and the marks standing on it (stones, pebbles, scrub crowns, tufts of grass), each placed on the ground the
 * strip's grid spans and as large as it is at its distance. Pure: seeded by the plane.
 */

/**
 * What each cover class holds, as the ground's form reads it (scrub, stone, grass, green, cleared: `groundForm.ts`), and
 * its marks per m² of ground: stones, pebbles, scrub crowns and tufts of grass. A built yard is cleared ground with a
 * little grit; a field its tilled soil, nothing standing in it; water nothing.
 */
const HOLDS: Record<string, { form: readonly [number, number, number, number, number]; stone: number; gravel: number; scrub: number; tuft: number }> = {
  none: { form: [0.2, 0.3, 0.3, 0.3, 0], stone: 0.06, gravel: 0.6, scrub: 0.01, tuft: 0.05 },
  tree: { form: [0.5, 0.1, 0.3, 0.7, 0], stone: 0.03, gravel: 0.3, scrub: 0.04, tuft: 0.08 },
  shrub: { form: [0.7, 0.4, 0.3, 0.4, 0], stone: 0.12, gravel: 1, scrub: 0.08, tuft: 0.1 },
  grass: { form: [0.1, 0.1, 0.9, 0.5, 0], stone: 0.04, gravel: 0.3, scrub: 0.008, tuft: 0.35 },
  crop: { form: [0, 0, 0.3, 0.4, 0.7], stone: 0, gravel: 0.2, scrub: 0, tuft: 0 },
  built: { form: [0.15, 0.25, 0.3, 0.25, 0.45], stone: 0.02, gravel: 0.6, scrub: 0.006, tuft: 0.04 },
  bare: { form: [0.05, 0.9, 0, 0, 0], stone: 0.5, gravel: 3, scrub: 0.004, tuft: 0.005 },
  snow: { form: [0, 0.2, 0, 0, 0], stone: 0.02, gravel: 0, scrub: 0, tuft: 0 },
  water: { form: [0, 0, 0, 0, 1], stone: 0, gravel: 0, scrub: 0, tuft: 0 },
  wetland: { form: [0.2, 0, 1, 0.8, 0], stone: 0, gravel: 0, scrub: 0.02, tuft: 0.5 },
  moss: { form: [0, 0.3, 0.6, 0.3, 0], stone: 0.1, gravel: 0.5, scrub: 0, tuft: 0.25 },
}
export const holdsOf = (cover: number) => HOLDS[COVER[cover] ?? 'none'] ?? HOLDS.none
/** How many parts of the ground's form a class gives (scrub, stone, grass, green, cleared). */
export const FORMS = 5

export type StripKind = 'gravel' | 'stone' | 'scrub' | 'tuft'
/** A mark on the strip: where its foot stands (css px), its radius (css px), its seed and tone, its ground's green and snow. */
export interface StripMark { x: number; y: number; r: number; s: number; tone: number; green: number; white: number }

/** Each kind's radius on the ground (m): least and most. */
const RADIUS_M = { gravel: [0.015, 0.04], stone: [0.05, 0.2], scrub: [0.22, 0.65], tuft: [0.09, 0.2] } as const
/** The least radius (css px) a mark is drawn at: smaller, it is the ground's grain. */
const LEAST_PX = { gravel: 0.35, stone: 0.45, scrub: 0.7, tuft: 0.8 } as const
/** The most marks a strip lays (all kinds), so a stony ground near the eye is never a carpet of them. */
const MOST_MARKS = 900
/** How much of the marks snow buries (their share kept under whole snow; tufts are buried whole under more than `TUFT_SNOW`). */
const BURIED = 0.3, TUFT_SNOW = 0.3

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
function hash(a: number, b: number): number {
  let h = Math.imul(a * 374761393 + b * 668265263, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Where the strip's marks stand and how large: in each cell of its grid, as many as its ground holds by its cover (per m²
 * of the ground the cell spans), each as large as it is on the ground at its distance; one too small to show is the
 * ground's grain, not a mark. Fewer under snow (`snowAt`, by x); none in a field, a yard of the town or on water. The
 * farther first in each kind's list.
 */
export function stripMarks(form: NearStripForm, arid: number, snowAt: (x: number) => number, x0: number, width: number, top: number,
  seed: number, kinds: readonly StripKind[] = ['gravel', 'tuft', 'stone', 'scrub']): Map<StripKind, StripMark[]> {
  const placed = new Map<StripKind, StripMark[]>(kinds.map((k) => [k, []]))
  const { cols, rows, y0, dy, dist, radPerPx } = form, step = width / Math.max(1, cols - 1)
  let laid = 0
  // Nearest first: the marks a strip can hold go where they are largest.
  for (let r = rows - 2; r >= 0 && laid < MOST_MARKS; r--) for (let c = 0; c < cols - 1; c++) {
    const k = r * cols + c, m = (dist[k] + dist[k + cols]) / 2, mx = m * radPerPx
    const deep = Math.abs(dist[k] - dist[k + cols]) * Math.sqrt(1 + form.ahead[k] ** 2)
    // The ground the cell spans (m²): its breadth by its depth along the ground.
    const area = step * mx * Math.max(deep, dy * mx * 0.5), held = holdsOf(form.cover[k]), cy = y0 + r * dy
    const snow = snowAt(x0 + (c + 0.5) * step)
    const green = clamp01((form.albedo[k * 3 + 1] - (form.albedo[k * 3] + form.albedo[k * 3 + 2]) / 2) / 25 + 0.3)
    kinds.forEach((kind, kk) => {
      const [least, most] = RADIUS_M[kind]
      if (most / mx < LEAST_PX[kind]) return
      const density = kind === 'stone' ? held.stone * (1 + arid) : kind === 'gravel' ? held.gravel * (1 + arid) : kind === 'tuft' ? held.tuft * (1 - 0.7 * arid) : held.scrub
      const buried = kind === 'tuft' ? clamp01(1 - snow / TUFT_SNOW) : 1 - (1 - BURIED) * snow
      const want = density * area * buried
      const count = Math.floor(want) + (hash(seed + 31 * kk, k) < want % 1 ? 1 : 0)
      for (let q = 0; q < count && laid < MOST_MARKS; q++) {
        const id = (k * 4 + kk) * 64 + q, a = hash(seed + 131 * kk, id), b = hash(seed + 977 * kk, id), size = hash(seed + 5 + kk, id)
        const x = x0 + (c + a) * step, y = Math.max(top + 0.5, cy + b * dy)
        const rm = least + (most - least) * size * size, rpx = rm / ((dist[k] + (dist[k + cols] - dist[k]) * b) * radPerPx)
        if (rpx < LEAST_PX[kind]) continue
        placed.get(kind)!.push({ x, y, r: rpx, s: seed + kk * 7919 + id, tone: hash(seed + 17 + kk, id), green, white: snow })
        laid++
      }
    })
  }
  for (const list of placed.values()) list.sort((p, q) => p.y - q.y)
  return placed
}
