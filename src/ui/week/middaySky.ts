import { THRESHOLDS as T } from '../../config/thresholds'
import { conditionOf, isWet, type ConditionKind } from '../../domain/conditions'
import type { DayPoint, Forecast } from '../../domain/types'
import { mix, ratio } from '../../theme/contrast'
import { skyPalette, type SkyPair } from './skyPalette'

/** Late morning to early afternoon: the sky a day is remembered by. */
const FROM_HOUR = 11
const TO_HOUR = 14
const WET_MM = 0.2
const WHITE = '#FFFFFF'
const DARK = '#1C1A17'

/** The day's highest midday PM10: what the window draws as haze, and the day's facts name. */
export function middayPm10(air: Forecast['air'], date: string): number {
  return Math.max(0, ...(air ?? []).filter((a) => isMidday(a.time, date)).map((a) => a.pm10 ?? 0))
}

function isMidday(time: string, date: string): boolean {
  const h = Number(time.slice(11, 13))
  return time.startsWith(date) && h >= FROM_HOUR && h <= TO_HOUR
}

export interface DaySky {
  top: string
  low: string
  /** Icon ink on this sky: white, or dark on a pale (fog/snow) sky. */
  ink: string
  /** What to draw in the window. Wet, fog, snow and thunder days keep the day's own kind (it matters whenever it
   *  comes); dry days take the midday cloud, so the icon never says "overcast" over a clear midday sky (see `namesTheDay`). */
  kind: ConditionKind
  /** Dust over the light threshold at midday: the window draws a hazy sun instead of the icon. */
  hazy: boolean
}

const CLOUD_BY_KIND: Partial<Record<ConditionKind, number>> = { clear: 5, partly: 45, cloudy: 100 }

const DRY_KINDS: ConditionKind[] = ['clear', 'partly', 'cloudy']
const RAIN_KINDS: ConditionKind[] = ['drizzle', 'rain', 'showers']
/** Daylight hours, and how many of them fog must hold for the day to be a foggy one. */
const DAY_FROM = 7
const DAY_TO = 18
const FOG_HOURS = 3

/**
 * The daily code is the most severe of its 24 hours, so fog at 3 AM, or a drizzle too unlikely for the row to give its
 * chance, would name the whole day. Such a day is dry: its midday cloud is drawn instead.
 */
function namesTheDay(kind: ConditionKind, day: DayPoint, hours: Forecast['hours']): boolean {
  if (kind === 'fog') {
    const light = hours.filter((h) => h.time.startsWith(day.date) && Number(h.time.slice(11, 13)) >= DAY_FROM
      && Number(h.time.slice(11, 13)) <= DAY_TO)
    return light.length === 0 || light.filter((h) => conditionOf(h.weatherCode) === 'fog').length >= FOG_HOURS
  }
  if (RAIN_KINDS.includes(kind)) {
    return day.precipProbMax == null || day.precipProbMax >= T.showRainProb
  }
  return true
}

function shownKind(dayKind: ConditionKind, names: boolean, cloud: number): ConditionKind {
  if (names && !DRY_KINDS.includes(dayKind)) return dayKind
  return cloud < 30 ? 'clear' : cloud < 70 ? 'partly' : 'cloudy'
}

const mixPair = (a: SkyPair, b: SkyPair, share: number): SkyPair => ({
  top: mix(a.top, b.top, share),
  low: mix(a.low, b.low, share),
})

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** The colour of a day's midday sky, from its hourly cloud cover, rain, dust and heat (daily code as a fallback). */
export function middaySky(day: DayPoint, f: Pick<Forecast, 'hours' | 'air'>): DaySky {
  const p = skyPalette()
  const hours = f.hours.filter((h) => isMidday(h.time, day.date))
  const kind = conditionOf(day.weatherCode)
  const kinds = hours.length ? hours.map((h) => conditionOf(h.weatherCode)) : [kind]
  const cloud = hours.length
    ? hours.reduce((s, h) => s + h.cloudCover, 0) / hours.length
    : (CLOUD_BY_KIND[kind] ?? 100)
  const names = namesTheDay(kind, day, f.hours)
  const unlikelyRain = RAIN_KINDS.includes(kind) && !names
  const wet = unlikelyRain ? false : hours.length
    ? hours.some((h) => h.precipitation >= WET_MM || isWet(conditionOf(h.weatherCode)))
    : isWet(kind)
  const pm10 = middayPm10(f.air, day.date)

  let sky: SkyPair
  if (kinds.some((k) => k === 'fog' || k === 'snow')) sky = p.pale
  else if (wet) sky = p.rain
  else {
    sky = mixPair(p.clear, p.overcast, clamp01(cloud / 100))
    if (day.tempMax >= T.dayTemp.hot && cloud < 50) sky = mixPair(sky, p.heat, 0.9)
  }
  if (pm10 >= T.dust.light) {
    sky = mixPair(sky, p.dust, clamp01(0.5 + (pm10 - T.dust.light) / (T.dust.heavy - T.dust.light) / 2))
  }
  const ink = Math.min(ratio(WHITE, sky.low), ratio(WHITE, sky.top)) >= 3 ? WHITE : DARK
  return { top: sky.top.toUpperCase(), low: sky.low.toUpperCase(), ink, kind: shownKind(kind, names, cloud), hazy: pm10 >= T.dust.light }
}
