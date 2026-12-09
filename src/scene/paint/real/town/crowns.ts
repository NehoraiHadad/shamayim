import type { OutsideItem, Tones, TreeDesc } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'

/*
 * The trees between a town's blocks in the real hand: a hill town seen across a valley (Haifa's Carmel, Jerusalem's
 * ridges) is blocks among dark pine and ficus crowns, not a field of boxes. Half the bodies keep a tree at a corner: by a
 * low body, just behind it, its crown over the roof line and half over the gap beside it (drawn before the body, which
 * covers its trunk); by a taller one, in its yard before it (drawn after it), its crown up the wall as high as the tree
 * is tall; by a far block (a far slope's rows), over its roof line. Sized in the body's storeys (a tree is four to
 * seven), never under a clump that reads. By night (a dark crown on a dark slope) they fade out (`outside`): they would
 * only hide the town's lights. Geometry only, from the body's seed. Pure.
 */

/** The share of bodies with a tree at a corner, and the least body (px wide) that keeps one. */
const SHARE = .55, LEAST_BODY = 1.6
/**
 * A pine's or a ficus's height and crown in storeys of its body (a storey ≈ 3 m: a tree of 12 to 21 m, the Carmel's pines
 * the tallest; its crown 6 to 10 m across); its least and most crown (px). Its crown's depth against its width.
 */
const TALL = [4, 7] as const, WIDE = [2, 3.2] as const, LEAST = 1.4, MOST = 4.2, DEEP = .95
/** By a house of a storey or two (its box holds its roof and its yard's wall), a tree at most this many times its height. */
const HOUSE = 1.9
/** A far block's storey (px), under which its trees are seen over its roof line, and how much of the crown shows there. */
const FAR = 1, FAR_OVER = [.3, .6] as const
/** Of the trees behind a low body, the share kept. */
const BEHIND = .6

type Box = Extract<OutsideItem, { kind: 'box' }>

/** A tree at one of the body's corners: `behind` it (its crown over a low body's roof line), else before its foot. */
export interface Crown { tree: TreeDesc; behind: boolean }

/** The tree at one of the body's corners, if it keeps one. */
export function crownOf(b: Box): Crown | null {
  if (b.beyond || b.w < LEAST_BODY) return null
  const r = rng(b.seed * 41 + 3)
  if (r() >= SHARE) return null
  const side = r() < .5 ? -1 : 1, wide = r(), tall = r(), seed = Math.floor(r() * 1e6)
  const high = b.foot - b.top, storey = high / Math.max(1, b.storeys)
  const w = Math.min(MOST, b.w * .7, HOUSE * high, Math.max(LEAST, storey * (WIDE[0] + (WIDE[1] - WIDE[0]) * wide))), h = w * DEEP
  const x = b.x + side * (b.w / 2 - .1 * w)
  // A far block (its storeys under a px): its yards' trees seen over its roof line, their trunks lost in the rows.
  if (storey < FAR) return { tree: { kind: 'tree', x, base: b.top + h * (1 - FAR_OVER[0] - (FAR_OVER[1] - FAR_OVER[0]) * tall), w, h, seed }, behind: true }
  const crest = b.foot - Math.min(HOUSE * high, storey * (TALL[0] + (TALL[1] - TALL[0]) * tall))
  // Over a low body's roof the crown stands behind it (fewer: a row of low roofs is not a hedge); by a taller one, in its
  // yard before it, its crown as high up the wall as the tree is tall (over the nearer row that hides the yard).
  const behind = crest < b.top - .2 * h
  if (behind && r() >= BEHIND) return null
  return { tree: { kind: 'tree', x, base: Math.min(b.foot, crest + h), w, h, seed }, behind }
}

/** The crown's lumps (of its radii: across, up, size) round its middle, and its lit tops' (each side's) offset and size. */
const LUMPS = [[-.42, .12, .7], [.4, .18, .66], [.05, -.32, .72]] as const
const TOP = { across: .3, up: -.34, size: .55 }
/** The lit tops' strength in the side light, and under an even sky. */
const LIT = .75, EVEN = .35

/**
 * A crown among the blocks, at its few px: a dark body of three lumps (its edge broken, no outline), its tops lit on each
 * side as far as the light comes from that side (`l`, `glyphLight`: 1 from the left … −1 from the right), under an even sky a
 * little on both. Cheap:
 * five ellipses (the foliage brush is for the trees one looks at). Its form by its seed alone.
 */
export function paintCrownMark(ctx: Ctx2D, tr: TreeDesc, t: Pick<Tones, 'green' | 'greenLit' | 'shade'>, l: number) {
  const rx = tr.w / 2, ry = tr.h / 2, cx = tr.x, cy = tr.base - ry, k = .85 + .3 * rng(tr.seed)()
  ctx.fillStyle = css(mix(t.green, t.shade, .25))
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx * .8, ry * .8, 0, 0, Math.PI * 2)
  for (const [ax, ay, size] of LUMPS) {
    ctx.moveTo(cx + ax * rx * k + rx * size, cy + ay * ry)
    ctx.ellipse(cx + ax * rx * k, cy + ay * ry, rx * size, ry * size, 0, 0, Math.PI * 2)
  }
  ctx.fill()
  for (const side of [-1, 1]) {
    ctx.fillStyle = css(t.greenLit, LIT * Math.max(0, -side * l) + EVEN * (1 - Math.abs(l)))
    ctx.beginPath()
    ctx.ellipse(cx + side * TOP.across * rx, cy + TOP.up * ry, rx * TOP.size, ry * TOP.size * .8, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}
