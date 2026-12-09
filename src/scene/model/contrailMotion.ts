import { AHEAD_S } from '../../world/lifeAhead'
import { smoothstep } from '../../world/ridgeLighting'
import { trackAt } from './anim'
import type { LayerOf, Pt, Track } from './types'

export interface TrailProjection { point: Pt; widthPerM: number; visibility: number }

export interface ContrailMotion {
  puffs: { samples: TrailProjection[]; seed: number; ageS: number }[]
  head: Track | null
  lifeS: number
  spreadM: number
  endInS: number
}

export interface LaidPuff { point: Pt; width: number; alpha: number; ageS: number; seed: number | null }

// Linear between samples this many seconds apart. A paced trail (`lifeSchedule.ts` `airPace`) drifts ~30 times as fast as
// the real one, so its projected drift is sampled finely: 5 s keeps the worst midpoint error under ~0.5 CSS px in the
// three fixture views (60 s steps were 40–65 px off). Adjacent windows share the same samples after a handoff.
export const TRAIL_DRIFT_STEP_S = 5

export function trailTimeAt(layer: LayerOf<'contrail'>, phase: number, still: boolean): number {
  return still ? 0 : Math.min(AHEAD_S, Math.max(0, phase + layer.animated!.flight!.at))
}

/** A paced trail's drift and aging are laid anew this many times a second (its puffs move ≲ 2 px/s: half a px a step). */
export const TRAIL_LAY_HZ = 4
/**
 * Slow movers (`Track.coarse`) are judged for a new lay on this grid (a second's ticks): all of them on the same ticks, so
 * two planes in view do not step in turn (a union of their steps), and a fast close pass steps ≲ 2 px at most.
 */
export const COARSE_HZ = 15
export const coarsePhase = (phase: number) => Math.floor(phase * COARSE_HZ) / COARSE_HZ

/**
 * What the compositor keys a trail's frame on (`Track.coarse`): off while none of its puffs is yet emitted or all have died
 * (a trail laid ahead of its plane's crossing keeps no loop busy); else its head's whole device px while its plane flies,
 * and its drift in steps of `TRAIL_LAY_HZ`.
 */
export function trailState(layer: LayerOf<'contrail'>, phase: number, still: boolean, dpr: number): string {
  const t = trailTimeAt(layer, phase, still), { puffs, lifeS, head, endInS } = layer.trail
  if (!layer.animated!.flight!.coarse) return `${t}`
  if (!puffs.some((p) => p.ageS + t >= 0 && p.ageS + t <= lifeS)) return 'off'
  const tip = head && t < endInS ? trackAt(head, coarsePhase(phase), still) : null
  return `${Math.floor(trailTimeAt(layer, coarsePhase(phase), still) * TRAIL_LAY_HZ)}${tip ? `@${Math.round(tip.x * dpr)},${Math.round(tip.y * dpr)}` : ''}`
}

const mix = (a: number, b: number, f: number) => a + (b - a) * f
const rotateScale = ([x, y]: Pt, turn: number, scale: number): Pt => {
  const c = scale * Math.cos(turn), s = scale * Math.sin(turn)
  return [c * x - s * y, s * x + c * y]
}

/** Advance age on the scene timeline, independently for each emission. Widths are CSS px at each puff's altitude. */
export function trailAt(layer: LayerOf<'contrail'>, phase: number, still = false): LaidPuff[] {
  const { puffs, head, lifeS, spreadM, endInS } = layer.trail
  const t = trailTimeAt(layer, phase, still)
  const flight = trackAt(layer.animated!.flight, phase, still)!
  const base = layer.placed!
  const turn = (base.turn ?? 0) + flight.turn, scale = base.scale * flight.scale
  const x = base.x + flight.x, y = base.y + flight.y
  const sample = t / TRAIL_DRIFT_STEP_S
  const i = Math.min(AHEAD_S / TRAIL_DRIFT_STEP_S - 1, Math.floor(sample)), f = sample - i
  const lay = (point: Pt, widthPerM: number, visibility: number, ageS: number, seed: LaidPuff['seed']): LaidPuff => {
    const age = ageS / lifeS
    const width = Math.max(0.6, Math.min(10, mix(40, spreadM, age) * widthPerM))
    const alpha = (0.62 - 0.3 * age) * (1 - smoothstep(0.55, 1, age)) * visibility
    return { point, width, alpha, ageS, seed }
  }
  const out: LaidPuff[] = []
  for (const puff of puffs) {
    const age = puff.ageS + t
    if (age < 0 || age > lifeS) continue
    const a = puff.samples[i], b = puff.samples[i + 1]
    const [px, py] = rotateScale([mix(a.point[0], b.point[0], f), mix(a.point[1], b.point[1], f)], turn, scale)
    out.push(lay([x + px, y + py], mix(a.widthPerM, b.widthPerM, f), mix(a.visibility, b.visibility, f), age, puff.seed))
  }
  // The continuous tip shares the airliner's sampled dome path and ends at its last emission.
  if (head && t < endInS) {
    const tip = trackAt(head, phase, still)!
    const last = out.at(-1)
    // A grid emission at the head already ends the ribbon. Keep its identity without introducing a zero-length edge.
    if (last?.ageS === 0) last.point = [tip.x, tip.y]
    else out.push(lay([tip.x, tip.y], tip.scale, tip.alpha, 0, null))
  }
  return out
}
