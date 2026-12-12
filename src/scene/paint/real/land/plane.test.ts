import { expect, it } from 'vitest'
import type { Lamp } from '../../../model/layers/lamp'
import type { LayerOf, PlaneLitField, Pt, RGB } from '../../../model/types'
import { EMPTY_VEGETATION } from '../../../model/vegDescriptor'
import { HAND, type Ctx2D, type PaintEnv } from '../../shared/base/hand'
import { paintPlaneLight } from '../../shared/land/planeLight'
import { paintRealPlane, TEXELS } from './plane'

/** The near plane's raster: its columns, and its texels per 3 px. */
const W = 180, H = 90, COLS = W / TEXELS.near, PER = 3 / TEXELS.near
const outline: Pt[] = [[0, 6], [W, 6], [W, H], [0, H]]
const field = (sun: number, haze = 0): PlaneLitField => ({
  cols: 1, rows: 1, grid: new Uint8Array([110, 0, 200, haze]),
  eSun: [1.5 * sun, 1.3 * sun, 1.1 * sun], eMoon: [0, 0, 0], eSky: [0.2, 0.25, 0.35], hazeLin: [0.3, 0.4, 0.5], yHorizon: 0.5,
})
const lamp = (x: number, altitude = 15): Lamp => ({ x, y: -20, domeY: -20, altitude, body: 'sun', strength: 1 })
const desc = (litField: PlaneLitField, at?: Lamp, gullies: LayerOf<'plane'>['gullies'] = []): LayerOf<'plane'> => ({
  kind: 'plane', plane: 'near', id: 'plane.near', surface: 'land', z: 30, key: `k${gullies.length}`, bounds: { x: 0, y: 0, w: W, h: H }, outline,
  fill: [0.4, 0.4, 0.3], surfaceTone: { palette: [[0.6, 0.5, 0.35], [0.35, 0.42, 0.25]], cols: 2, rows: 1, cells: [0, 1], source: 'test' },
  gullies, terraces: [], vegetation: EMPTY_VEGETATION, grain: { amount: 1, seed: 5 }, light: { key: 'l', blend: 'source-over', litField }, lamp: at,
})

/** The ground's raster as a painter stamps it. */
function raster(paint: typeof paintRealPlane, layer: LayerOf<'plane'>): Uint8ClampedArray {
  let pixels: Uint8ClampedArray | undefined
  const ctx = new Proxy({}, {
    get: (_, name) => name === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
      : name === 'putImageData' ? (image: ImageData) => { pixels ??= image.data } : () => {},
    set: () => true,
  }) as unknown as Ctx2D
  paint(ctx, layer, { hand: HAND, phase: 0, scale: 2, canvas: () => ({ canvas: {} as OffscreenCanvas, ctx }) } satisfies PaintEnv)
  return pixels!
}

const mean = (pixels: Uint8ClampedArray, from = 4 * COLS * 3 * PER): RGB => {
  const sum = [0, 0, 0]
  for (let o = from; o < pixels.length; o += 4) for (let c = 0; c < 3; c++) sum[c] += pixels[o + c]
  return sum.map((s) => s / ((pixels.length - from) / 4) / 255) as unknown as RGB
}

it('separates identical slopes by their distance even in diffuse daylight', () => {
  const base = desc(field(0))
  const average = (plane: LayerOf<'plane'>['plane']) => mean(raster(paintRealPlane, { ...base, plane }), 0)
  const near = average('near'), far = average('far'), back = average('back')
  expect(far[2] - near[2]).toBeGreaterThan(0.035)
  expect(back[2] - far[2]).toBeGreaterThan(0.025)
})

it('keeps a plane near its mean colour', () => {
  for (const sun of [0, 0.5, 1]) {
    const own = mean(raster(paintRealPlane, desc(field(sun), lamp(90)))), plain = mean(raster(paintPlaneLight, desc(field(sun))))
    // The model's mottle lifts the mean; the ground takes part of that lift (`KEPT`), as much as the land's noon target leaves.
    // The near plane's raster carries only part of its scrub's dark (the rest is its marks', laid over it), so a little more.
    own.forEach((c, k) => expect(Math.abs(c - plain[k])).toBeLessThan(0.08))
  }
})

it('turns a fold\'s banks as the light crosses, and lights none of it without a beam', () => {
  const gully = [{ points: [[90, 14], [90, 70]] as Pt[], w: 1.4, alpha: 0.13 }]
  const banks = (x: number, sun = 1) => {
    const cut = raster(paintRealPlane, desc(field(sun), lamp(x), gully)), whole = raster(paintRealPlane, desc(field(sun), lamp(x)))
    let side = 0
    // 24–42 px down, 6 px each side of the bed: what the fold alone changes.
    for (let j = 8 * PER; j < 14 * PER; j++) for (let d = 1; d <= 2 * PER; d++) {
      const at = (i: number) => cut[4 * (j * COLS + i) + 1] - whole[4 * (j * COLS + i) + 1]
      side += at(COLS / 2 - 1 + d) - at(COLS / 2 - d)
    }
    return side
  }
  expect(banks(30)).toBeGreaterThan(20 * PER * PER)
  expect(banks(150)).toBeLessThan(-20 * PER * PER)
  expect(raster(paintRealPlane, desc(field(0), lamp(30), gully))).toEqual(raster(paintRealPlane, desc(field(0), lamp(150), gully)))
})

it('leaves a fully hazed plane the haze\'s own colour', () => {
  const pixels = raster(paintRealPlane, desc(field(1, 255), lamp(90)))
  for (let o = 0; o < pixels.length; o += 4) expect([...pixels.slice(o, o + 3)]).toEqual([...pixels.slice(0, 3)])
})
