import type { accessoryTones } from '../../model/buildingLight'
import type { RGB, Shine, Tones } from '../../model/types'
import { css, mix, type Ctx2D } from '../shared/base/hand'

/**
 * A tiled roof's form, seen from the front: a hip (a short ridge between two side triangles, the commonest on the
 * village's newer houses), a gable with its eaves to the eye (one long plane under a ridge the width of the house), or a
 * gable end to the eye (the wall rising to a pediment, the two planes seen edge-on along its rakes). Each house its own,
 * from its seed: about half hips, the rest gables, a third of them turned to the eye.
 */
export type RoofForm = 'hip' | 'eaves' | 'gable'
export function roofForm(seed: number): RoofForm {
  const u = ((seed * 2654435761) >>> 0) / 2 ** 32
  return u < .5 ? 'hip' : u < .82 ? 'eaves' : 'gable'
}

/** The roof's rise over the eave line (px), by the house's width. */
const riseOf = (w: number) => Math.min(2.2, .45 * w + .3)

/** The roof's whole outline (its planes and, for a gable end, its pediment): the clay's tooth is laid in it. */
function roofOutline(ctx: Ctx2D, x: number, y: number, w: number, form: RoofForm) {
  const rh = riseOf(w)
  ctx.beginPath()
  if (form === 'gable') {
    ctx.moveTo(x - .35, y); ctx.lineTo(x + w / 2, y - rh * 1.1 - .3); ctx.lineTo(x + w + .35, y)
  } else {
    const lx = form === 'hip' ? x + w * .35 : x + .1, rx = form === 'hip' ? x + w * .65 : x + w - .1
    const top = form === 'hip' ? rh : rh * .8
    ctx.moveTo(x - .35, y); ctx.lineTo(lx, y - top); ctx.lineTo(rx, y - top); ctx.lineTo(x + w + .35, y)
  }
  ctx.closePath()
}

export function tileRoof(ctx: Ctx2D, x: number, y: number, w: number, tile: readonly [RGB, RGB, RGB], s: Shine, t: Tones, coarse: RGB,
  detail: number, form: RoofForm = 'hip', wall?: RGB) {
  const rh = riseOf(w)
  if (form === 'gable' && wall) {
    // The gable end: the front wall up to the ridge, the planes edge-on along the two rakes (the sun's side lit, `tile`'s).
    const peak = y - rh * 1.1, band = Math.min(.55, .12 * w + .2)
    ctx.fillStyle = css(wall)
    ctx.beginPath()
    ctx.moveTo(x, y + .05); ctx.lineTo(x + w / 2, peak); ctx.lineTo(x + w, y + .05)
    ctx.closePath()
    ctx.fill()
    for (const [colour, side] of [[tile[1], -1], [tile[2], 1]] as const) {
      const eave = side < 0 ? x - .35 : x + w + .35
      ctx.fillStyle = css(mix(coarse, colour, detail))
      ctx.beginPath()
      ctx.moveTo(eave, y); ctx.lineTo(x + w / 2, peak - .3); ctx.lineTo(x + w / 2, peak - .3 + band)
      ctx.lineTo(eave - side * band * .9, y)
      ctx.closePath()
      ctx.fill()
    }
    return
  }
  if (form === 'eaves') {
    // The long plane to the eye under a ridge as wide as the house: one face, the light's along it.
    ctx.fillStyle = css(mix(coarse, tile[0], detail))
    roofOutline(ctx, x, y, w, form)
    ctx.fill()
    return
  }
  const lx = x + w * .35, rx = x + w * .65
  ctx.fillStyle = css(mix(coarse, tile[0], detail))
  ctx.beginPath()
  ctx.moveTo(x - .35, y); ctx.lineTo(lx, y - rh); ctx.lineTo(rx, y - rh); ctx.lineTo(x + w + .35, y)
  ctx.closePath()
  ctx.fill()
  for (const [colour, edge, ridge, corner] of [
    [tile[1], x - .35, lx, x + w * .27], [tile[2], x + w + .35, rx, x + w * .73],
  ] as const) {
    ctx.fillStyle = css(mix(coarse, colour, detail))
    ctx.beginPath()
    ctx.moveTo(edge, y); ctx.lineTo(ridge, y - rh); ctx.lineTo(corner, y)
    ctx.closePath()
    ctx.fill()
  }
  // A sunward glazed ridge catches a narrow specular lobe.
  const glint = (s.glint ?? 0) * s.faces.rim
  if (glint > 0) {
    ctx.fillStyle = css(t.win, .45 * glint)
    ctx.fillRect(lx, y - rh, rx - lx, .22)
  }
}

/** The clay's own tooth: `tooth` (the layer's grain) laid over the roof's outline alone. Tiles are a textured material;
 *  the plaster under them keeps a clean face. */
export function tileTooth(ctx: Ctx2D, x: number, y: number, w: number, tooth: () => void, form: RoofForm = 'hip') {
  ctx.save()
  roofOutline(ctx, x, y, w, form)
  ctx.clip()
  tooth()
  ctx.restore()
}

/** A roof's solar heater: its tank a fifth of the roof's width (1.1 px across at its own scale), its panel's glass half
 *  the roof's own colour (it mirrors the sky over a dusty roof, not a blue). */
const HEATER = .2, TANK = 1.1, PANEL_ROOF = .5

export function solarHeater(ctx: Ctx2D, x: number, top: number, shades: ReturnType<typeof accessoryTones>, w: number, roof: RGB) {
  const k = HEATER * w / TANK
  ctx.fillStyle = css(shades.heater)
  ctx.fillRect(x, top - .9 * k, TANK * k, .5 * k)
  ctx.fillStyle = css(mix(shades.panel, roof, PANEL_ROOF))
  ctx.beginPath()
  ctx.moveTo(x - 1.2 * k, top); ctx.lineTo(x - .15 * k, top - .8 * k); ctx.lineTo(x - .15 * k, top)
  ctx.closePath()
  ctx.fill()
}
