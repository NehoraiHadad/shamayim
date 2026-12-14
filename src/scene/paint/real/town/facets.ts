import { smoothstep } from '../../../../domain/smoothstep'
import type { BuildingFaces, FaceTones } from '../../../model/buildingLight'
import type { RGB } from '../../../model/types'
import { toLinear, toSrgb } from '../../../model/tone'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'
import { snap } from './bodyForm'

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
/**
 * The sky a return loses to the neighbour across its street (the receivers give every wall the same open sky): of the
 * light a wall takes from the sky and the ground alone (the front's, where the sun is off it), this share, so a return in
 * the shade stands darker than its front under any sky (an overcast's, a dusk's), and a sunlit one keeps its sun. Linear.
 */
const RETURN_SKY = .5
/** The return's storey rows (its windows seen edge-on, a dark band a storey): their share of a storey and their depth. */
const ROW = .42, ROW_DEPTH = .34
/** The least return (px) that shows its openings, how much its bays and windows narrow, seen at a slant, and their depth. */
const RETURN_OPEN = 2.6, FORESHORTEN = .65, RETURN_OPEN_DEPTH = .75

/** A body's openings' rhythm (`outsideWindows.openingsOf`): its bay's pitch and its windows' width (px), their height
 *  (share of a storey). */
export interface Openings { bay: number; ww: number; wh: number }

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

/** A return's tone with the sky its street takes off it (`RETURN_SKY`); `own`: the share of the seen colour that is the
 *  wall's (the air over it is not occluded). */
function occluded(ret: RGB, front: RGB, own: number): RGB {
  const k = RETURN_SKY * own
  const one = (i: number) => {
    const r = toLinear(ret[i])
    return toSrgb(Math.max(0, r - k * Math.min(r, toLinear(front[i]))))
  }
  return [one(0), one(1), one(2)]
}

function occludedFace(ret: FaceTones, front: FaceTones, own: number): FaceTones {
  const wall = occluded(ret.wall, front.wall, own)
  return { wall, foot: ret.foot === ret.wall ? wall : occluded(ret.foot, front.foot, own),
    eave: ret.eave === ret.wall ? wall : occluded(ret.eave, front.eave, own) }
}

/**
 * The return's storey rows: its windows seen edge-on, a dark band to each storey (at least a px apart), so the side of
 * a block reads as part of the same building as its front, not a pasted panel. `[x0, x1]`: the return's span. A return
 * wide enough to show its openings (`RETURN_OPEN` px, its storeys apart) shows them as the front does, foreshortened:
 * narrower, closer, in the body's own rhythm (`open`), each a crisp speck on the device's grid (`scale`).
 */
export function returnRows(ctx: Ctx2D, x0: number, x1: number, top: number, foot: number, storeys: number, recess: RGB,
  detail: number, night: number, open?: Openings, scale = 0) {
  const h = foot - top, storey = h / Math.max(1, storeys)
  // A return under a px and a half, or a body not yet resolved into faces, shows none (each row is a fill: they add up over a town).
  if (x1 - x0 < 1.4 || h < 2.4 || detail < .5) return
  if (open && x1 - x0 >= RETURN_OPEN && storey >= .85) {
    const pitch = open.bay * FORESHORTEN, ww = Math.max(.3, open.ww * FORESHORTEN), wh = Math.min(.75, storey * open.wh)
    const a = x0 + .4, z = x1 - .35, n = Math.floor((z - a - ww) / pitch) + 1
    if (n < 1) return
    const lead = (z - a - (n - 1) * pitch - ww) / 2
    ctx.fillStyle = css(recess, RETURN_OPEN_DEPTH * detail * (1 - .7 * night))
    ctx.beginPath()
    for (let k = 0; k < storeys; k++) {
      const wy = top + .7 + k * storey
      if (wy + .5 > foot - .4) break
      const [y, hy] = snap(wy, wh, scale)
      for (let i = 0; i < n; i++) {
        const [x, wx] = snap(a + lead + i * pitch, ww, scale)
        ctx.rect(x, y, wx, hy)
      }
    }
    ctx.fill()
    return
  }
  const pitch = storey * Math.ceil(1.1 / storey), band = Math.max(.35, Math.min(.6, pitch * ROW))
  ctx.fillStyle = css(recess, ROW_DEPTH * detail * (1 - .5 * night))
  // One fill for the return's rows (a fill is the cost, at a thousand returns a town): rows never share a device px
  // (a storey's gap is at least half a px), so the path covers as the rectangles one by one did.
  ctx.beginPath()
  for (let y = top + .7; y + band < foot - .5; y += pitch) ctx.rect(x0 + .15, y, x1 - x0 - .3, band)
  ctx.fill()
}

/** The front and the one return of a body (`facet`); `detail` (0–1) its faces' resolution. Returns the front's span. */
export function realFaces(ctx: Ctx2D, x: number, y: number, w: number, h: number, faces: BuildingFaces, facet: Facet,
  detail: number, eave: number, enclosure = 0, haze = 0): [number, number] {
  const coarse = faces.unresolved
  faceFill(ctx, x, y, w, h, faces.front, coarse, detail, eave, enclosure)
  if (!detail) return [x, x + w]
  const rw = facet.w, own = 1 - haze
  if (facet.side < 0) {
    faceFill(ctx, x, y, rw, h, occludedFace(faces.left, faces.front, own), coarse, detail, eave, enclosure)
    return [x + rw, x + w]
  }
  faceFill(ctx, x + w - rw, y, rw, h, occludedFace(faces.right, faces.front, own), coarse, detail, eave, enclosure)
  return [x, x + w - rw]
}
