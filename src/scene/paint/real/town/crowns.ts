import type { OutsideItem, TreeDesc } from '../../../model/types'
import { rng } from '../../shared/base/core'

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
