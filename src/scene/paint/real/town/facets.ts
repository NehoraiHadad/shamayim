import { smoothstep } from '../../../../domain/smoothstep'
import type { BuildingFaces, FaceTones } from '../../../model/buildingLight'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'

/*
 * A body's faces in the real hand: a box seen a little from one side shows its front and ONE return, never two (the
 * shared bas-relief's two thin returns read as a frame round every block). The return's side and width are the body's
 * own (its facing's turn, else its seed), never the light's, so the geometry holds all day; its tone is that face's own
 * light, so with the sun across the town one body in three or so turns a sunlit return beside a front in the sky's shade,
 * or a shaded one beside a lit front: the city's light and shade, block by block. Screen px.
 */

/** The return's share of the body's width at no turn, and how much more a turned facing shows; its seeded spread. */
const RETURN = .26, TURNED = .36, SPREAD = .12
/** A house under a clay roof is a small cube: it shows its return as wide as its front's half (a village's houses read as
 *  cubes, each with its lit or shaded side). */
const HOUSE_RETURN = .4
/** The return's widest (share of the width, px). */
const RETURN_MAX = .5, RETURN_PX = 7
/** A face's foot darkening with the street's enclosure (as the shared faces). */
const FOOT = .31

export interface Facet { side: -1 | 1; w: number }

/** The return a body shows: −1 its left, 1 its right, and its width (px). */
export function facetOf(f: Pick<BuildingFaces, 'leftWidth' | 'rightWidth'>, seed: number, w: number, house = false): Facet {
  const turn = f.leftWidth - f.rightWidth, r = rng(seed * 61 + 5)
  const u = r(), v = r()
  const side: -1 | 1 = Math.abs(turn) > .01 ? (turn > 0 ? -1 : 1) : (u < .5 ? -1 : 1)
  // The facing's turn (.36·sin, .19 at its widest) widens the return toward its widest.
  const share = Math.min(RETURN_MAX, (house ? HOUSE_RETURN : RETURN) + TURNED * Math.abs(turn) / .19 + SPREAD * (v - .5))
  return { side, w: Math.min(RETURN_PX, w * share) }
}

/** How far a body's faces stand apart at its size (a return reads before a window does). */
export const facetDetail = (w: number, h: number) => smoothstep(1, 3.2, w) * smoothstep(.8, 2.2, h)

function faceFill(ctx: Ctx2D, x: number, y: number, w: number, h: number, face: FaceTones, coarse: BuildingFaces['unresolved'],
  detail: number, eave: number, enclosure: number) {
  const wall = mix(coarse, face.wall, detail)
  const nearGround = detail * smoothstep(1.2, 2.8, h)
  const foot = FOOT * enclosure * nearGround
  const ink = css(mix(wall, face.eave, .15 * nearGround * eave * Math.min(.3, eave / h)))
  const footInk = foot ? css(mix(wall, face.foot, foot)) : ink
  if (footInk === ink) ctx.fillStyle = ink
  else {
    const g = ctx.createLinearGradient(0, y, 0, y + h)
    g.addColorStop(.67, ink)
    g.addColorStop(1, footInk)
    ctx.fillStyle = g
  }
  ctx.fillRect(x, y, w, h)
}

/** The front and the one return of a body (`facet`); `detail` (0–1) its faces' resolution. Returns the front's span. */
export function realFaces(ctx: Ctx2D, x: number, y: number, w: number, h: number, faces: BuildingFaces, facet: Facet,
  detail: number, eave: number, enclosure = 0): [number, number] {
  const coarse = faces.unresolved
  faceFill(ctx, x, y, w, h, faces.front, coarse, detail, eave, enclosure)
  if (!detail) return [x, x + w]
  const rw = facet.w
  if (facet.side < 0) {
    faceFill(ctx, x, y, rw, h, faces.left, coarse, detail, eave, enclosure)
    return [x + rw, x + w]
  }
  faceFill(ctx, x + w - rw, y, rw, h, faces.right, coarse, detail, eave, enclosure)
  return [x, x + w - rw]
}
