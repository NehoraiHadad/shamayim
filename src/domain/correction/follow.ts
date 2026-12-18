/**
 * Keeping the day's high and low and the "now" reading in step with the corrected hours.
 *
 * Each correction (national tables, live anomaly, IMS blend) moves the hours. The days' highs and lows and the current
 * reading come from separate model fields, so without these they would keep the uncorrected values: "now" 33° under
 * a day's "עד 30°" (code audit, 18 Dec 2026, bug 2), and a Hero that jumps at the next hour (bug 7).
 */
import { bracketAt } from '../bracket'
import { feelsLike } from '../feelsLike'
import type { CurrentWeather, DayPoint, HourPoint, LocalTime } from '../types'

const round1 = (v: number) => Math.round(v * 10) / 10

/**
 * Days whose hours were moved, with the high and low moved by as much as the hourly high and low moved.
 * `before` and `after` are the same hours before and after a correction (same length and order).
 */
export function followDays(days: DayPoint[], before: readonly HourPoint[], after: readonly HourPoint[]): DayPoint[] {
  const shift = new Map<string, { maxBefore: number; maxAfter: number; minBefore: number; minAfter: number }>()
  after.forEach((h, i) => {
    const date = h.time.slice(0, 10)
    const s = shift.get(date) ?? { maxBefore: -Infinity, maxAfter: -Infinity, minBefore: Infinity, minAfter: Infinity }
    s.maxBefore = Math.max(s.maxBefore, before[i].temperature); s.maxAfter = Math.max(s.maxAfter, h.temperature)
    s.minBefore = Math.min(s.minBefore, before[i].temperature); s.minAfter = Math.min(s.minAfter, h.temperature)
    shift.set(date, s)
  })
  let changed = false
  const out = days.map((d) => {
    const s = shift.get(d.date)
    if (!s || !Number.isFinite(s.maxBefore) || (s.maxAfter === s.maxBefore && s.minAfter === s.minBefore)) return d
    changed = true
    return { ...d, tempMax: round1(d.tempMax + s.maxAfter - s.maxBefore), tempMin: round1(d.tempMin + s.minAfter - s.minBefore) }
  })
  return changed ? out : days
}

/** The fields of "now" that follow the hourly blend. */
export type NowField = 'temperature' | 'humidity' | 'windSpeed' | 'windGusts'
export const NOW_FIELDS: readonly NowField[] = ['temperature', 'humidity', 'windSpeed', 'windGusts']

/** A field of the hours at a minute, linear between the rows around it; null where it is unknown. */
export function hourlyAt(hours: readonly HourPoint[], field: NowField, at: LocalTime): number | null {
  const { before, after, fraction } = bracketAt(hours, at)
  const a = before?.[field] ?? null
  const b = after && fraction > 0 ? after[field] ?? null : null
  if (a === null) return null
  return b === null ? a : a + (b - a) * fraction
}

/**
 * "Now" from the corrected hours at its minute, plus the provider's short-term detail: `residual[field]` is how far
 * its own current reading sits from its own hourly series at that minute (ICON's 15-minute detail). Feels-like is
 * computed from the result (domain/feelsLike). A field the hours lack keeps the current value.
 */
export function nowFromHours(current: CurrentWeather, hours: readonly HourPoint[],
  residual: Partial<Record<NowField, number>> = {}): CurrentWeather {
  const value = (field: NowField) => {
    const v = hourlyAt(hours, field, current.time)
    return v === null ? null : v + (residual[field] ?? 0)
  }
  const temperature = value('temperature')
  const humidity = value('humidity')
  const windSpeed = value('windSpeed')
  const windGusts = value('windGusts')
  const out: CurrentWeather = { ...current }
  if (temperature !== null) out.temperature = round1(temperature)
  if (humidity !== null && current.humidity !== null) out.humidity = Math.round(Math.min(100, Math.max(0, humidity)))
  if (windSpeed !== null) out.windSpeed = round1(Math.max(0, windSpeed))
  if (windGusts !== null) out.windGusts = round1(Math.max(out.windSpeed, windGusts))
  else out.windGusts = Math.max(out.windGusts, out.windSpeed)
  out.feelsLike = feelsLike(out.temperature, out.windSpeed, out.humidity)
  return out
}

/**
 * "Now" moved by as much as a correction moved the hours at its minute (`before` → `after`, same rows), so a
 * correction reaches it exactly once.
 */
export function followNow(current: CurrentWeather, before: readonly HourPoint[], after: readonly HourPoint[]): CurrentWeather {
  if (before === after) return current
  const residual: Partial<Record<NowField, number>> = {}
  for (const field of NOW_FIELDS) {
    const was = hourlyAt(before, field, current.time)
    const raw = current[field]
    if (was !== null && raw !== null) residual[field] = raw - was
  }
  return nowFromHours(current, after, residual)
}

/** Today's high never below "now", nor its low above it. */
export function clampTodayToNow(days: DayPoint[], current: CurrentWeather): DayPoint[] {
  const date = current.time.slice(0, 10)
  const t = current.temperature
  let changed = false
  const out = days.map((d) => {
    if (d.date !== date || (d.tempMax >= t && d.tempMin <= t)) return d
    changed = true
    return { ...d, tempMax: Math.max(d.tempMax, t), tempMin: Math.min(d.tempMin, t) }
  })
  return changed ? out : days
}

/**
 * Today's chance of rain from the hours still ahead (an hour's row covers the hour ending at its stamp, so rows
 * stamped after `now`, up to the next midnight), not the day's maximum, which keeps a wet morning's 90 % on a dry
 * evening. Read from the uncalibrated `precipProb`, the same scale as the daily value (correction/rain.ts).
 */
export function todayRainFromNow(days: DayPoint[], hours: readonly HourPoint[], now: LocalTime): DayPoint[] {
  const date = now.slice(0, 10)
  const i = days.findIndex((d) => d.date === date)
  if (i < 0 || days[i].precipProbMax === null) return days
  const end = i + 1 < days.length ? `${days[i + 1].date}T00:00` : `${date}T23:59`
  let max: number | null = null
  let any = false
  for (const h of hours) {
    if (h.time <= now || h.time > end) continue
    any = true
    if (h.precipProb !== null) max = Math.max(max ?? 0, h.precipProb)
  }
  if (!any || max === null || max >= days[i].precipProbMax) return days
  const out = days.slice()
  out[i] = { ...days[i], precipProbMax: Math.round(max) }
  return out
}
