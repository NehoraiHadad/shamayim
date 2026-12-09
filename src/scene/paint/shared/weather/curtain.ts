import { smoothstep } from '../../../../domain/smoothstep'
import type { LayerOf, ShaftDesc } from '../../../model/types'
import { detailTile, tileAt } from '../base/detailTile'
import type { Ctx2D, PaintEnv } from '../base/hand'

/*
 * A curtain of rain or snow (stage C7; reference in `fall.ts`): one soft body leaning downwind, densest in its middle
 * under the base and thinning to its edges and toward the ground, and broad fibres of heavier fall in it. A raster on a
 * scratch sheet, stretched with the canvas's own smoothing: stacked faint gradients add up to a visible dither grid.
 * Pure: the shaft alone, seeded, and the scratch surface from `env`.
 */

/** The fall's density down the curtain: [height from the base, share], for rain and for snow. */
const RAIN_DOWN = [[0, 0], [0.3, 0.7], [0.5, 1], [0.8, 0.75], [1, 0.4]] as const
const SNOW_DOWN = [[0, 0], [0.35, 0.7], [0.65, 0.6], [1, 0.3]] as const
/** How far down (of the curtain's height) its top wavers across it: it comes out of the base in fibres, never on a level line;
 *  and how much wider it spreads at the ground than under the base. */
const RAGGED = 0.22, SPREAD = 0.25
/** Half the body's reach across, against the shaft's width; how far its edge wavers (of that). */
const REACH = 0.62, WAVER = 0.35
/**
 * A hand's fibres: how far they thicken and thin the body, their rate (tile widths over the shaft's width), their rate
 * down against across (long streaks of heavier fall), the octaves of their noise, and how it is gathered (1 as it is; more
 * gathers it into planes of heavier and lighter fall).
 */
export interface Fibres { thick: number; rate: number; long: number; octaves: number; gather: number }
/** A thin fibre stops short of the ground (virga): the height it fades from. */
const VIRGA = 0.45
/** The middle of the curtain against the shaft's own strength: its soft flanks take the rest. */
const HEAVY = 1.5
/** Raster px per sky px at most, and raster px in a curtain at most. */
const RASTER = 0.6, RASTER_PX = 6000
const NOISE_SEED = 7351

function shareDown(stops: typeof RAIN_DOWN | typeof SNOW_DOWN, t: number): number {
  for (let n = 1; n < stops.length; n++) {
    const [t0, a0] = stops[n - 1], [t1, a1] = stops[n]
    if (t <= t1) return a0 + (a1 - a0) * smoothstep(t0, t1, t)
  }
  return 0
}

export function curtain(ctx: Ctx2D, s: Omit<ShaftDesc, 'id'>, snow: boolean, env: PaintEnv, fibres: Fibres) {
  const { top, bottom, w, lean, rgb, seed } = s
  const h = bottom - top, alpha = Math.min(0.95, s.alpha)
  if (h <= 1 || w < 1 || alpha < 0.01) return
  const side = w * REACH * (1 + WAVER) * (1 + SPREAD), left = Math.min(0, lean) - side, wide = 2 * side + Math.abs(lean)
  const k = Math.min(RASTER, Math.sqrt(RASTER_PX / (wide * h)))
  const cols = Math.max(2, Math.ceil(wide * k)), rows = Math.max(2, Math.ceil(h * k))
  const sheet = env.canvas(cols, rows)
  const image = sheet.ctx.createImageData(cols, rows)
  const tile = detailTile(NOISE_SEED, fibres.octaves), ou = (seed % 991) / 991, ov = (seed % 617) / 617
  const [r, g, b] = rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255))
  // Where it begins under the base wavers across it, by a slow noise of its own (its top is near the base, so read as it stands there).
  const starts = Float32Array.from({ length: cols }, (_, i) => RAGGED * tileAt(tile, ((left + ((i + 0.5) / cols) * wide) / w) * 0.35 + ov, ou))
  const data = image.data, stops = snow ? SNOW_DOWN : RAIN_DOWN
  for (let j = 0, at = 0; j < rows; j++) {
    const t = (j + 0.5) / rows, spread = 1 + SPREAD * t, virga = smoothstep(VIRGA, 1.2, t)
    // Past the widest the bell can reach on this row (its fibre at most 1) nothing falls, whatever the noise.
    const reach = REACH * spread * (1 + WAVER)
    for (let i = 0; i < cols; i++, at += 4) {
      data[at] = r; data[at + 1] = g; data[at + 2] = b
      const across = (left + ((i + 0.5) / cols) * wide - lean * t) / w, start = starts[i]
      // Above its ragged top, or beyond its reach, the curtain lays nothing (its density 0: an alpha of 0).
      if (t <= start || Math.abs(across) >= reach) { data[at + 3] = 0; continue }
      const noise = 2 * tileAt(tile, across * fibres.rate + ou, t * fibres.rate * fibres.long + ov) - 1
      const fibre = Math.max(-1, Math.min(1, fibres.gather * noise))
      const down = shareDown(stops, (t - start) / (1 - start))
      const out = Math.min(1, Math.abs(across) / (REACH * spread * (1 + WAVER * fibre)))
      // A soft bell across, with no shoulder: the flank is lost in the air, not cut.
      const q = 1 - out * out, body = q * q * Math.sqrt(q)
      const short = virga ? 1 - virga * smoothstep(0.1, -0.5, fibre) : 1
      const density = Math.max(0, HEAVY * down * body * short * (1 + fibres.thick * fibre))
      data[at + 3] = Math.round(255 * (1 - (1 - alpha) ** density))
    }
  }
  sheet.ctx.putImageData(image, 0, 0)
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(sheet.canvas as CanvasImageSource, s.x + left, top, wide, h)
  ctx.restore()
}

/** The curtains under the far banks that rain or snow, on their cloud layer's band (each also a period over, to wrap); `over` is what a hand lays on each. */
export function paintShafts(ctx: Ctx2D, desc: LayerOf<'shafts'>, env: PaintEnv, fibres: Fibres, over?: (s: Omit<ShaftDesc, 'id'>) => void): void {
  const { bounds, period } = desc
  for (const s of desc.shafts) {
    for (const k of [-1, 0, 1]) {
      const x = s.x + k * period
      if (x + s.w + Math.abs(s.lean) < bounds.x || x - s.w - Math.abs(s.lean) > bounds.x + bounds.w) continue
      curtain(ctx, { ...s, x }, desc.precip === 'snow', env, fibres)
      over?.({ ...s, x })
    }
  }
}
