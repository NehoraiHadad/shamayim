import { sheetPaintBound } from '../../model/cloudPaintBounds'
import { CORE_LEAK } from '../../model/cloudSprite'
import type { LayerOf } from '../../model/types'
import type { Ctx2D, PaintEnv } from '../shared/base/hand'
import { rowsBelow, turnDown } from '../shared/cloud/belowEye'
import { paintRainVeil } from '../shared/cloud/rainVeil'
import { throughAir } from '../shared/cloud/throughAir'
import { lampLight } from './cloud/lampLight'
import { RASTER, sheetField, type SheetField } from './cloud/sheetField'
import { sheetLight } from './cloud/sheetLight'
import { cloudPoint, cloudTone } from './cloud/tone'

/*
 * A field layer as one continuous sheet over the dome (SPEC §6.0: layers before shapes): the model's coverage as a body of
 * cloud that the light goes through. Its crowns and the rim toward the light bright, its core, far side and base in its own
 * shade, thin parts letting the sky through; a closed deck and the high veils keep the model's own tones. MEDIUM: one raster
 * (`sheetField`), stretched over the sky by the canvas's own smoothing (no filter). Pure: every number is the model's.
 */

/** Opacity of the thickest cloud of an open deck: a breath of sky stays behind it. */
const CORE = 1 - CORE_LEAK
/** How fast dusty air holds the crowns to what the sky's filter reckons with (`sheetPaintBound`). */
const DUSTY = 5

export function paintCloudSheet(ctx: Ctx2D, desc: LayerOf<'cloudSheet'>, env: PaintEnv): void {
  const { xs, ys } = desc, cols = xs.length, rows = ys.length
  if (cols < 2 || rows < 2 || !desc.alpha.some((a) => a > 0)) return
  const span = ys[rows - 1] - ys[0]
  if (span <= 0) return
  const field = sheetField(desc), { w, h } = field
  const more = rowsBelow(desc.below, span, h)
  const { canvas, ctx: sheet } = env.canvas(w, h + more)
  const image = sheet.createImageData(w, h + more)
  colour(image.data, desc, field)
  throughAir(image.data, w, h, desc)
  turnDown(image.data, w * 4, h, more)
  sheet.putImageData(image, 0, 0)
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  // Texel centres sit at +0.5: the first and last centres land on the grid's edges.
  ctx.drawImage(canvas, 0.5, 0.5, w - 1, h + more - 1, xs[0], ys[0], xs[cols - 1] - xs[0], span + (more * span) / (h - 1))
  ctx.restore()
  paintRainVeil(ctx, desc)
}

function colour(data: Uint8ClampedArray, desc: LayerOf<'cloudSheet'>, field: SheetField): void {
  const { w, h, alpha, open } = field, { city } = desc
  const { x, y, beam } = lampLight(desc.lamp)
  const light = open ? sheetLight(field, { x: (x - desc.xs[0]) * RASTER, y: (y - desc.ys[0]) * RASTER }, beam) : null
  const tone = cloudTone(desc, open), point = cloudPoint(), rgb = new Float32Array(3)
  const { bright } = sheetPaintBound(desc), dusty = desc.through ? Math.min(1, DUSTY * (1 - Math.min(...desc.through))) : 0
  const most = bright.map((c) => 1 + (c - 1) * dusty)
  for (let j = 0, p = 0; j < h; j++) {
    point.near = field.near[j]
    const core = 1 + open * point.near * (CORE - 1)
    for (let i = 0; i < w; i++, p++) {
      if (alpha[p] <= 0.003) continue
      point.tone = field.tone[p]
      point.cover = field.cover[p]
      light?.(i, j, p, point)
      tone(point, rgb)
      // The source's share and the towns' light are on the cloud, whatever its own light.
      const o = p * 4, gain = desc.source ? field.source[p] ** (1 / 2.4) : 1, towns = city ? field.city[p] : 0
      for (let k = 0; k < 3; k++) {
        // As `scaleLight` and `addLight`, in place: the sRGB curve's power part, where a cloud's tones are.
        const tint = Math.min(most[k], rgb[k]), own = gain === 1 ? tint : Math.max(0, (tint + 0.055) * gain - 0.055)
        data[o + k] = Math.round(255 * Math.min(1, towns ? Math.sqrt(own * own + towns * city!.rgb[k] ** 2) : own))
      }
      data[o + 3] = Math.round(255 * alpha[p] * core)
    }
  }
}
