import type { OutsideItem, RGB, Shine, Tones } from '../../model/types'
import { rng } from '../shared/base/core'
import { aviationLamp, type Lamp } from '../shared/town/glyphs/kit'
import { snap } from './town/bodyForm'
import { css, mix, type Ctx2D } from '../shared/base/hand'
import { paintPass } from '../shared/base/paintPass'

const MIN_STOREY_PX = .85
const BOX_WINDOW_WIDTH = .55
const BOX_WINDOW_INSET_TOP = .7
/** The bay pitch (px); the share of bays and of storeys left without openings; a dark opening's depth by day and by night
 *  (by day a window is a dark hole in a lit wall: the room behind it takes little of the sky). */
const ROW_PITCH = .95, ROW_H = .4, ROWS = .65, ROWS_FINE = .34
const BAY = 1.25, BLIND_BAY = .16, BLIND_STOREY = .07, RECESS = [.86, .14] as const, RECESS_FINE = .6
/** How far a dark opening goes from the wall's own recess toward the street's deep by day: a window at a few px is the
 *  darkest dot of its wall, as a painter sets it, not a smudge a shade under the plaster. */
const DEEP_WINDOW = .35
/** A rendered shaft's dark openings by day (its windows over a town's roofs: a little lighter than a block's, further). */
const TOWER_RECESS = .7

/**
 * A body's own openings, from its seed: the bay's pitch (px), the window's width (px) and height (share of a storey), and
 * where its door stands along the ground floor (0–1; −1 none: a house whose door is round the side).
 */
export function openingsOf(seed: number) {
  const q = rng(seed * 101 + 19), u = q(), v = q(), w = q(), d = q()
  const bay = BAY * (.85 + .45 * u)
  // At least half a px wide: a device px at the phone's density, where it is snapped to the grid (`town/bodyForm.snap`).
  return { bay, ww: Math.max(.5, Math.min(bay - .55, BOX_WINDOW_WIDTH * (.8 + .55 * v))), wh: .42 + .22 * w, door: d < .75 ? d / .75 : -1 }
}

export type Box = Extract<OutsideItem, { kind: 'box' }>
export type Tower = Extract<OutsideItem, { kind: 'tower' }>

/** Whether a body's storeys stand apart on the screen, each with its own row of windows. */
export const boxResolved = (b: Box) => b.w >= 1.6 && (b.foot - b.top) / b.storeys >= MIN_STOREY_PX
export const towerResolved = (tw: Tower, shaftTop: number) =>
  tw.w >= 2 && (tw.base - shaftTop) / tw.storeys >= MIN_STOREY_PX * .7

export function paintBoxWindows(ctx: Ctx2D, b: Box, t: Pick<Tones, 'shade' | 'deep' | 'win'>, s: Shine, lamps: Lamp[], r: () => number,
  warm: RGB, recess: RGB, specular: RGB, scale: number, front?: readonly [number, number]) {
  const x0 = b.x - b.w / 2, h = b.foot - b.top
  // Keep the window grid and its seeded lamp draws independent of the facade's facing.
  const storey = h / b.storeys
  if (boxResolved(b)) {
    // The openings on the front alone (`front`: its span beside the body's return), else inside its two edges.
    const face = Math.min(1, b.w * .26)
    const inner0 = front ? front[0] + .35 : x0 + face + .25, inner1 = front ? front[1] - .3 : x0 + b.w - face - .2
    const glint = (s.glint ?? 0) * (1 - s.night)
    const fade = Math.min(1, Math.max(0, (s.night - .6) / .2))
    // The body's own openings (their own draw of its seed: the lamps' draws keep theirs): its bay's pitch, its windows'
    // width and height, a house's door. No two houses of a village share their rhythm.
    const { bay, ww, wh: whOf, door } = openingsOf(b.seed)
    const wh = Math.min(.75, storey * whOf)
    const litTop: number[] = []
    // A facade's openings stand in bays and storeys: what is missing is a whole bay (a stair, a blind party wall) or a
    // whole storey (a shop front, a plant floor), never a scatter of single cells. The bays stand centred on the front.
    const bays: number[] = [], n = Math.floor((inner1 - inner0 - ww) / bay) + 1
    const lead = n > 0 ? (inner1 - inner0 - (n - 1) * bay - ww) / 2 : 0
    for (let i = 0; i < n; i++) bays.push(inner0 + lead + i * bay)
    const blind = bays.map(() => r() < BLIND_BAY)
    // A house's door: one bay of its ground floor open down to the street (a low body's, not a block's shop row).
    const doorBay = b.storeys <= 3 && bays.length >= 2 && door >= 0 ? Math.floor(door * bays.length) : -1
    // One colour for a body's dark openings and one for its glints, each made once (a fill rect a window is the fast path).
    // By day a window is a dark speck in a lit wall (the room behind takes little of the sky): the street's deep in it.
    // Under a device px (dpr 1) an opening can only grey its cell: it stays the soft hint it was (`RECESS_FINE`).
    const day = 1 - s.night, crisp = ww * scale >= .9
    const dark = crisp ? css(mix(recess, t.deep, DEEP_WINDOW * day), RECESS[0] + (RECESS[1] - RECESS[0]) * s.night)
      : css(recess, RECESS_FINE + (RECESS[1] - RECESS_FINE) * s.night)
    const shine = glint > 0 ? css(specular, .9 * glint * s.faces.front) : dark
    // A storey's dark openings in one fill and its glints over them in another (a fill is the cost, at thousands of
    // windows a town): the openings of a storey never share a device px (a bay's gap is over half a px), and nothing else
    // of the storey lies on them (its lit windows are other bays), so they cover as the rectangles one by one did. Each
    // opening snapped to the device's grid: a crisp speck, as a painter's dot at that size.
    const darks: number[] = [], glints: number[] = []
    const fillRow = (xs: number[], style: string, wy: number, hh = wh) => {
      if (!xs.length) return
      ctx.fillStyle = style
      const [y, hy] = snap(wy, hh, scale)
      ctx.beginPath()
      for (const wx of xs) {
        const [x, wx2] = snap(wx, ww, scale)
        ctx.rect(x, y, wx2, hy)
      }
      ctx.fill()
      xs.length = 0
    }
    const ground = b.storeys - 1
    for (let k = 0; k < b.storeys; k++) {
      const wy = b.top + BOX_WINDOW_INSET_TOP + k * storey
      if (wy + .5 > b.foot - .4) break
      const plain = r() < BLIND_STOREY
      const doorH = Math.max(wh, b.foot - .2 - wy)
      for (const [i, wx] of bays.entries()) {
        const threshold = r(), catches = r() < .45, halo = r() < .12
        const isDoor = k === ground && i === doorBay
        if ((blind[i] || plain) && !isDoor) continue
        // A door is no lit room: it stays the street's dark by night too.
        const on = threshold < s.windows && !isDoor
        if (on) {
          const [ex, ew] = snap(wx, ww, scale), [ey, eh] = snap(wy, wh, scale)
          emitWindow(ctx, ex, ey, ew, eh, warm)
          if (k === 0) litTop.push(ex)
        } else if (isDoor) fillRow([wx], dark, wy, doorH)
        else {
          darks.push(wx)
          if (catches && glint > 0) glints.push(wx)
        }
        if (on && halo) lamps.push({ x: wx + ww / 2, y: wy + .3, r: 1.3, c: t.win, a: .25 * s.night, fade })
      }
      fillRow(darks, dark, wy)
      fillRow(glints, shine, wy)
      for (const [x, k] of [[x0 + face * .3, s.faces.left], [x0 + b.w - face * .7, s.faces.right]] as const) {
        if (r() < .5 && glint > 0) {
          ctx.fillStyle = css(specular, glint * k)
          ctx.fillRect(x, wy, Math.max(.3, face * .4), wh)
        }
      }
    }
    if (litTop.length) shadeTopWindows(ctx, b, t, s, litTop, wh, scale, ww)
  } else if (b.w >= 1.6 && h >= 2) {
    // Storeys too fine to stand apart: their window rows as a fine horizontal texture, a row every px or so, each a crisp
    // device row, broken where the body's stair column runs up it (its own seeded place, or none), so no two blocks of a
    // city stripe alike.
    // Snapped, the pitch is a whole number of device rows (a fractional one beats two rows into one band now and then).
    const fine = storey * Math.ceil(ROW_PITCH / storey), face = Math.min(1, b.w * .26)
    const pitch = scale * ROW_H >= .9 ? Math.max(2, Math.round(fine * scale)) / scale : fine
    const [r0, r1] = front ? [front[0] + .3, front[1] - .25] : [x0 + face, x0 + b.w - .8 * face]
    const q = rng(b.seed * 83 + 17), stair = q(), at = r0 + (r1 - r0) * (.2 + .6 * q()), gap = .7 + .5 * q()
    const spans: [number, number][] = stair < .6 && r1 - r0 > 3.5 ? [[r0, at - gap / 2], [at + gap / 2, r1]] : [[r0, r1]]
    ctx.fillStyle = scale * ROW_H >= .9 ? css(mix(recess, t.deep, DEEP_WINDOW * (1 - s.night)), ROWS * (1 - .5 * s.night))
      : css(recess, ROWS_FINE * (1 - .5 * s.night))
    ctx.beginPath()
    if (r1 > r0) for (let y = b.top + BOX_WINDOW_INSET_TOP; y + ROW_H < b.foot - .5; y += pitch) {
      const [sy, sh] = snap(y, ROW_H, scale)
      for (const [a, z] of spans) ctx.rect(a, sy, z - a, sh)
    }
    ctx.fill()
  }
}

function shadeTopWindows(ctx: Ctx2D, b: Box, t: Pick<Tones, 'shade' | 'deep'>, s: Shine, windows: number[], h: number, scale: number,
  ww = BOX_WINDOW_WIDTH) {
  const tiled = b.roof === 'tile', y = b.top + BOX_WINDOW_INSET_TOP
  const floor = (v: number) => Math.floor(v * scale) / scale
  const ceil = (v: number) => Math.ceil(v * scale) / scale
  const top = floor(y), bottom = ceil(y + h)
  // Keep the eave/parapet over the lit apertures. Clip to whole raster pixels
  // so the shade keeps its original coverage on antialiased window edges.
  paintPass(ctx, 'emission', () => {
    const on = Math.min(1, Math.max(0, (s.direct - .04) / .41))
    const x0 = b.x - b.w / 2
    ctx.save()
    ctx.beginPath()
    for (const x of windows) {
      const left = floor(x)
      ctx.rect(left, top, ceil(x + ww) - left, bottom - top)
    }
    ctx.clip()
    ctx.fillStyle = css(tiled ? t.shade : t.deep, tiled ? .5 : .35)
    ctx.fillRect(x0, b.top + (tiled ? .15 : .45), b.w, tiled ? .35 : .3)
    ctx.fillStyle = css(tiled ? t.shade : t.deep, tiled ? .18 + .17 * on : .1 + .1 * on)
    ctx.fillRect(x0, b.top + (tiled ? .5 : .75), b.w, tiled ? .45 : .4)
    ctx.restore()
  })
}

export function paintTowerWindows(ctx: Ctx2D, tw: Tower, t: Tones, s: Shine, lamps: Lamp[], shaftTop: number, tipY: number,
  windowRecess: RGB, faceW: number, front?: readonly [number, number], glazed = true, scale = 0) {
  const x0 = tw.x - tw.w / 2
  const storey = (tw.base - shaftTop) / tw.storeys
  if (towerResolved(tw, shaftTop)) {
    const r = rng(tw.seed * 7 + 1)
    const inner0 = front ? front[0] + .35 : x0 + faceW + .3, inner1 = front ? front[1] - .3 : x0 + tw.w - faceW - .25
    const warm = mix(t.wall, t.win, .85)
    // A rendered or stone shaft's unlit openings are its dark specks by day, as a block's (`paintBoxWindows`), in one fill;
    // a glass one's are its glass.
    const specks = !glazed && !tw.industrial && scale * .5 >= .9
    if (specks) {
      ctx.fillStyle = css(mix(windowRecess, t.deep, DEEP_WINDOW), TOWER_RECESS * (1 - s.night))
      ctx.beginPath()
    }
    for (let y = shaftTop + 1; y < tw.base - 1.2; y += Math.max(storey, 1.1)) {
      for (let x = inner0; x + .5 <= inner1; x += 1.1) {
        const threshold = r(), recess = r() < .55
        const on = threshold < s.windows * .8
        if (on) emitWindow(ctx, x, y, .5, .55, warm)
        else if (specks) {
          const [sx, sw] = snap(x, .5, scale), [sy, sh] = snap(y, .55, scale)
          ctx.rect(sx, sy, sw, sh)
        }
        // An unlit opening shows its recess on a full tower's glass alone.
        else if (tw.full && recess) {
          ctx.fillStyle = css(windowRecess, .25 * (1 - s.night))
          ctx.fillRect(x, y, .5, .55)
        }
      }
    }
    if (specks) ctx.fill()
  }
  else if (tw.w >= 2) {
    // Storeys too fine to stand apart: window rows as a fine horizontal texture down the shaft.
    const pitch = storey * Math.ceil(ROW_PITCH / storey)
    ctx.fillStyle = css(windowRecess, ROWS_FINE * (1 - .5 * s.night))
    ctx.beginPath()
    const [r0, r1] = front ? [front[0] + .3, front[1] - .3] : [x0 + faceW, x0 + tw.w - faceW]
    if (r1 > r0) for (let y = shaftTop + 1; y + ROW_H < tw.base - 1.2; y += pitch) ctx.rect(r0, y, r1 - r0, ROW_H)
    ctx.fill()
  }
  if (tw.full || tw.storeys >= 30) lamps.push(aviationLamp(tw.x, tipY - .4, s))
}

export function emitWindow(ctx: Ctx2D, x: number, y: number, w: number, h: number, warm: RGB) {
  paintPass(ctx, 'emission', () => {
    ctx.fillStyle = css(warm)
    ctx.fillRect(x, y, w, h)
  })
}
