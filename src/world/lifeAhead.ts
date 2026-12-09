import { hashId } from '../data/landmarks/hash'
import type { FlightPoint, FlockSample, HighPlane, LowSample, TrailPuff } from './life'

export const AHEAD_S = 120
export const AHEAD_STEP_S = 2
/** A paced airliner (`lifeSchedule.ts` `airPace`) sweeps its curve on the dome fast: sampled finely, so the straight steps
 * between samples stay within ~0.25 CSS px of its true path (2 s steps were up to ~4 px off at the closest passes). */
export const HIGH_STEP_S = 0.5

function sample<T>(t: number, first: T, at: (t: number) => T, step = AHEAD_STEP_S): T[] {
  return [first, ...Array.from({ length: AHEAD_S / step }, (_, i) => at(t + (i + 1) * step))]
}

// Only sample 0 casts a terrain sight line. The 60 s hold can change a foreground copy's membership or depth at the
// rebuild: 229 of 3969 matching fixture base-layer pairs had a change whose sprite bounds overlapped drawn land.
const flockSample = ({ azimuth, altitude, distanceM, fade }: FlockSample): FlockSample => ({ azimuth, altitude, distanceM, fade })
export const flockAhead = (t: number, end: number, first: FlockSample, at: (t: number) => FlockSample) =>
  sample(t, flockSample(first), (tau) => flockSample(at(Math.min(tau, end))))

const lowSample = ({ at, ahead, fieldKm, overFieldM }: LowSample): LowSample => ({ at, ahead, fieldKm, overFieldM })
export const lowAhead = (t: number, end: number, first: LowSample, at: (t: number) => LowSample) =>
  sample(t, lowSample(first), (tau) => lowSample(at(Math.min(tau, end))))

export const highAhead = (t: number, end: number, first: FlightPoint | null, at: (t: number) => FlightPoint) =>
  sample(t, first, (tau) => tau <= end ? at(tau) : null, HIGH_STEP_S)

/**
 * A trail's emissions lie on a grid of `step` s (the k-th at k·step; a paced trail's step is its real 20 s over its pace),
 * each seeded by its index; the one emission off the grid, the crossing's last, by `end`.
 */
export const onTrailGrid = (tau: number, step: number) => Math.abs(tau / step - Math.round(tau / step)) < 1e-6
export const trailPuffSeed = (id: string, emissionS: number, step: number) =>
  hashId(onTrailGrid(emissionS, step) ? `${id}:${Math.round(emissionS / step)}` : `${id}:end`)

/** Future puffs on the same emission grid as the aged trail (none before the crossing begins at `start`), plus its endpoint. */
export function trailAhead(plane: HighPlane, t: number, start: number, end: number, step: number, at: (t: number) => FlightPoint): TrailPuff[] {
  const until = Math.min(t + AHEAD_S, end)
  const puffs: TrailPuff[] = []
  const puff = (tau: number) => {
    const { e, n, up } = at(tau)
    // At raster time T this is P(τ) − wind · (τ − T), so at time t the drift places it at P(τ) + wind · (t − τ).
    puffs.push({ e: e - plane.driftE * (tau - t), n: n - plane.driftN * (tau - t), up, ageS: 0, inS: tau - t,
      seed: trailPuffSeed(plane.id, tau, step) })
  }
  for (let k = Math.max(Math.ceil(start / step - 1e-9), Math.floor(t / step) + 1); k * step <= until; k++) puff(k * step)
  if (end > t && end <= until && !onTrailGrid(end, step)) puff(end)
  return puffs
}
