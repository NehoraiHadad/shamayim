import { facadeDetail } from '../../model/buildingDetail'
import { receiverMaterial } from '../../model/buildingMaterial'
import type { BuildingFaces } from '../../model/buildingLight'
import type { OutsideItem, RGB, Shine, Tones } from '../../model/types'
import { capDepth, topPlane } from '../shared/town/buildingFaces'
import type { Lamp } from '../shared/town/glyphs/kit'
import { css, mix, type Ctx2D } from '../shared/base/hand'
import { paintTowerWindows } from './outsideWindows'
import type { Alley } from './town/alleys'
import { facetDetail, facetOf, realFaces, returnRows } from './town/facets'
import { dressFaces, finishOf } from './town/material'
import { glassSheen } from './town/glass'
import { albedoOf, alleyShade, capTone, frontForm, ownPlaster, quarryOf, seat, skyShare } from './town/bodyForm'

type Tower = Extract<OutsideItem, { kind: 'tower' }>

/** How far a glass tower's front is drawn to its own grey by day (of a house's). */
const TOWER_GLASS = .6

export function towerSetback(tw: Tower) { return tw.crown === 1 ? Math.min(tw.h * .14, 3.5) : 0 }
function mastHeight(tw: Tower) { return Math.min(5, 1.5 + tw.h * .08) }

export function paintTower(ctx: Ctx2D, tw: Tower, t: Tones, s: Shine, lamps: Lamp[], faces: BuildingFaces, scale: number,
  alley?: Alley, ground?: RGB, haze = 0) {
  const x0 = tw.x - tw.w / 2, top = tw.base - tw.h
  const setback = towerSetback(tw), shaftTop = top + setback
  const podium = tw.full ? Math.min(2.6, tw.h * .12) : 0
  const shaftBase = tw.base - podium
  // A glass shaft keeps more of its sky than a house's windows do: its grey is drawn in less.
  const glazed = receiverMaterial(tw.receiver).glass, glass = glazed ? TOWER_GLASS * (1 - s.night) : 0
  const stone = tw.industrial ? 0 : s.stone ?? 0
  const plain = glass || tw.industrial, quarry = quarryOf(tw.seed)
  const plaster = ownPlaster(faces, albedoOf(tw.seed), { stone: plain ? stone : 0, quarry, glass })
  const f = plain ? plaster : dressFaces(plaster, finishOf(tw.seed, stone, true, quarry), t.mist, haze, stone)
  const facet = facetOf(f, tw.seed, tw.w)
  const block = (x: number, y: number, w: number, h: number) => {
    const detail = facadeDetail(w, h), cap = capDepth(w, h)
    const span = realFaces(ctx, x, y, w, h, f, { side: facet.side, w: facet.w * w / tw.w }, facetDetail(w, h), .18, 0, haze)
    topPlane(ctx, x, y, w, cap, mix(capTone(f, skyShare(s)), f.front.wall, .2))
    frontForm(ctx, x, y, w, y + h, f, t, s, detail, false, false, scale, cap)
    return span
  }
  alleyShade(ctx, alley, t, s)
  const front = block(x0, shaftTop, tw.w, shaftBase - shaftTop)
  if (glazed) glassSheen(ctx, front[0], front[1], shaftTop, shaftBase, x0, x0 + tw.w, tw.seed, t, s)
  if (f.band) {
    const frequency = Math.max(1.5, tw.h / tw.storeys * 2)
    ctx.fillStyle = css(f.band, .33)
    for (let y = shaftTop + 1.2; y < shaftBase - .6; y += frequency) ctx.fillRect(front[0], y, front[1] - front[0], Math.min(.45, .48 / scale))
  }
  if (podium) block(x0 - 1.1, shaftBase, tw.w + 2.2, podium)
  if (setback > 0) block(tw.x - tw.w * .31, top, tw.w * .62, setback + .2)
  seat(ctx, x0 - (podium ? 1.1 : 0), tw.base, tw.w + (podium ? 2.2 : 0), tw.h, f, t, facadeDetail(tw.w, tw.h), ground)
  let tipY = top
  if (tw.crown === 2) {
    tipY -= mastHeight(tw)
    ctx.fillStyle = css(faces.front.wall)
    ctx.fillRect(tw.x - .2, tipY, .4, top - tipY)
  }
  const lit = Math.max(.5, Math.min(1.6, tw.w * (tw.full ? .3 : .24)))
  const edge = Math.max(.4, Math.min(1, tw.w * .2))
  paintTowerWindows(ctx, tw, t, s, lamps, shaftTop, tipY, faces.recess, Math.max(lit, edge) * .85, front, !!glazed, scale)
  if (!glazed) {
    const fd = facetDetail(tw.w, shaftBase - shaftTop)
    if (front[0] > x0 + .01) returnRows(ctx, x0, front[0], shaftTop, shaftBase, tw.storeys, faces.recess, fd, s.night)
    else if (front[1] < x0 + tw.w - .01) returnRows(ctx, front[1], x0 + tw.w, shaftTop, shaftBase, tw.storeys, faces.recess, fd, s.night)
  }
}
