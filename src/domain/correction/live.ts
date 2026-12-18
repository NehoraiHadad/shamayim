/**
 * Live correction: the IMS station network's current forecast anomaly around the place (Worker `/v1/live`), applied
 * to "now" and the next hours and fading with time. Held-out test at places without their own station
 * (research/verification/live_lapse.py, Gaussian 20 km): −10 % error now, −8 % an hour ahead, −3 % at 3 hours,
 * nothing useful beyond 12 hours. The decay slopes below are the ones fitted there.
 */
import { epochOfLocal, type OffsetOf } from '../time'
import type { DayPoint, HourPoint } from '../types'
import { followDays } from './follow'
import { atLead } from './table'

/** Hours after the stations measured, and how much of their anomaly to apply then. */
const DECAY_HOURS = [0, 1, 2, 3, 6, 12, 18] as const
const DECAY = [0.87, 0.782, 0.641, 0.521, 0.306, 0.151, 0] as const

export interface LiveAnomaly {
  /** Forecast − observed beyond the stations' usual error, °C (positive: the forecast is running warm). */
  anomaly: number
  /** When the stations measured, epoch ms. */
  observedAt: number
}

/** Share of the anomaly to remove `hours` after the measurement (none for hours long before it). */
export function liveDecay(hours: number): number {
  if (hours < -1) return 0
  return atLead(DECAY, Math.max(0, hours), DECAY_HOURS)
}

const round1 = (v: number) => Math.round(v * 10) / 10

/**
 * Hours with the live anomaly removed, and the days' highs and lows moved with them (the inputs are not changed).
 * "Now" follows the hours (follow.ts `followNow`), so it gets the shift once. `utcOffset` is each stamp's offset
 * (or one for all).
 */
export function applyLive(
  hours: HourPoint[], days: DayPoint[], live: LiveAnomaly | null, utcOffset: number | OffsetOf,
): { hours: HourPoint[]; days: DayPoint[] } {
  if (!live) return { hours, days }
  const shift = (stamp: string) =>
    -liveDecay((epochOfLocal(stamp, utcOffset) - live.observedAt) / 3600_000) * live.anomaly
  const out = hours.map((h) => {
    const s = shift(h.time)
    return s === 0 ? h : { ...h, temperature: round1(h.temperature + s) }
  })
  return { hours: out, days: followDays(days, hours, out) }
}
