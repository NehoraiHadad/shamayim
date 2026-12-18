import { clampTodayToNow, NOW_FIELDS, nowFromHours, todayRainFromNow, type NowField } from '../../domain/correction/follow'
import { zoneOffsets } from '../../domain/time'
import type { CurrentWeather, DayPoint, HourPoint, NowcastPoint } from '../../domain/types'
import { num, numOrNull, obj, str } from './guards'
import { mapCurrent } from './mapCurrent'
import { mapDays } from './mapDays'
import { mapHours } from './mapHours'
import { mapNowcast } from './mapNowcast'

export interface MappedForecast {
  elevation: number
  current: CurrentWeather
  hours: HourPoint[]
  days: DayPoint[]
  nowcast: NowcastPoint[] | null
  /** The response's offset from UTC (Israel: 7200 in winter, 10800 in summer). */
  utcOffsetSeconds: number
}

/**
 * `calibrateRain: false` shows the hourly chance as given: for the MET Norway fallback, whose chance is the IMS city
 * forecast's own, not Open-Meteo's overconfident blend that the calibration table was fitted on (domain/correction/rain).
 */
export function mapForecast(input: unknown, { calibrateClouds = true, calibrateRain = true } = {}): MappedForecast {
  const raw = obj(input, 'forecast')
  const elevation = num(raw.elevation, 'elevation')
  const time = str(obj(raw.current, 'current').time, 'current.time')
  const today = time.slice(0, 10)

  if (elevation < -250 || elevation > -100) {
    console.warn(`[shamayim] unexpected elevation ${elevation} m for a Jordan Valley point`)
  }

  // Israel: +2 h in winter, +3 h in summer. Absent (an older cached copy), assume standard time.
  const utcOffsetSeconds = numOrNull(raw.utc_offset_seconds) ?? 7200
  // That is the offset of the current moment; each hour takes its own (daylight-saving changes within the week).
  const offsetOf = zoneOffsets(typeof raw.timezone === 'string' ? raw.timezone : null, utcOffsetSeconds)
  const { hours, observedDirections, ecmwfCloud, adjustmentAtCurrent, dayCeilings, modelAtCurrent } =
    mapHours(raw, today, time, offsetOf, calibrateClouds, calibrateRain)
  const reading = mapCurrent(raw, observedDirections, ecmwfCloud, adjustmentAtCurrent)
  // "Now" is the corrected, blended hours at the current minute plus the current reading's short-term detail (its
  // distance from its own model's hourly series), so it does not jump to the hour row at the next hour.
  const residual: Partial<Record<NowField, number>> = {}
  for (const field of NOW_FIELDS) {
    const own = modelAtCurrent[field]
    const value = reading[field]
    if (own !== null && value !== null) residual[field] = value - own
  }
  const current = nowFromHours(reading, hours, residual)
  const days = clampTodayToNow(todayRainFromNow(mapDays(raw, today, dayCeilings), hours, time), current)
  return { elevation, current, hours, days, nowcast: mapNowcast(raw), utcOffsetSeconds }
}
