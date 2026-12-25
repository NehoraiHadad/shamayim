/**
 * Today's low as the IMS station at the place measured it, once there is something measured (the Worker's `/v1/live`,
 * worker/src/lowSoFar.ts). A low at dawn is a fact by breakfast, yet the app went on showing the forecast's.
 *
 * At 79 stations over a year (29,758 days, docs/audits/lows-2026-12-25.md) the low shown at 10:00 goes from 1.16 to
 * 0.19 °C off. One day in six has its low after 09:00, mostly in the evening, so the hours still ahead keep their say.
 */
import { epochOfLocal, type OffsetOf } from '../time'
import type { DayPoint, HourPoint, LocalDate } from '../types'
import { isRural } from './region'
import type { Place } from '../../config/place'

export interface MeasuredLow {
  /** The local date it belongs to. */
  date: LocalDate
  /** The lowest temperature since midnight, °C. */
  temperature: number
  /** Measured without a break from midnight until here, epoch ms. */
  until: number
  /** Ground height at the station, m. */
  height: number
  /** Whether the station stands inside a town. */
  town: boolean
}

/** The station's ground may differ from the place's by this much, m: cold air settles by height. */
const MAX_DZ = 50
/**
 * Further than this from the forecast's low it is taken for a faulty sensor. The forecast itself was more than 8 °C off
 * on 30 of 31,293 station days, and again on 22 Dec 2026 (Shave Ziyyon: 13 against 4 measured),
 * and more than 12 °C once.
 */
const MAX_OFF = 12

/**
 * Whether the station can speak for the place: at its height, and not a field mast for a town or a town's for a village
 * (their lows part by 2–3 °C on calm nights, research/verification/results/region_correction.md).
 */
export function lowSpeaksFor(low: MeasuredLow, place: Pick<Place, 'settlementType' | 'population' | 'featureCode'>,
  elevation: number | null): boolean {
  if (elevation === null || !(Math.abs(low.height - elevation) <= MAX_DZ)) return false
  return isRural(place) !== low.town
}

/**
 * The days with today's low as measured. After sunrise: the lower of the measured low and the forecast of the hours the
 * station has not measured yet. Before it the night's coldest hours are still ahead, so the forecast low stands, unless
 * it was already colder. The inputs are not changed.
 */
export function applyMeasuredLow(days: DayPoint[], hours: readonly HourPoint[], low: MeasuredLow | null, today: LocalDate,
  offsetOf: OffsetOf): DayPoint[] {
  if (!low || low.date !== today) return days
  const i = days.findIndex((d) => d.date === today)
  const day = days[i]
  if (!day || Math.abs(low.temperature - day.tempMin) > MAX_OFF) return days
  const nightOver = low.until >= epochOfLocal(day.sunrise, offsetOf)
  const ahead = nightOver
    ? Math.min(...hours.filter((h) => h.time.slice(0, 10) === today && epochOfLocal(h.time, offsetOf) > low.until).map((h) => h.temperature))
    : day.tempMin
  const tempMin = Math.min(low.temperature, ahead)
  if (!nightOver && tempMin === day.tempMin) return days
  const out = days.slice()
  // A measured low has no doubt left between the models (the pale end of the range bar).
  out[i] = { ...day, tempMin, ...(tempMin === low.temperature && nightOver ? { spread: { ...day.spread, tempMin: 0 } } : {}) }
  return out
}
