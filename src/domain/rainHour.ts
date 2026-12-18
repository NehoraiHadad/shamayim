import { addMinutes } from './minutes'
import type { LocalTime } from './types'

/**
 * Open-Meteo's hourly `precipitation`, `precipitation_probability` and a wet `weather_code` stamped HH:00 describe the
 * hour that ends then (HH−1 → HH; https://open-meteo.com/en/docs). Temperature, wind and cloud are instantaneous and
 * need none of this. Every place that turns an hourly rain row into words or a clock goes through these helpers.
 */

/** When the rain hour stamped `time` begins: the row "15:00" is the rain of 14:00–15:00. */
export const rainHourStart = (time: LocalTime): LocalTime => addMinutes(time, -60)

/** Whether any of the rain hour stamped `time` is still to come at `now` (a row that ended at `now` has fallen). */
export const rainHourAhead = (time: LocalTime, now: LocalTime): boolean => time > now

/** Whether the rain hour stamped `time` overlaps the window [from, to). */
export const rainHourIn = (time: LocalTime, from: LocalTime, to: LocalTime): boolean =>
  time > from && rainHourStart(time) < to

/** When the rain of the hour stamped `time` can start, seen from `now`: the hour's start, or now when it has begun. */
export function rainStartAt(time: LocalTime, now: LocalTime): LocalTime {
  const start = rainHourStart(time)
  return start > now ? start : now
}

/** The stamp of the rain row that covers the hour beginning at `time` ("14:00" → the row "15:00"). */
export const rainRowFor = (time: LocalTime): LocalTime => addMinutes(time, 60)
