import { THRESHOLDS as T } from '../config/thresholds'
import { conditionOf } from '../domain/conditions'
import { addMinutes, clockOf, hourOf } from '../domain/time'
import { heatLoadCategory, peakHeatLoad } from '../domain/heatLoad'
import type { DayPoint, Forecast, HourPoint, LocalTime } from '../domain/types'
import { dustHazard, dustLevel } from './airQuality'
import { dominantSky, findDay, nextDate, windowFacts, type WindowFacts } from './facts'
import { limitSentences, rainContext } from './hazard'
import { contradictsNormal, normalClause } from './normal'
import { thresholdsFor } from './placeThresholds'
import {
  around, dayPartOf, dayTempWord, DURING, joinClauses, nightTempWord, skyWith, upTo,
} from './phrases'

type PlaceThresholds = ReturnType<typeof thresholdsFor>
type RainContext = ReturnType<typeof rainContext>

function extremeHeat(day: DayPoint, w: WindowFacts, thresholds: PlaceThresholds): string | null {
  if (day.tempMax < thresholds.veryHot) return null
  const span = w.heatSpan
  const shade = span ? ` בין\u00A0${clockOf(span[0])} ל־${clockOf(span[1])} עדיף להישאר בצל.` : ''
  return `שרב, ${upTo(day.tempMax)}.${shade}`
}

/**
 * Heat load (IMS עומס חום, `domain/heatLoad.ts`) where the hours know their humidity. "כבד" (28 and over) is said while
 * the day word is still under "חם מאוד" (36 °C), where humidity makes a warm day heavier than its number reads (a
 * coastal 32 °C at 70 % is 29.8); "קיצוני" (30 and over, the IMS top category) is always said.
 */
function heatLoadClause(w: WindowFacts, tempMax: number): string | null {
  const peak = peakHeatLoad(w.hours)
  if (!peak) return null
  const category = heatLoadCategory(peak.value)
  const word = category === 'extreme' ? 'קיצוני' : category === 'heavy' && tempMax < T.dayTemp.hot ? 'כבד' : null
  return word ? `${DURING[dayPartOf(hourOf(peak.time))]} עומס חום ${word}` : null
}

/**
 * Dust the hazard line did not name: "אובך" when rain took the line from a 24-hour mean over the environmental value,
 * "אובך קל" for haze the eye sees (an hourly peak of 100) on a day whose mean stays under it.
 */
function hazeClause(w: WindowFacts, risk: string | null): string | null {
  if (risk?.startsWith('אובך')) return null
  const level = w.pm10Mean24 === null ? 'clean' : dustLevel(w.pm10Mean24)
  if (level === 'sensitive' || level === 'alarm') return 'אובך'
  return w.pm10Max !== null && w.pm10Max >= T.dust.light ? 'אובך קל' : null
}

/**
 * Frost on a night: a 2 m low at or under 0 °C is an air frost ("צפויה קרה"); at or under 2 °C on a clear, calm night,
 * the ground and the plants on it fall below zero while the air above stays over it (radiation frost: the Ministry of
 * Agriculture's meteorological unit, https://meteo.moag.gov.il/FrostProtection, "מתרחשת בלילות קרים, יבשים, שקטים
 * (כמעט ללא רוח) ובהירים"; the Met Office: ground frost is common with the air above 0 °C,
 * https://weather.metoffice.gov.uk/learn-about/weather/types-of-weather/frost-and-ice/forecasting-frost). The IMS issues
 * frost warnings for farmers on such nights. The sky and wind are read at the night's coldest hours.
 */
function frostClause(hours: HourPoint[], low: number): string | null {
  const t = T.frost
  if (low <= t.air) return 'וצפויה קרה'
  if (low > t.ground) return null
  const coldest = hours.filter((h) => h.temperature <= low + 1)
  const clearCalm = coldest.length > 0 && coldest.every((h) => h.cloudCover < t.clearCloud && h.windSpeed < t.calmWind)
  return clearCalm ? 'וייתכן קרה בשטחים פתוחים' : null
}

function windClause(w: WindowFacts, thresholds: PlaceThresholds): string | null {
  if (!w.peakWind) return null
  const part = DURING[dayPartOf(hourOf(w.peakWind.time))]
  if (w.peakWind.gusts >= thresholds.wind.gusts) return `${part} משבי רוח חזקים`
  if (w.peakWind.speed >= thresholds.wind.strong) return `${part} רוחות חזקות`
  if (w.peakWind.speed >= thresholds.wind.brisk) return `${part} רוח ערה`
  return null
}

function trendClause(f: Forecast, today: DayPoint, now: LocalTime): string | null {
  const morning = hourOf(now) < 11
  const ref = morning ? f.days[f.days.indexOf(today) - 1] : findDay(f, nextDate(f, today.date) ?? '')
  if (!ref) return null
  const delta = morning ? today.tempMax - ref.tempMax : ref.tempMax - today.tempMax
  if (Math.abs(delta) < T.trendDelta) return null
  if (morning) return delta > 0 ? 'חם יותר מאתמול' : 'קריר יותר מאתמול'
  return delta > 0 ? 'מחר התחממות' : 'מחר התקררות'
}

function composeDay(f: Forecast, today: DayPoint, now: LocalTime, rain: RainContext): string[] {
  const normal = f.normals?.[today.date]
  const thresholds = thresholdsFor(normal)
  const w = windowFacts(f, now, `${today.date}T23:59`, thresholds.heatHours)
  const heat = extremeHeat(today, w, thresholds)
  const risk = rain.hazard(w, 'היום')
  const sky = w.rainProb >= T.rain.possible ? 'rain' : dominantSky(w.hours, today.weatherCode)
  const tempWord = heat ? 'שרב' : dayTempWord(today.tempMax)
  const lead = risk ? '' : `${conditionOf(f.current.weatherCode, f.current.cloudCover) === sky ? 'היום' : 'בהמשך היום'} `
  const body = sky === 'rain' ? tempWord : skyWith(sky, tempWord)
  const anomaly = normalClause(today, normal)
  const contrast = contradictsNormal(tempWord, today.tempMax, normal)
  const temp = heat ?? `${lead}${body}, ${upTo(today.tempMax)}${anomaly && contrast ? `, אבל ${anomaly}` : ''}.`

  // Feels-like lives in the hero, so the sentence does not repeat it.
  // Heat load first: of the extras it is the one to act on.
  const extras: string[] = []
  const load = heat ? null : heatLoadClause(w, today.tempMax)
  if (load) extras.push(load)
  if (anomaly && !contrast) extras.push(anomaly)
  const wind = windClause(w, thresholds)
  if (wind) extras.push(wind)
  const haze = hazeClause(w, risk)
  if (haze) extras.push(haze)
  const trend = trendClause(f, today, now)
  if (trend) extras.push(trend)

  // Rain took the hazard line: dust over the environmental value still gets its own line for the sensitive.
  if (risk) {
    const dust = risk.startsWith('אובך') ? null : dustHazard(w.pm10Mean24, 'היום')
    return dust ? [risk, temp, dust] : [risk, temp]
  }
  const tail = extras.slice(0, 2)
  return tail.length ? [temp, `${joinClauses(tail)}.`] : [temp]
}

/**
 * The night's low, in step with the day row's. The row's low carries corrections the hours do not have (villages on calm
 * nights, a station's own measurement), so it speaks for the part of the night in its date when that date is coldest then.
 */
function nightLow(f: Forecast, w: WindowFacts, morning: DayPoint): number {
  const coldest = (hours: HourPoint[]) => Math.min(...hours.map((h) => h.temperature))
  const inDate = f.hours.filter((h) => h.time.slice(0, 10) === morning.date)
  const byDawn = inDate.filter((h) => h.time < addMinutes(morning.sunrise, 60))
  const atNight = byDawn.length > 0 && coldest(byDawn) <= coldest(inDate)
  if (!atNight) return Math.min(coldest(w.hours), f.current.temperature)
  const evening = coldest(w.hours.filter((h) => h.time.slice(0, 10) < morning.date))
  return Math.min(morning.tempMin, evening, f.current.temperature)
}

function composeNight(f: Forecast, now: LocalTime, context: RainContext): string[] {
  const nightDate = hourOf(now) < 5 ? now.slice(0, 10) : nextDate(f, now.slice(0, 10))
  const morning = nightDate ? findDay(f, nightDate) : undefined
  if (!morning) return []
  const w = windowFacts(f, now, morning.sunrise)
  const low = nightLow(f, w, morning)
  const t = context.afterStop(windowFacts(f, morning.sunrise, `${morning.date}T23:59`))
  const label = hourOf(now) < 5 ? 'היום' : 'מחר'
  const dayRisk = context.change?.kind === 'stop' ? context.hazard(t, label) : null
  const risk = context.hazard(w, 'הלילה') ?? dayRisk
  const frost = frostClause(w.hours, low)
  const first = risk ?? `הלילה ${nightTempWord(low)}, ${around(low)}${frost ? `, ${frost}` : ''}.`
  const word = dayTempWord(morning.tempMax)
  // "מחר צפוי גשם ונעים" joined a verb phrase to an adjective, and could follow "צפוי גשם בלילה" with a second "צפוי".
  const likely = !dayRisk && t.rainProb >= T.rain.likely
  const possible = !dayRisk && !likely && t.rainProb >= T.rain.possible
  // Snow is not "גשום": "מחר קר ומושלג". Rain mixed with snow stays "גשום", with the snow named after the high.
  const body = likely ? (t.precipKind === 'snow' ? `${word} ומושלג` : `גשום ו${word}`)
    : skyWith(dominantSky(t.hours, morning.weatherCode), word)
  const maybe = possible ? `, וייתכן ${t.precipKind === 'rain' ? 'גשם' : t.precipKind === 'snow' ? 'שלג' : 'גשם מעורב בשלג'}`
    : likely && t.precipKind === 'mixed' ? ', וייתכן גם שלג' : ''
  const normal = f.normals?.[morning.date]
  const anomaly = normalClause(morning, normal)
  const contrast = contradictsNormal(word, morning.tempMax, normal)
  const suffix = anomaly && !(word === 'שרב' && contrast) ? `, ${contrast ? 'אבל ' : ''}${anomaly}` : ''
  return [first, `${label} ${body}, ${upTo(morning.tempMax)}${suffix}${maybe}.`]
}

/** Up to three short Hebrew sentences, with any imminent rain change first. */
export function composeSummary(f: Forecast, now: LocalTime): string[] {
  const today = findDay(f, now.slice(0, 10))
  if (!today) return []
  const isDayMode = hourOf(now) >= 5 && now < today.sunset
  const rain = rainContext(f, now)
  const rest = isDayMode ? composeDay(f, today, now, rain) : composeNight(f, now, rain)
  return limitSentences(rain.lead ? [rain.lead, ...rest] : rest)
}
