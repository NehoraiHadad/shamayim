import { THRESHOLDS as T } from '../../config/thresholds'
import { conditionOf, type ConditionKind } from '../../domain/conditions'
import { addMinutes } from '../../domain/minutes'
import { rainRowFor } from '../../domain/rainHour'
import { datePart, hourOf } from '../../domain/time'
import type { DayPoint, Forecast, LocalTime } from '../../domain/types'

export interface HourSlot {
  type: 'hour'
  time: LocalTime
  temp: number
  kind: ConditionKind
  isDay: boolean
  /** Rain chance worth showing (≥ showRainProb), otherwise null. */
  prob: number | null
  /**
   * The hour rains in the model but its chance is not known (the backup source far from any IMS city): shown as "?",
   * not as no chance.
   */
  probUnknown?: true
  /** Mean wind, km/h. */
  wind: number
  isNow: boolean
}

export interface SunSlot {
  type: 'sun'
  time: LocalTime
  rise: boolean
}

export type TimelineSlot = HourSlot | SunSlot

function isDaylight(time: LocalTime, days: DayPoint[]): boolean {
  const day = days.find((d) => d.date === datePart(time))
  if (!day) return true
  const hourEnd = `${time.slice(0, 13)}:59`
  return hourEnd >= day.sunrise && time < day.sunset
}

/**
 * Hourly slots in [from, to) (from is floored to its hour), every `stepHours`,
 * with sunrise/sunset markers inserted where they fall.
 */
export function buildTimeline(
  f: Forecast,
  from: LocalTime,
  to: LocalTime,
  now: LocalTime,
  stepHours = 1,
): TimelineSlot[] {
  const startKey = `${from.slice(0, 13)}:00`
  const nowKey = `${now.slice(0, 13)}:00`
  const hours = f.hours.filter(
    (h) => h.time >= startKey && h.time < to && hourOf(h.time) % stepHours === 0,
  )
  const slots: TimelineSlot[] = hours.map((h) => {
    const isNow = h.time === nowKey
    // A rain row covers the hour that ends at its stamp (domain/rainHour.ts): the row stamped with the current hour has
    // already fallen, so the "now" slot reads the hour now under way, the next row (the last row stays its own).
    const rain = isNow ? f.hours.find((r) => r.time === rainRowFor(h.time)) ?? h : h
    // The hour's own (calibrated) chance; older cached answers have only the blended value.
    const known = rain.rainChance ?? rain.precipProb
    const prob = known ?? 0
    const weather = isNow ? f.current : h
    const unknown = known == null && rain.weatherCode >= 51 && rain.precipitation >= T.nowcast.wetMm
    return {
      type: 'hour',
      time: h.time,
      temp: weather.temperature,
      kind: conditionOf(weather.weatherCode, weather.cloudCover),
      isDay: isDaylight(h.time, f.days),
      prob: prob >= T.showRainProb ? prob : null,
      ...(unknown ? { probUnknown: true as const } : {}),
      wind: weather.windSpeed,
      isNow,
    }
  })
  for (const d of f.days) {
    // The calendar sunrise and sunset, labelled "זריחה"/"שקיעה". The time the sun goes behind the land around (visibleSunset)
    // is shown only by the scene: next to that word it reads as a wrong sunset (docs/design/VISIBLE-SUN-WORDING.md).
    for (const [time, rise] of [[d.sunrise, true], [d.sunset, false]] as const) {
      if (time <= from || time >= to) continue
      const at = slots.findIndex((s) => s.time > time)
      if (at <= 0) continue
      slots.splice(at, 0, { type: 'sun', time, rise })
    }
  }
  return slots
}

/** Window that starts at the current hour and spans the next 24 hours. */
export function next24h(f: Forecast, now: LocalTime): TimelineSlot[] {
  const start = `${now.slice(0, 13)}:00`
  // Include the point exactly 24 hours ahead, even when it is the last available hour.
  return buildTimeline(f, now, addMinutes(start, 25 * 60), now)
}
