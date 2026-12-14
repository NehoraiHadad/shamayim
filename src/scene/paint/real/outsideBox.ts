import { facadeDetail } from '../../model/buildingDetail'
import { receiverMaterial } from '../../model/buildingMaterial'
import type { BuildingFaces, accessoryTones } from '../../model/buildingLight'
import type { RGB, Shine, Tones } from '../../model/types'
import { capDepth, topPlane } from '../shared/town/buildingFaces'
import { rng } from '../shared/base/core'
import type { Lamp } from '../shared/town/glyphs/kit'
import { mix, type Ctx2D } from '../shared/base/hand'
import { openingsOf, paintBoxWindows, type Box } from './outsideWindows'
import { roofForm, solarHeater, tileRoof, tileTooth } from './outsideRoof'
import type { Alley } from './town/alleys'
import { facetDetail, facetOf, realFaces, returnRows } from './town/facets'
import { clayOf, dressFaces, finishOf } from './town/material'
import { balconies } from './town/balconies'
import { clutterTones, roofClutter } from './town/roofClutter'
import { albedoOf, alleyShade, capTone, dulledClay, frontForm, ownPlaster, quarryOf, seat, skyShare } from './town/bodyForm'

/** The least width (px) of a flat roof that shows its solar heater: on a smaller one it is a dot of blue, not a heater. */
const HEATER_LEAST = 6
/** A return's openings against its own wall's light (sRGB, before the street's shade on it, `town/facets`). */
const RETURN_DARK = .5
/** The device px a px from which a return's openings are drawn as crisp specks (a half-px speck is a device px). */
const CRISP_SCALE = 1.8
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k]

export function paintBoxGeometry(ctx: Ctx2D, b: Box, t: Tones, s: Shine,
  f: BuildingFaces, accessories: ReturnType<typeof accessoryTones> | null, tint = 0, haze = 0): [number, number] {
  const x0 = b.x - b.w / 2, h = b.foot - b.top
  const detail = facadeDetail(b.w, h)
  // A far block's cap fades with its facade: at a px tall its roof is no pale bar over the wall.
  const cap = detail && b.roof !== 'tile' ? capDepth(b.w, h) * Math.min(1, 3 * detail) : 0
  const enclosure = b.neighbours ?? 0
  // Paint the facade behind the top's coverage so there is no translucent
  // seam between two separately antialiased, subpixel surfaces.
  const front = realFaces(ctx, x0, b.top, b.w, h, f, facetOf(f, b.seed, b.w, b.roof === 'tile'), facetDetail(b.w, h), b.roof === 'tile' ? .42 : .20, enclosure, haze)
  const capped = capTone(f, skyShare(s))
  if (cap) topPlane(ctx, x0, b.top, b.w, cap, capped)
  if (!cap && b.roof === 'tile' && f.tile) tileRoof(ctx, x0, b.top, b.w, f.tile, s, t, f.tileBase ?? f.tile[0], detail, roofForm(b.seed),
    f.front.wall)

  if (b.heater && b.w > HEATER_LEAST && accessories) solarHeater(ctx, x0 + b.w * (.3 + .4 * tint), b.top, accessories, b.w, cap ? capped : f.top)
  else if (b.roof !== 'tile') roofClutter(ctx, x0, b.top, b.w, b.seed, clutterTones(capped, f.front.wall, t.deep), detail)
  return front
}

export function paintBox(ctx: Ctx2D, b: Box, t: Tones, s: Shine, lamps: Lamp[], faces: BuildingFaces,
  accessories: ReturnType<typeof accessoryTones> | null, scale: number, alley?: Alley, tooth?: () => void, ground?: RGB, haze = 0) {
  const r = rng(b.seed), tint = r()
  const x0 = b.x - b.w / 2
  const walls = { stone: s.stone ?? 0, quarry: quarryOf(b.seed), glass: receiverMaterial(b.receiver).glass ? 1 - s.night : 0 }
  // A dressed body takes its stone in its finish (on its surface, under its air); a glass front keeps the plain tint.
  const plaster = ownPlaster(faces, albedoOf(b.seed), walls.glass ? walls : { ...walls, stone: 0 })
  const own = dulledClay(walls.glass ? plaster
    : dressFaces(plaster, finishOf(b.seed, walls.stone, false, walls.quarry, b.roof === 'tile'), t.mist, haze, walls.stone,
      clayOf(b.seed)), s)
  alleyShade(ctx, alley, t, s)
  const front = paintBoxGeometry(ctx, b, t, s, own, accessories, tint, haze)
  if (tooth && b.roof === 'tile' && own.tile) tileTooth(ctx, x0, b.top, b.w, tooth, roofForm(b.seed))
  // The light's form over the geometry (the masks of the building checks take the geometry alone).
  const h = b.foot - b.top, detail = facadeDetail(b.w, h)
  frontForm(ctx, x0, b.top, b.w, b.foot, own, t, s, detail, b.roof === 'tile' && !!own.tile, false, scale,
    b.roof === 'tile' ? 0 : capDepth(b.w, h) * Math.min(1, 3 * detail))
  seat(ctx, x0, b.foot, b.w, h, own, t, detail, ground, scale)
  const warm = mix(mix(t.wall, t.stone, .1 + .45 * tint), t.win, .9)
  paintBoxWindows(ctx, b, t, s, lamps, r, warm, faces.recess, t.win, scale, front)
  const fd = facetDetail(b.w, h)
  // The return's openings a step under its own wall: that wall is already in its street's shade, as dark as the recess's
  // own light, so the recess alone vanished on it.
  // (Under a device px of their own, dpr 1, they stay the recess's soft rows they were.)
  const crisp = scale >= CRISP_SCALE, open = crisp ? openingsOf(b.seed) : undefined
  const dark = (c: RGB) => crisp ? mix(faces.recess, scaled(c, RETURN_DARK), 1 - s.night) : faces.recess
  if (front[0] > x0 + .01) returnRows(ctx, x0, front[0], b.top, b.foot, b.storeys, dark(own.left.wall), fd, s.night, open, scale)
  else if (front[1] < x0 + b.w - .01) {
    returnRows(ctx, front[1], x0 + b.w, b.top, b.foot, b.storeys, dark(own.right.wall), fd, s.night, open, scale)
  }
  if (b.roof !== 'tile') balconies(ctx, front[0], front[1], b.top, b.foot, b.storeys, b.seed,
    { wall: own.front.wall, top: capTone(own, skyShare(s)), recess: faces.recess }, facetDetail(b.w, h), s.night)
}
