/**
 * Region corrections, for errors that change sign with the kind of place (research/verification/
 * build_correction_region.py, results/region_correction.md; held-out year, leave-one-station-out):
 *  - The daily low outside towns, in the regions where it helped: the blend's low is 1–2 °C warm in open country
 *    (most on calm clear nights), while in towns it is right. Where applied: 1.92 → 1.41 °C a day ahead.
 *    Towns keep the low as it was (it would have made them worse), and so does a place whose kind is not known.
 *    On a calm clear night in four of those regions it also follows the air's humidity, today to two days ahead: dry air
 *    lets the ground's heat out. Calm nights under 50 %: 1.50 → 1.27 °C a day ahead.
 *  - Towns in the mountains (above 450 m: Jerusalem, Zefat, Ariel): the blend is ~1 °C cold there at night and ~0.4 °C
 *    warm in the afternoon. Hours 1.12 → 0.96 °C a day ahead, the low 1.19 → 0.90. The high is left alone: a table for
 *    it gained 0.06 on the archive and lost 0.1 on December 2026's log, under the IMS blend.
 *  - The Dead Sea shore's mean wind: the models give it ~5.5 km/h too little; 6.5 → 4.9 km/h a day ahead.
 * Elsewhere the mean wind is left alone: a region table helped exposed masts and hurt the towns.
 */
import type { Place } from '../../config/place'
import type { OffsetOf } from '../time'
import type { DayPoint, HourPoint, LocalDate, LocalTime } from '../types'
import { atLead, daysAhead, seasonWeightsAt } from './table'
import { CALM_CLOUD, CALM_LAST_HOUR, CALM_RH_CENTRE, CALM_RH_SLOPE, CALM_WIND_KMH, DAILY_MIN_ADD, DAILY_MIN_LEAD_DAYS, DEAD_SEA_MAX_ELEVATION,
  DEAD_SEA_WIND, MOUNTAIN_TOWN_HOURLY_ADD, MOUNTAIN_TOWN_MIN_ADD, REGIONS } from './regionTables'

export type ForecastRegion = typeof REGIONS[number]

/** Where the place's own ground is, as the study grouped its stations. */
export interface RegionContext {
  region: ForecastRegion
  /** Ground height, m (Open-Meteo's answer for the place). */
  elevation: number
  /** true: a village or open country; false: a town; null: not known (no temperature correction then). */
  rural: boolean | null
}

/** The coast's longitude at a latitude (research/verification/scorecard.py `coast_lon`). */
function coastLon(lat: number): number {
  const lats = [31.2, 31.6, 32.0, 32.5, 32.8, 33.1]
  const lons = [34.25, 34.5, 34.75, 34.88, 34.98, 35.1]
  if (lat <= lats[0]) return lons[0]
  for (let i = 1; i < lats.length; i++) {
    if (lat <= lats[i]) return lons[i - 1] + (lons[i] - lons[i - 1]) * (lat - lats[i - 1]) / (lats[i] - lats[i - 1])
  }
  return lons[lons.length - 1]
}

/** The study's region for a position and ground height (research/verification/scorecard.py `region`). */
export function forecastRegion(lat: number, lon: number, elevation: number): ForecastRegion {
  if (lat > 31.0 && lat < 31.85 && lon > 35.3) return 'Dead Sea and Judean Desert'
  if (elevation < -100 && lon > 35.3) return 'Jordan Valley'
  if (lat < 31.0 && elevation < 350 && (lon > 35.0 || lat < 29.7)) return 'Arava and Eilat'
  if (lat < 31.35) return 'Negev'
  if (lon - coastLon(lat) < 0.12 && elevation < 120) return 'Coastal plain'
  if (lat > 32.7 && lon > 35.65 && elevation > 200) return 'Golan and Hermon'
  if (elevation >= 450) return 'Mountains (Jerusalem, Samaria, Galilee)'
  return 'Lowlands, valleys and inland'
}

const round1 = (v: number) => Math.round(v * 10) / 10

const TOWN_TYPES = new Set(['city', 'town', 'suburb', 'neighbourhood', 'quarter', 'borough'])
const RURAL_TYPES = new Set(['village', 'hamlet', 'isolated_dwelling', 'farm'])
/** A place this populous counts as a town when nothing else says what it is. */
const TOWN_POPULATION = 5000

/** Whether a place is a village or open country (true), a town (false), or not known (null). */
export function isRural(place: Pick<Place, 'settlementType' | 'population' | 'featureCode'>): boolean | null {
  const type = place.settlementType
  if (type && TOWN_TYPES.has(type)) return false
  if (type && RURAL_TYPES.has(type)) return true
  if (place.featureCode && /^PPL(A\d?|C)$/.test(place.featureCode)) return false
  // GeoNames gives 0 where it does not know the population.
  if (place.population != null && place.population > 0) return place.population < TOWN_POPULATION
  return null
}

export function regionContext(place: Pick<Place, 'lat' | 'lon' | 'settlementType' | 'population' | 'featureCode'>,
  elevation: number): RegionContext | null {
  if (!Number.isFinite(elevation)) return null
  return { region: forecastRegion(place.lat, place.lon, elevation), elevation, rural: isRural(place) }
}

/** Hour of Israel standard time (UTC+2) of a local stamp whose offset is `offsetSeconds`. */
function standardHour(stamp: LocalTime, offsetSeconds: number): number {
  return (((Number(stamp.slice(11, 13)) - (offsetSeconds / 3600 - 2)) % 24) + 24) % 24
}

const isMountainTown = (ctx: RegionContext | null): boolean =>
  ctx !== null && ctx.rural === false && ctx.region === 'Mountains (Jerusalem, Samaria, Galilee)'

/** Degrees to add to a corrected hourly temperature valid at `stamp`, on top of the national table; 0 outside mountain towns. */
export function regionTemperatureAdd(stamp: LocalTime, offsetSeconds: number, ctx: RegionContext | null): number {
  if (!isMountainTown(ctx)) return 0
  const hour = standardHour(stamp, offsetSeconds)
  return seasonWeightsAt(stamp).reduce((sum, w, s) => sum + w * MOUNTAIN_TOWN_HOURLY_ADD[s][hour], 0)
}

/** The blended hourly mean wind (km/h), corrected on the Dead Sea shore; unchanged anywhere else. */
export function regionWind(speed: number, stamp: LocalTime, now: LocalTime, offsetSeconds: number,
  ctx: RegionContext | null): number {
  if (!ctx || ctx.region !== 'Dead Sea and Judean Desert' || ctx.elevation >= DEAD_SEA_MAX_ELEVATION) return speed
  const hour = standardHour(stamp, offsetSeconds)
  const perLead = DEAD_SEA_WIND.map((lead) => lead[hour][0] + lead[hour][1] * speed)
  const shown = atLead(perLead, daysAhead(stamp, now), [0, 1, 2])
  return Math.round(Math.max(0, shown) * 10) / 10
}

/** The night before a date's dawn (00–06 standard time): whether it is forecast calm and clear, and its mean humidity (%). */
export function nightBefore(hours: readonly HourPoint[], date: LocalDate, offsetOf: OffsetOf): { calm: boolean; humidity: number | null } | null {
  let wind = 0, cloud = 0, n = 0, humidity = 0, humid = 0
  for (const h of hours) {
    if (h.time.slice(0, 10) !== date || standardHour(h.time, offsetOf(h.time)) > CALM_LAST_HOUR) continue
    wind += h.windSpeed
    cloud += h.cloudCover
    n++
    if (h.humidity != null) { humidity += h.humidity; humid++ }
  }
  if (n === 0) return null
  return { calm: wind / n < CALM_WIND_KMH && cloud / n < CALM_CLOUD, humidity: humid === n ? humidity / n : null }
}

/**
 * Degrees to add to the blended daily low `dayOffset` days ahead; 0 where the correction does not apply. `humidity` is
 * the night's mean (%); without it a calm night gets its usual correction.
 */
export function dailyMinAdd(date: LocalDate, dayOffset: number, calm: boolean, ctx: RegionContext | null,
  humidity: number | null = null): number {
  if (isMountainTown(ctx)) {
    return atLead(MOUNTAIN_TOWN_MIN_ADD.map((lead) => lead[calm ? 1 : 0]), Math.max(0, dayOffset), DAILY_MIN_LEAD_DAYS)
  }
  if (!ctx || ctx.rural !== true) return 0
  const r = REGIONS.indexOf(ctx.region)
  const sw = seasonWeightsAt(`${date}T12:00`)
  const perLead = DAILY_MIN_ADD.map((lead) => sw.reduce((sum, w, s) => sum + w * lead[r][s][calm ? 1 : 0], 0))
  const usual = atLead(perLead, Math.max(0, dayOffset), DAILY_MIN_LEAD_DAYS)
  const slope = calm && humidity !== null ? CALM_RH_SLOPE[Math.max(0, dayOffset)]?.[r] ?? 0 : 0
  if (slope === 0) return usual
  const centre = sw.reduce((sum, w, s) => sum + w * CALM_RH_CENTRE[r][s], 0)
  return usual + slope * (humidity! - centre) / 10
}

/** Days with the daily low corrected (the input is not changed); `today` is the forecast's local date. */
export function applyRegionDailyMin(days: DayPoint[], hours: readonly HourPoint[], today: LocalDate, offsetOf: OffsetOf,
  ctx: RegionContext | null): DayPoint[] {
  if (!ctx || (ctx.rural !== true && !isMountainTown(ctx))) return days
  return days.map((d) => {
    const ahead = daysAhead(`${d.date}T00:00`, `${today}T00:00`)
    const night = nightBefore(hours, d.date, offsetOf)
    const add = night === null ? 0 : dailyMinAdd(d.date, ahead, night.calm, ctx, night.humidity)
    return add === 0 ? d : { ...d, tempMin: round1(d.tempMin + add) }
  })
}
