import { COVER_WATER } from '../../../../data/land/grid'
import { ALBEDO_CHROMA_BOOST, albedoLinear, shadeLinearRgb, SNOW_ALBEDO_LIN } from '../../../model/landRadiance'
import type { NearStripForm } from '../../../model/nearStrip'
import { shadowBeam, skyLight } from '../../../model/planeField'
import { toSrgb } from '../../../model/tone'
import type { PlaneLitField, RGB } from '../../../model/types'
import { samplePlaneTexel, shadeTexelSrgb, type PlaneTexelCtx } from './planeTexel'

/*
 * The foreground strip's colour as the model lights it (`model/nearStrip.ts`, `planeLight.ts`), for both hands: each node's
 * ground under its own light, lit and in the shade's beam, as the plane's texels are shaded; and the model's colour of the
 * plane's own foot, which a hand's look at the foot is read against.
 */

/** Each node's colour (sRGB 0…1, three a node), lit and in the shade's beam: its albedo (snow over it as `snowAt` x says) under its light. */
export function stripShade(form: NearStripForm, f: PlaneLitField, grid: Uint8Array, x0: number, width: number, snowAt: (x: number) => number) {
  const { cols, rows, albedo } = form, n = cols * rows, diffuse = shadowBeam(f), sky = skyLight(f)
  const lit = new Float32Array(n * 3), shade = new Float32Array(n * 3), out: [number, number, number] = [0, 0, 0]
  const rho: [number, number, number] = [0, 0, 0]
  for (let c = 0; c < cols; c++) {
    const snow = snowAt(x0 + (cols > 1 ? c / (cols - 1) : 0.5) * width)
    for (let r = 0; r < rows; r++) {
      const k = r * cols + c, g = k * 4
      const lin = albedoLinear([albedo[k * 3] / 255, albedo[k * 3 + 1] / 255, albedo[k * 3 + 2] / 255], ALBEDO_CHROMA_BOOST)
      const white = form.cover[k] === COVER_WATER ? 0 : snow
      for (let ch = 0; ch < 3; ch++) rho[ch] = lin[ch] + (SNOW_ALBEDO_LIN[ch] - lin[ch]) * white
      const sVis = grid[g] / 255, mVis = grid[g + 1] / 255, vSky = grid[g + 2] / 255, haze = grid[g + 3] / 255
      for (const [into, beam] of [[lit, f.eSun], [shade, diffuse]] as const) {
        shadeLinearRgb(rho, beam, f.eMoon, sky, sVis, mVis, vSky, f.yHorizon, haze, f.hazeLin, out)
        for (let ch = 0; ch < 3; ch++) into[k * 3 + ch] = toSrgb(Math.max(0, out[ch]))
      }
    }
  }
  return { lit, shade }
}

/** The model's own colour (sRGB) of the plane's ground at a texel of its column `i`: its palette cell, under the field's light alone. */
export function modelGround(t: PlaneTexelCtx, i: number, x: number, y: number, beam?: readonly [number, number, number]): [number, number, number] {
  const { bounds, surface, paletteLin, footY } = t
  const pc = Math.min(surface.cols - 1, Math.max(0, Math.floor((x - bounds.x) / Math.max(1, bounds.w) * surface.cols)))
  const pr = Math.min(surface.rows - 1, Math.max(0, Math.floor((y - bounds.y) / Math.max(1, footY[i] - bounds.y) * surface.rows)))
  const base = (paletteLin[surface.cells[pr * surface.cols + pc]] ?? [0.1, 0.1, 0.1]) as unknown as RGB
  return shadeTexelSrgb(t, samplePlaneTexel(t, i, x, y, base), 1, beam)
}

/** The snow at the plane's foot by texel column (it lies there or not as the texels' does), a little smoothed. */
export function footSnow(t: PlaneTexelCtx): Float32Array {
  const out = new Float32Array(t.wPx)
  if (t.snowY) for (let i = 0; i < t.wPx; i++) if (t.footY[i] <= t.snowY[i] + 3) out[i] = t.snowCover
  return smoothed(out, t.wPx, 1, 4)
}

/** A running mean across the columns (`spread` each side), per channel. */
export function smoothed(a: Float32Array, cols: number, ch: number, spread: number): Float32Array {
  const out = new Float32Array(a.length), sum = new Float64Array((cols + 1) * ch)
  for (let i = 0; i < cols; i++) for (let c = 0; c < ch; c++) sum[(i + 1) * ch + c] = sum[i * ch + c] + a[i * ch + c]
  for (let i = 0; i < cols; i++) {
    const lo = Math.max(0, i - spread), hi = Math.min(cols - 1, i + spread)
    for (let c = 0; c < ch; c++) out[i * ch + c] = (sum[(hi + 1) * ch + c] - sum[lo * ch + c]) / (hi - lo + 1)
  }
  return out
}
