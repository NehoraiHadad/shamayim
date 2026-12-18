import { THRESHOLDS as T } from '../../config/thresholds'
import { conditionOf, type ConditionKind } from '../../domain/conditions'
import { addMinutes } from '../../domain/minutes'
import { rainRowFor } from '../../domain/rainHour'
import { datePart, hourOf } from '../../domain/time'
import type { DayPoint, Forecast, HourPoint, LocalTime } from '../../domain/types'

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

/** The rain row of the slot opening at `h`: of the rows covering its `step` hours, the one with the highest chance. */
function rainOfSlot(hours: readonly HourPoint[], h: HourPoint, step: number): HourPoint {
  let best: HourPoint | null = null
  for (let k = 0; k < step; k++) {
    const stamp = rainRowFor(addMinutes(h.time, k * 60))
    const row = hours.find((r) => r.time === stamp)
    if (!row) continue
    const score = (r: HourPoint) => (r.rainChance ?? r.precipProb ?? -1) + (r.weatherCode >= 51 ? 0.5 : 0)
    if (!best || score(row) > score(best)) best = row
  }
  return best ?? h
}

/**
 * The icon of an hour slot: the precipitation of the hour it opens (the rain row, `rainRowFor`), else the dry sky of its
 * own instant (a wet code on the slot's own row is the hour before's rain, so its sky is read from the cover).
 */
function slotKind(h: HourPoint, rain: HourPoint): ConditionKind {
  if (rain !== h && rain.weatherCode >= 51) return conditionOf(rain.weatherCode, h.cloudCover)
  return conditionOf(rain !== h && h.weatherCode >= 51 ? 3 : h.weatherCode, h.cloudCover)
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
    // A rain row covers the hour that ends at its stamp (domain/rainHour.ts), so the slot labelled 15:00 reads the rain
    // of 15:00–16:00 from the row stamped 16:00 (a two-hour slot, the wetter of 16:00 and 17:00): its chance, its "?"
    // and its wet icon. Temperature, wind and cloud are instantaneous and stay the slot's own (the "now" slot's are the
    // reading's). Past the last row the slot keeps its own.
    const rain = rainOfSlot(f.hours, h, stepHours)
    // The hour's own (calibrated) chance; older cached answers have only the blended value.
    const known = rain.rainChance ?? rain.precipProb
    const prob = known ?? 0
    const weather = isNow ? f.current : h
    const unknown = known == null && rain.weatherCode >= 51 && rain.precipitation >= T.nowcast.wetMm
    return {
      type: 'hour',
      time: h.time,
      temp: weather.temperature,
      kind: isNow ? conditionOf(weather.weatherCode, weather.cloudCover) : slotKind(h, rain),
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
