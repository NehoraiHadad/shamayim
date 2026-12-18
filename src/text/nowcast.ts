import { THRESHOLDS as T } from '../config/thresholds'
import { minutesBetweenLocal } from '../domain/minutes'
import { rainHourStart } from '../domain/rainHour'
import type { Forecast, HourPoint, LocalTime, RadarTiming } from '../domain/types'

/**
 * When rain starts or stops at the place, for the summary's lead. `radar`: the rain map's own numbers (minutes are worth
 * saying); `model`: the models' hourly rows, which know the hour at best (Open-Meteo's 15-minute data is the hourly model
 * interpolated outside Central Europe and North America, so it is not read for minutes).
 */
export type RainChange =
  | { kind: 'start' | 'stop'; minutes: number; source: 'radar'; band: 0 | 1 | 2 | 3 }
  | { kind: 'stop'; minutes: number; source: 'model' }

const MINUTE = 60_000
/** UTC parsing is only arithmetic on local wall-clock values, independent of the device's timezone. */
export const localMillis = (time: LocalTime) => Date.parse(`${time}Z`)
export const afterMinutes = (time: LocalTime, minutes: number): LocalTime =>
  new Date(localMillis(time) + minutes * MINUTE).toISOString().slice(0, 16)

/** A timing read for another minute than this many minutes ago no longer describes now. */
const TIMING_MAX_AGE_MIN = 15

/** The rain map's timing as of `now`, or null when there is none or it was read for another moment. */
export function timingNow(t: RadarTiming | undefined, now: LocalTime): RadarTiming | null {
  if (!t) return null
  const age = minutesBetweenLocal(t.at, now)
  if (age < -1 || age > TIMING_MAX_AGE_MIN) return null
  const less = (m: number) => Math.max(0, m - Math.max(0, age))
  return { ...t, at: now, startsIn: t.startsIn === null ? null : less(t.startsIn),
    stopsIn: typeof t.stopsIn === 'number' ? less(t.stopsIn) : t.stopsIn, dryFor: less(t.dryFor) }
}

/** The start or stop the rain map times (none while it rains past its horizon, or with no time to give). */
export function radarChange(t: RadarTiming): RainChange | null {
  if (t.startsIn !== null) return { kind: 'start', minutes: t.startsIn, source: 'radar', band: t.band }
  if (typeof t.stopsIn === 'number') return { kind: 'stop', minutes: t.stopsIn, source: 'radar', band: t.band }
  return null
}

/** A row the models rain in: at least a gauge's tip, at a chance the summary would call possible. */
function wetRow(h: HourPoint): boolean {
  const chance = h.precipProb ?? (h.weatherCode >= 51 ? T.rain.possible : 0)
  return h.precipitation >= T.nowcast.wetMm && chance >= T.rain.possible
}

/**
 * Without the radar: the models' stop, from the hourly rows (each covers the hour ending at its stamp). It rains in the
 * hour under way, and from some hour within the horizon the rows stay dry for `dryRun` hours: the rain stops when that
 * dry hour begins. A start needs no lead of its own: the rain sentence names it by the hour ("בשעות הקרובות").
 */
export function modelChange(f: Pick<Forecast, 'hours'>, now: LocalTime): RainChange | null {
  const rows = f.hours.filter((h) => h.time > now && minutesBetweenLocal(now, rainHourStart(h.time)) <= T.nowcast.horizonMin + 60)
  if (!rows.length || !wetRow(rows[0])) return null
  for (let i = 1; i + T.nowcast.dryRun <= rows.length; i++) {
    const dry = rows.slice(i, i + T.nowcast.dryRun)
    if (dry.some(wetRow)) continue
    // A gap in the rows cannot stand for a dry spell.
    if (dry.some((h, k) => minutesBetweenLocal(rows[i - 1 + k].time, h.time) !== 60)) return null
    const minutes = minutesBetweenLocal(now, rainHourStart(rows[i].time))
    return minutes <= T.nowcast.horizonMin ? { kind: 'stop', minutes, source: 'model' } : null
  }
  return null
}
