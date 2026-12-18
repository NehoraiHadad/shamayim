import { THRESHOLDS as T } from '../config/thresholds'
import { addMinutes } from '../domain/minutes'
import type { AirPoint, LocalTime } from '../domain/types'

/**
 * Dust and air quality in the words of Israel's own rules.
 *
 * Values: Clean Air (Air Quality Values) (Temporary Provision) Regulations, 2011, PM10 24-hour means: target 45 µg/m³,
 * environmental value 130, alarm value 300 (https://he.wikisource.org/wiki/תקנות_אוויר_נקי_(ערכי_איכות_אוויר)_(הוראת_שעה)).
 * The Ministry of Environmental Protection's air-quality index also averages PM10 over 24 hours and leaves "moderate"
 * at 130 (index 0; breakpoints 65 / 129 / 215 / 300, per its "חישוב מדד איכות האוויר", air.sviva.gov.il).
 *
 * Advice: the Ministry, with the Ministry of Health, says on days of high pollution from dust: "ממליץ לאוכלוסיות רגישות -
 * בהם חולי לב, חולי ריאות, קשישים, ילדים ונשים בהיריון - להימנע מפעילות גופנית מאומצת בחוץ. לאוכלוסיה הרגילה מומלץ
 * לצמצם פעילות גופנית מאומצת בחוץ." (alerts on https://air.sviva.gov.il, 2025–26).
 * The app keeps the two steps apart: from the environmental value the sensitive are told to avoid exertion outside;
 * from the alarm value everyone is told to cut it down as well (the US EPA likewise starts "unhealthy for sensitive
 * groups" at 155 µg/m³ and "unhealthy" for all at 255).
 *
 * The model (CAMS, hourly) gives no 24-hour mean, so the words take the trailing 24-hour mean at each hour (the
 * running mean the regulations' value is) and the window's worst of them; a short plume front's hourly peak alone only
 * says "אובך קל". The air-quality series starts at the day's 00:00, so an hour needs half a day of data behind it.
 */

/** Hours of data a trailing mean needs to count. */
const MIN_HOURS = 12

export type DustLevel = 'clean' | 'moderate' | 'sensitive' | 'alarm'

/** The trailing 24-hour PM10 mean ending at `time` (the hour itself and the 23 before), or null with too few hours. */
export function pm10Mean24(air: readonly AirPoint[], time: LocalTime): number | null {
  const end = `${time.slice(0, 13)}:00`
  const start = addMinutes(end, -23 * 60)
  const values = air.filter((a) => a.time >= start && a.time <= end).map((a) => a.pm10).filter((v): v is number => v !== null)
  return values.length >= MIN_HOURS ? values.reduce((s, v) => s + v, 0) / values.length : null
}

/** The highest trailing 24-hour mean among the hours of [from, to); null when no hour has enough data behind it. */
export function worstPm10Mean24(air: readonly AirPoint[], from: LocalTime, to: LocalTime): number | null {
  const means = air.filter((a) => a.time >= from.slice(0, 13) && a.time < to)
    .map((a) => pm10Mean24(air, a.time)).filter((v): v is number => v !== null)
  return means.length ? Math.max(...means) : null
}

/** A calendar day's mean PM10, the regulations' 24-hour value; null with fewer than `MIN_HOURS` hours. */
export function dayPm10Mean(air: readonly AirPoint[], date: string): number | null {
  const values = air.filter((a) => a.time.startsWith(date)).map((a) => a.pm10).filter((v): v is number => v !== null)
  return values.length >= MIN_HOURS ? values.reduce((s, v) => s + v, 0) / values.length : null
}

export function dustLevel(mean24: number): DustLevel {
  const d = T.pm10Day
  if (mean24 >= d.alarm) return 'alarm'
  if (mean24 >= d.sensitive) return 'sensitive'
  if (mean24 >= d.clean) return 'moderate'
  return 'clean'
}

/** The hazard sentence for dust over a window ("היום", "הלילה"), or null when the 24-hour mean stays under 130. */
export function dustHazard(mean24: number | null, when: string): string | null {
  if (mean24 === null) return null
  const level = dustLevel(mean24)
  if (level === 'alarm') return `אובך כבד ${when}, עדיף לכולם לצמצם מאמץ בחוץ ולרגישים להימנע ממנו.`
  if (level === 'sensitive') return `אובך ${when}, לרגישים עדיף להימנע ממאמץ בחוץ.`
  return null
}

/** The air word for a day's facts: from its 24-hour mean, by the regulations' values. */
export function airLabel(mean24: number): string {
  return { clean: 'נקי', moderate: 'סביר', sensitive: 'אובך', alarm: 'אובך כבד' }[dustLevel(mean24)]
}
