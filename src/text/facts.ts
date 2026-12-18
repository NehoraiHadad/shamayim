import { THRESHOLDS as T } from '../config/thresholds'
import { conditionOf, isWet, type ConditionKind } from '../domain/conditions'
import { rainHourIn, rainStartAt } from '../domain/rainHour'
import { hourOf } from '../domain/time'
import type { DayPoint, Forecast, HourPoint, LocalTime } from '../domain/types'
import { worstPm10Mean24 } from './airQuality'

/** Weather facts for a time window, extracted from the forecast (pure). */
export interface WindowFacts {
  /** The hours whose instant (temperature, wind, cloud) falls in the window, the first floored to its hour. */
  hours: HourPoint[]
  /**
   * The rows whose rain hour overlaps the window: a row covers the hour that ends at its stamp (domain/rainHour.ts), so
   * the row that ended at the window's start has already fallen and the row just after its end still belongs to it.
   */
  rainHours: HourPoint[]
  rainProb: number
  /** When the rain begins: the start of its hour, or the window's start when that hour has begun. */
  rainStart: LocalTime | null
  rainMm: number
  /** What falls in the window's wet hours: rain, snow, or both. */
  precipKind: PrecipKind
  /** Millimetres of the hours that fall as rain, not snow (snow's water equivalent floods no stream that day). */
  liquidMm: number
  thunder: boolean
  peakWind: { speed: number; gusts: number; time: LocalTime } | null
  /** The window's highest hourly PM10: what the eye sees as haze. */
  pm10Max: number | null
  /** The window's worst trailing 24-hour PM10 mean, the health words' measure (`airQuality.ts`). */
  pm10Mean24: number | null
  heatSpan: [LocalTime, LocalTime] | null
}

export function hoursBetween(f: Forecast, from: LocalTime, to: LocalTime): HourPoint[] {
  const start = `${from.slice(0, 13)}:00`
  return f.hours.filter((h) => h.time >= start && h.time < to)
}

/**
 * How to read an hour's rain chance in a window's words. The backup source (MET Norway, docs/plans/forecast-fallback.md)
 * has no chance when no IMS city forecast is near; when no hour of the window knows one, an hour the model itself rains
 * in (a wet code and at least 0.1 mm) counts as "possible", never "likely", so a wet day is not described as dry.
 */
export function chanceReader(hours: readonly HourPoint[]): (h: HourPoint) => number {
  const unknown = hours.length > 0 && hours.every((h) => h.precipProb === null)
  if (!unknown) return (h) => h.precipProb ?? 0
  return (h) => (h.weatherCode >= 51 && h.precipitation >= T.nowcast.wetMm ? T.rain.possible : 0)
}

export type PrecipKind = 'rain' | 'snow' | 'mixed'

/** Snow when every wet hour is snow, mixed when snow comes with rain, otherwise rain. */
export function precipKindOf(hours: readonly HourPoint[]): PrecipKind {
  const kinds = hours.map((h) => conditionOf(h.weatherCode))
  if (!kinds.includes('snow')) return 'rain'
  return kinds.some(isWet) ? 'mixed' : 'snow'
}

/** The rows whose rain hour overlaps [from, to). */
export const rainHoursBetween = (f: Forecast, from: LocalTime, to: LocalTime): HourPoint[] =>
  f.hours.filter((h) => rainHourIn(h.time, from, to))

export function windowFacts(f: Forecast, from: LocalTime, to: LocalTime, heatHours: number = T.heatHours): WindowFacts {
  const hours = hoursBetween(f, from, to)
  const rainHours = rainHoursBetween(f, from, to)
  const chance = chanceReader(rainHours)
  const probs = rainHours.map(chance)
  const rainProb = probs.length ? Math.max(...probs) : 0
  const startRow = rainHours.find((h) => chance(h) >= T.rain.startHour)
    ?? rainHours.find((h) => chance(h) >= T.rain.possible)
  const rainMm = rainHours.reduce((s, h) => s + h.precipitation, 0)
  const precipKind = precipKindOf(rainHours.filter((h) => chance(h) >= T.rain.possible))
  const liquidMm = rainHours.filter((h) => conditionOf(h.weatherCode) !== 'snow').reduce((s, h) => s + h.precipitation, 0)
  const thunder = rainHours.some((h) => h.weatherCode >= 95)
  const windiest = hours.reduce<HourPoint | null>(
    (best, h) => (!best || h.windGusts > best.windGusts ? h : best), null)
  const air = (f.air ?? []).filter((a) => a.time >= from.slice(0, 13) && a.time < to)
  const pm = air.map((a) => a.pm10).filter((v): v is number => v !== null)
  const hot = hours.filter((h) => h.temperature >= heatHours)
  return {
    hours,
    rainHours,
    rainProb,
    rainStart: startRow ? rainStartAt(startRow.time, from) : null,
    rainMm,
    precipKind,
    liquidMm,
    thunder,
    peakWind: windiest
      ? { speed: Math.max(...hours.map((h) => h.windSpeed)), gusts: windiest.windGusts, time: windiest.time }
      : null,
    pm10Max: pm.length ? Math.max(...pm) : null,
    pm10Mean24: f.air ? worstPm10Mean24(f.air, from, to) : null,
    heatSpan: hot.length ? [hot[0].time, hot[hot.length - 1].time] : null,
  }
}

/** Most representative sky for a set of daylight hours (ignores precipitation kinds). */
export function dominantSky(hours: HourPoint[], fallbackCode: number): ConditionKind {
  const day = hours.filter((h) => hourOf(h.time) >= 8 && hourOf(h.time) <= 17)
  if (!day.length) return conditionOf(fallbackCode)
  const cover = day.reduce((s, h) => s + h.cloudCover, 0) / day.length
  if (day.some((h) => conditionOf(h.weatherCode) === 'fog') && cover < 50) return 'fog'
  if (cover < 25) return 'clear'
  if (cover < 70) return 'partly'
  return 'cloudy'
}

export function findDay(f: Forecast, date: string): DayPoint | undefined {
  return f.days.find((d) => d.date === date)
}

export function nextDate(f: Forecast, date: string): string | undefined {
  const i = f.days.findIndex((d) => d.date === date)
  return i >= 0 ? f.days[i + 1]?.date : undefined
}
