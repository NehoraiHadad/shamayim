import { expect, it } from 'vitest'
import { recording } from '../../../test/glyphRecording'
import type { RGB, Shine } from '../../model/types'
import { openingsOf, paintBoxWindows, type Box } from './outsideWindows'

it('lays eave and parapet shade over lit upper panes at dusk without shading the lower row', () => {
  const box: Box = { kind: 'box', x: 3.25, w: 6, top: .125, foot: 6.125, storeys: 2, seed: 1,
    tier: 0, receiver: 0, folded: false, heater: false, roof: null }
  const shade: RGB = [0, 0, 0], deep: RGB = [0, 0, .2], warm: RGB = [1, .8, .6]
  const shine: Shine = { night: .7, windows: .5, direct: .04, cast: { dx: 0, length: 0, alpha: 0 },
    faces: { front: 0, left: 0, right: 0, top: 0, rim: 0, across: 0 }, aviationStrength: 0, lean: 0 }
  const draw = (roof: Box['roof'], windows: number) => {
    const canvas = recording()
    paintBoxWindows(canvas.ctx, { ...box, roof }, { shade, deep, win: warm }, { ...shine, windows }, [], () => .4,
      warm, deep, warm, 2)
    return canvas
  }
  const onGrid = (v: unknown) => Number.isInteger(Math.round((v as number) * 2 * 1e6) / 1e6)
  const flat = draw(null, shine.windows), tile = draw('tile', shine.windows)
  // Every lit pane (`fillRect` in the emission pass) a crisp speck on the device grid (scale 2), in the body's own width.
  const { ww } = openingsOf(box.seed)
  const clipAt = flat.form.findIndex((op) => op[0] === 'clip'), saveAt = flat.form.findIndex((op) => op[0] === 'save')
  const panes = flat.form.slice(0, saveAt).filter((op) => op[0] === 'fillRect')
  expect(panes.length).toBeGreaterThan(0)
  for (const op of panes) expect(op.slice(1).every(onGrid)).toBe(true)
  // The upper storey's lit panes take the eave's and parapet's shade through a clip of their own cells alone.
  const cells = flat.form.slice(saveAt + 2, clipAt)
  const top = panes.filter((op) => (op[2] as number) < 2)
  expect(cells.map((op) => op[1])).toEqual(top.map((op) => Math.floor(op[1] as number * 2) / 2))
  expect(cells.every((op) => (op[3] as number) >= ww)).toBe(true)
  expect(flat.form.slice(clipAt + 1)).toEqual([['fillRect', .25, .575, 6, .3], ['fillRect', .25, .875, 6, .4], ['restore']])
  expect(tile.form.slice(tile.form.findIndex((op) => op[0] === 'clip') + 1))
    .toEqual([['fillRect', .25, .275, 6, .35], ['fillRect', .25, .625, 6, .45], ['restore']])
  expect(flat.light.slice(-2)).toEqual([['fillStyle', 'rgb(0 0 51 / 0.350)'], ['fillStyle', 'rgb(0 0 51 / 0.100)']])
  expect(tile.light.slice(-2)).toEqual([['fillStyle', 'rgb(0 0 0 / 0.500)'], ['fillStyle', 'rgb(0 0 0 / 0.180)']])
  // Unlit, a storey's openings are one fill (the ground floor's door its own), each on the device grid; the door the
  // ground floor's one opening that runs down toward the street.
  const unlit = draw(null, 0).form, rects = unlit.filter((op) => op[0] === 'rect')
  expect(unlit.filter((op) => op[0] === 'fill').length).toBeLessThanOrEqual(3)
  for (const op of rects) expect(op.slice(1).every(onGrid)).toBe(true)
  expect(rects.filter((op) => (op[4] as number) > 1).length).toBe(1)
})

it('gives each body its own openings from its seed', () => {
  const looks = Array.from({ length: 40 }, (_, seed) => openingsOf(seed))
  expect(new Set(looks.map((o) => o.bay.toFixed(2))).size).toBeGreaterThan(20)
  for (const o of looks) expect(o.bay - o.ww).toBeGreaterThanOrEqual(.5)
  expect(looks.some((o) => o.door < 0) && looks.some((o) => o.door >= 0)).toBe(true)
})
