import { windSide } from '../domain/rainVerdict'
import { sameLocalHour } from '../domain/now'
import { clockOf } from '../domain/time'
import type { Forecast, LocalTime } from '../domain/types'
import { airLabel, dayPm10Mean, pm10Mean24 } from './airQuality'
import { uvWord } from './format'
import { ltr } from './isolate'

/** One figure of the air outside now: its name, the value, and what the value means. */
export interface OutsideFact {
  id: 'wind' | 'humidity' | 'uv' | 'sun' | 'air'
  label: string
  value: string
  note: string
  /** Degrees the wind blows toward, for its arrow. */
  toward?: number
}

/** Under this the vane says nothing. */
const CALM_KMH = 2
const DRY_RH = 30
const HUMID_RH = 70

/** Wind, humidity, sun and air at this hour; a figure the data does not hold is left out, never guessed. */
export function outsideNow(forecast: Forecast, now: LocalTime): OutsideFact[] {
  const { current, air } = forecast
  if (!sameLocalHour(current.time, now)) return []
  const facts: OutsideFact[] = []
  const wind = Math.round(current.windSpeed)
  facts.push(wind < CALM_KMH ? { id: 'wind', label: 'רוח', value: 'שקט', note: 'כמעט בלי רוח' }
    : { id: 'wind', label: 'רוח', value: `${wind} קמ״ש`, note: windSide(current.windDirection), toward: (current.windDirection + 180) % 360 })
  if (current.humidity !== null) {
    const rh = Math.round(current.humidity)
    facts.push({ id: 'humidity', label: 'לחות', value: ltr(`${rh}%`), note: rh < DRY_RH ? 'יבש' : rh > HUMID_RH ? 'לח' : 'בינונית' })
  }
  const uv = air?.find((a) => sameLocalHour(a.time, now))?.uv ?? null
  const day = forecast.days.find((d) => d.date === now.slice(0, 10))
  if (current.isDay && uv !== null) facts.push({ id: 'uv', label: 'קרינת UV', value: String(Math.round(uv)), note: uvWord(uv) })
  else {
    const next = day && now < day.sunrise ? day : forecast.days.find((d) => d.date > now.slice(0, 10))
    if (!current.isDay && next) facts.push({ id: 'sun', label: 'זריחה', value: ltr(clockOf(next.sunrise)), note: next === day ? 'היום' : 'מחר' })
  }
  const pm10 = air ? pm10Mean24(air, now) ?? dayPm10Mean(air, now.slice(0, 10)) : null
  if (pm10 !== null) facts.push({ id: 'air', label: 'אוויר', value: airLabel(pm10), note: 'לפי אבק' })
  return facts
}
