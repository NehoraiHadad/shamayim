/**
 * IMS blend: the IMS city forecasts and INCA near the place (Worker `/v1/ims`) mixed into the hourly temperature,
 * humidity and wind for today to the day after (docs/plans/ims-blend.md).
 *
 * Measured on the Worker's forecast log (research/verification/ims_blend_weight.py, ims_blend_choices.py; one dry
 * week, 32 stations): the IMS share chosen on the first half of the week cut the error on the second half for every
 * lead and source (temperature today 1.10 → 0.90 °C with INCA; wind 4.9 → 4.1 km/h with the city forecast). The
 * shares below are about half the measured best, to be moved by the monthly log scorecard. The gain is local, so the
 * share fades with distance (and, for temperature, with height difference) and ends where far points start to hurt.
 * Where a city point and an INCA point are both near, their mean is used (better than either alone on the log).
 * Applied after the live correction, which then touches only the Open-Meteo share.
 */
import { epochOfLocal, hourOf, type OffsetOf } from '../time'
import type { DayPoint, HourPoint, LocalTime } from '../types'
import { followDays } from './follow'

/** One forecast step from the Worker: UTC epoch ms, temperature °C, relative humidity %, wind km/h. */
export type ImsStep = [time: number, temperature: number | null, humidity: number | null, wind: number | null]

export interface ImsPoint {
  source: 'city' | 'inca'
  /** Distance from the place, km. */
  km: number
  /** Ground height, m; null where unknown (no temperature share then). */
  height: number | null
  steps: ImsStep[]
}

type Variable = 'temperature' | 'humidity' | 'wind'
const COLUMN: Record<Variable, 1 | 2 | 3> = { temperature: 1, humidity: 2, wind: 3 }

/** The IMS share at a point within FULL_KM; 0 for a source the log found no use in. */
// Retuned 18 Dec 2026 on the forecast log 23 Nov–18 Dec (100 issues, 32 stations; ims_blend_weight.py chose each share on
// the first half of the issue days and scored it on the second, then all-data; shamayim-data/scorecard_log/ims_weights.txt):
// INCA temperature 0.3 → 0.5 (best 0.5–0.6), city temperature 0.3 → 0.4 (0.4–0.5), city humidity 0.2 → 0.3 (0.3–0.5),
// INCA humidity 0 → 0.2 (0.2–0.4), city wind 0.4 → 0.5 (0.5–0.6); each a step short of its best. On December's log the
// shipped blend's error fell in all nine lead × variable cells (e.g. today humidity 6.70 → 6.64 %, wind 4.32 → 4.29 km/h).
export const IMS_SHARE: Record<Variable, Record<ImsPoint['source'], number>> = {
  temperature: { city: 0.4, inca: 0.5 },
  humidity: { city: 0.3, inca: 0.2 },
  // INCA wind 0.4 → 0.7 on 8 Dec 2026: on the issues after 1 Dec (not used to choose it, the 2–7 Dec storm included) it
  // cut the wind error 5.93 → 5.25 km/h, consistent across days (research/verification/results/source_ranking.md).
  // The city share stays: it helped in dry weather and not in the storm.
  wind: { city: 0.5, inca: 0.7 },
}
/** Full share up to this distance, then linearly to none at END_KM. */
const FULL_KM = 3
const END_KM: Record<Variable, number> = { temperature: 7, humidity: 12, wind: 12 }
/** Temperature only: full share up to this height difference (m), none from DZ_END. */
const DZ_FULL = 100
const DZ_END = 300
/** Days after today that are blended (INCA covers 72 h; the forecaster writes the first three days). */
const LAST_DAY = 2
const HOUR = 3600_000
/** Longest gap between two steps read across (the city file is 6-hourly). */
const MAX_GAP = 6 * HOUR
/**
 * Between two city steps the day's temperature is a hump, not a line (a line from 08:00 to 14:00 reads the
 * late morning too cold). In these local hours the forecast's own curve is kept and the city's difference from it is what runs straight.
 * On the log, hours 08–17 of 9–25 Dec 2026: the whole day's error 1.30 → 1.26 °C a day ahead, no region worse. At night
 * the line is better in the mountains, so it stays. (docs/audits/forecast-2026-12-25.md)
 */
const CURVE_FROM = 8
const CURVE_TO = 17
/**
 * How much of the wind's shift the gust takes. On the same log the gust's error falls 5 % (5.82 → 5.54 km/h a day
 * ahead) with no region measurably worse; the whole shift gains more overall but hurts the Golan and the Negev.
 */
const GUST_FOLLOW = 0.5

const ramp = (x: number, full: number, end: number) => (x <= full ? 1 : x >= end ? 0 : (end - x) / (end - full))

/** How much of a point's share applies at the place, 0–1. */
export function placeFactor(variable: Variable, point: Pick<ImsPoint, 'km' | 'height'>, elevation: number | null): number {
  const near = ramp(point.km, FULL_KM, END_KM[variable])
  if (variable !== 'temperature' || near === 0) return near
  if (point.height === null || elevation === null || !Number.isFinite(elevation)) return 0
  return near * ramp(Math.abs(point.height - elevation), DZ_FULL, DZ_END)
}

/** The forecast's own value at an instant; undefined where it has no hour. */
type OwnAt = (t: number) => number | undefined

/**
 * A point's value at an instant, between steps up to MAX_GAP apart; null outside them. Linear, or with `own` along that
 * curve: the point's difference from it is linear (where the curve has all three instants).
 */
export function valueAt(steps: readonly ImsStep[], column: 1 | 2 | 3, t: number, own?: OwnAt): number | null {
  for (let i = 0; i < steps.length; i++) {
    const [ti, ...vi] = steps[i]
    const v = vi[column - 1]
    if (ti === t) return v
    if (ti > t) {
      if (i === 0) return null
      const [tp, ...vp] = steps[i - 1]
      const p = vp[column - 1]
      if (p === null || v === null || ti - tp > MAX_GAP) return null
      const f = (t - tp) / (ti - tp)
      const line = p + (v - p) * f
      const at = own?.(t), from = own?.(tp), to = own?.(ti)
      if (at === undefined || from === undefined || to === undefined) return line
      return line + at - (from + (to - from) * f)
    }
  }
  return null
}

function daysBetween(from: string, to: string): number {
  const ms = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))
  return Math.round((ms(to) - ms(from)) / 86_400_000)
}

/** The IMS value and the share it gets at an instant: the nearest usable point of each source, their mean if both. */
function imsAt(points: readonly ImsPoint[], variable: Variable, t: number, elevation: number | null,
  own?: OwnAt): { value: number; share: number } | null {
  let sum = 0, weight = 0, share = 0
  for (const source of ['inca', 'city'] as const) {
    const base = IMS_SHARE[variable][source]
    if (base === 0) continue
    for (const p of points) {  // nearest first
      if (p.source !== source) continue
      const f = placeFactor(variable, p, elevation)
      if (f === 0) continue
      const v = valueAt(p.steps, COLUMN[variable], t, own)
      if (v === null) continue
      sum += v * f; weight += f; share = Math.max(share, base * f)
      break
    }
  }
  return weight === 0 ? null : { value: sum / weight, share }
}

const round1 = (v: number) => Math.round(v * 10) / 10

export interface ImsBlended {
  hours: HourPoint[]
  days: DayPoint[]
  /** Whether any hour took an IMS share (the footer then credits the IMS forecasts). */
  used: boolean
}

/**
 * Hours (and the days' highs and lows) with the IMS share mixed in; the inputs are not changed. `now` is the local
 * "YYYY-MM-DDTHH:MM" the forecast was read at, which sets "today". `utcOffsetSeconds` is one offset for every hour or
 * each stamp's own (a function: right across a daylight-saving change).
 */
export function applyImsBlend(
  hours: HourPoint[], days: DayPoint[], points: readonly ImsPoint[] | null, opts: { now: LocalTime; utcOffsetSeconds: number | OffsetOf; elevation: number | null },
): ImsBlended {
  if (!points || points.length === 0) return { hours, days, used: false }
  const today = opts.now.slice(0, 10)
  let used = false
  const instants = hours.map((h) => epochOfLocal(h.time, opts.utcOffsetSeconds))
  const ownTemperature = new Map(hours.map((h, i) => [instants[i], h.temperature]))
  const curve: OwnAt = (t) => ownTemperature.get(t)
  const out = hours.map((h, i) => {
    const day = daysBetween(today, h.time.slice(0, 10))
    if (day < 0 || day > LAST_DAY) return h
    const t = instants[i]
    const clock = hourOf(h.time)
    const temp = imsAt(points, 'temperature', t, opts.elevation, clock >= CURVE_FROM && clock <= CURVE_TO ? curve : undefined)
    const rh = h.humidity === null ? null : imsAt(points, 'humidity', t, opts.elevation)
    const wind = imsAt(points, 'wind', t, opts.elevation)
    if (!temp && !rh && !wind) return h
    used = true
    const next: HourPoint = { ...h, imsShare: { temperature: temp?.share ?? 0, humidity: rh?.share ?? 0, wind: wind?.share ?? 0 } }
    if (temp) next.temperature = round1((1 - temp.share) * h.temperature + temp.share * temp.value)
    if (rh && h.humidity !== null) {
      next.humidity = Math.min(100, Math.max(0, Math.round((1 - rh.share) * h.humidity + rh.share * rh.value)))
    }
    if (wind) {
      next.windSpeed = round1(Math.max(0, (1 - wind.share) * h.windSpeed + wind.share * wind.value))
      next.windGusts = round1(Math.max(h.windGusts + GUST_FOLLOW * (next.windSpeed - h.windSpeed), next.windSpeed))
    }
    return next
  })
  if (!used) return { hours, days, used: false }
  // The day's high and low follow the hours: moved by as much as the blend moved the hourly high and low.
  const outDays = followDays(days, hours, out)
  return { hours: out, days: outDays, used }
}
