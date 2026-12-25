import { addMinutes as shiftMinutes } from './minutes'
import type { LocalDate, LocalTime } from './types'

/**
 * Open-Meteo returns wall-clock strings in the place's timezone ("2026-11-16T14:00").
 * We never pass them to `new Date()` (that would reinterpret them in the device's zone);
 * all logic works on the strings directly. ISO strings of equal format sort lexically.
 */

export function datePart(t: LocalTime): LocalDate {
  return t.slice(0, 10)
}

/** Minutes since local midnight. */
export function minutesOfDay(t: LocalTime): number {
  const h = Number(t.slice(11, 13))
  const m = Number(t.slice(14, 16))
  return h * 60 + m
}

export function hourOf(t: LocalTime): number {
  return Number(t.slice(11, 13))
}

/** "14:05" from a local timestamp. */
export function clockOf(t: LocalTime): string {
  return t.slice(11, 16)
}

/** Fraction of daylight elapsed (0 at sunrise, 1 at sunset); <0 before, >1 after. */
export function daylightFraction(now: LocalTime, sunrise: LocalTime, sunset: LocalTime): number {
  const n = minutesOfDay(now)
  const r = minutesOfDay(sunrise)
  const s = minutesOfDay(sunset)
  return (n - r) / Math.max(1, s - r)
}

/** A local timestamp moved by whole minutes (rounded), kept on the same date (clamped to 00:00–23:59). */
export function addMinutes(t: LocalTime, minutes: number): LocalTime {
  const shifted = shiftMinutes(t, minutes)
  const day = datePart(t)
  if (datePart(shifted) === day) return shifted
  return shifted < t ? `${day}T00:00` : `${day}T23:59`
}

/** Minutes between two local timestamps on the same date; positive when b is later. */
export function minutesBetween(a: LocalTime, b: LocalTime): number {
  return minutesOfDay(b) - minutesOfDay(a)
}

// One formatter: making it costs far more than formatting with it (the week's names, at every render of the page).
let weekday: Intl.DateTimeFormat | undefined
/** Weekday name in Hebrew for a local date. Uses noon UTC to stay date-stable. */
export function weekdayHe(date: LocalDate): string {
  const d = new Date(`${date}T12:00:00Z`)
  return (weekday ??= new Intl.DateTimeFormat('he-IL', { weekday: 'long', timeZone: 'UTC' })).format(d)
}

/** "16.11" short date label. */
export function shortDate(date: LocalDate): string {
  return `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}`
}

/** A wall-clock stamp's offset from UTC, seconds (Israel: 7200 in winter, 10800 in summer). */
export type OffsetOf = (t: LocalTime) => number

/** Either a fixed offset (seconds) or a per-stamp one, as a per-stamp function. */
export function offsetFn(offset: number | OffsetOf): OffsetOf {
  return typeof offset === 'number' ? () => offset : offset
}

const wallUtc = (t: LocalTime) =>
  Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +t.slice(11, 13) || 0, +t.slice(14, 16) || 0)

/**
 * Each wall-clock stamp's own UTC offset in `timezone`, so hours after a daylight-saving change are placed right
 * (Open-Meteo's `utc_offset_seconds` is the offset of the moment the forecast was read, not of every hour in it).
 * Falls back to `fallbackSeconds` where the zone is unknown. The same two-step lookup as the Worker's `cityTime`.
 */
export function zoneOffsets(timezone: string | null | undefined, fallbackSeconds: number): OffsetOf {
  if (!timezone) return () => fallbackSeconds
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return () => fallbackSeconds
  }
  const at = (ms: number) => {
    const p = Object.fromEntries(format.formatToParts(ms).map((x) => [x.type, x.value]))
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - ms) / 1000
  }
  const cache = new Map<string, number>()
  return (t) => {
    const key = t.slice(0, 16)
    const known = cache.get(key)
    if (known !== undefined) return known
    const wall = wallUtc(t)
    const offset = at(wall - at(wall - fallbackSeconds * 1000) * 1000)
    cache.set(key, offset)
    return offset
  }
}

/** Epoch ms of a wall-clock stamp at the given offset (fixed, or the stamp's own). */
export function epochOfLocal(t: LocalTime, offset: number | OffsetOf): number {
  return wallUtc(t) - offsetFn(offset)(t) * 1000
}
