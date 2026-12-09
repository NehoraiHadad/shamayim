import { rng } from '../shared/base/core'
import type { ReceiverBrush, ReceiverInk } from '../shared/land/receiverBrush'

/*
 * A crown as the eye sees it from afar: a mass of leaf clumps, dark between and under them, lit on their tops, its edge
 * broken; no outline. Laid in layers, each the same clumps smaller and farther up. Pure: a place and a seed.
 */

export interface CrownAt { x: number; y: number; rx: number; ry: number }
/** A layer: its clumps' size, how far they are moved up and across (of a clump), and how high a clump must stand to be in it (−1 all). */
export interface Layer { size: number; up: number; across?: number; least: number }

/** A crown too small for clumps; the dark between them; the leaves; their tops. */
export const WHOLE: Layer = { size: 1, up: 0, least: -1 }
export const UNDER: Layer = { size: 1.26, up: -0.2, least: -1 }
export const BODY: Layer = { size: 0.94, up: 0.14, least: -1 }
export const TOPS: Layer = { size: 0.52, up: 0.42, least: -0.25 }

/** Clumps by the crown's size (px), at most; a clump's size of its crown's, how far its corners break the edge. */
const MANY = 2.4, MOST = 15, CLUMP = 0.33, BREAK = 0.32
/** From which size (px) a crown is large; a clump's corners in a small crown and in a large one. */
export const LARGE = 2.2
const CORNERS = [6, 9] as const

/** A layer's corners as laid (x, y pairs), and how many each clump lays (0: not in the layer). */
interface Laid { points: Float64Array; counts: Uint8Array }
/**
 * The crowns' layers as laid, by the crown's place, size and seed and the layer: their form never moves (only their inks
 * follow the light), and a town's trees are laid again at every step of the light. Bounded.
 */
const LAID = new Map<string, Laid>()
const MOST_LAID = 4096

/** One crown's clumps, ready to be laid a layer at a time. */
export function foliage(brush: ReceiverBrush, { x, y, rx, ry }: CrownAt, seed: number): (ink: ReceiverInk, alpha: number, layer: Layer) => void {
  const crown = `${x},${y},${rx},${ry},${seed}`, corners = CORNERS[rx < LARGE ? 0 : 1]
  let clumps: { x: number; y: number; high: number; k: number }[] | undefined, own = 0
  const layOut = ({ size, up, across = 0, least }: Layer): Laid => {
    if (!clumps) {
      const random = rng(seed), many = Math.min(MOST, 3 + Math.round(rx * MANY)), turn = random() * 6.28
      own = Math.round(random() * 1e6)
      // One clump in the middle, the rest round it, the lower ones drawn in to the crown's flat foot.
      clumps = Array.from({ length: many }, (_, n) => {
        const a = turn + n * 2.39996, out = n ? 0.34 + 0.36 * Math.sqrt(n / many) + 0.12 * random() : 0.1, dy = Math.sin(a) * out
        return { x: x + Math.cos(a) * out * rx, y: y + (dy > 0 ? dy * 0.72 : dy) * ry, high: -dy, k: CLUMP * (0.82 + 0.36 * random()) }
      })
    }
    const edge = rng(own), points: number[] = [], counts = new Uint8Array(clumps.length)
    for (const [m, c] of clumps.entries()) {
      const at = edge() * 6.28
      if (c.high < least) {
        // Its corners' own numbers go by, so every clump keeps its form in every layer.
        for (let n = 0; n < corners; n++) edge()
        continue
      }
      const w = c.k * rx, h = c.k * ry
      for (let n = 0; n < corners; n++) {
        const a = at + n / corners * Math.PI * 2, k = size * (1 + BREAK * (edge() * 2 - 1))
        points.push(c.x + across * w + Math.cos(a) * w * k, c.y - up * h + Math.sin(a) * h * k)
      }
      counts[m] = corners
    }
    return { points: Float64Array.from(points), counts }
  }
  return (ink, alpha, layer) => {
    const key = `${crown}|${layer.size},${layer.up},${layer.across ?? 0},${layer.least}`
    let laid = LAID.get(key)
    if (!laid) {
      if (LAID.size >= MOST_LAID) LAID.clear()
      LAID.set(key, laid = layOut(layer))
    }
    const path = brush.path(), { points, counts } = laid
    for (let m = 0, p = 0; m < counts.length; m++) {
      if (!counts[m]) continue
      for (let n = 0; n < counts[m]; n++, p += 2) {
        if (n) path.lineTo(points[p], points[p + 1])
        else path.moveTo(points[p], points[p + 1])
      }
      path.closePath()
    }
    brush.fill(ink, alpha)
  }
}
