import { conditionOf } from './conditions'
import { clampTodayToNow, nowFromHours, todayRainFromNow } from './correction/follow'
import type { Forecast, LocalTime } from './types'

import { nowIn, sameLocalHour } from './clock'

export { nowIn, sameLocalHour }

/**
 * When the displayed hour changes, derive the current card from the hours (the corrected blend at the minute, as
 * mapping makes "now"; feels-like from it). Keep the complete reading at its original time for the world timeline.
 * Today's rain chance and high and low follow the new "now" too.
 */
export function rollForward(forecast: Forecast, now: LocalTime): Forecast {
  const hourKey = `${now.slice(0, 13)}:00`
  if (sameLocalHour(forecast.current.time, now)) return forecast
  const row = forecast.hours.find((h) => h.time === hourKey)
  if (!row) return forecast
  const today = forecast.days.find((d) => d.date === now.slice(0, 10))
  const isDay = today ? now >= today.sunrise && now < today.sunset : forecast.current.isDay
  // The row's precipitation is the hour's total (ending at its stamp); "current" holds a 15-minute total, which the
  // scene turns into a rate (atmo/weatherAt.ts multiplies by 4). Snow: Open-Meteo's ~0.7 cm per mm of water.
  const precipitation = row.precipitation / 4
  const current = nowFromHours({
    ...forecast.current,
    time: now,
    isDay,
    weatherCode: row.weatherCode,
    cloudCover: row.cloudCover,
    thickCloud: row.thickCloud ?? null,
    cloudLow: row.cloudLow ?? null,
    cloudMid: row.cloudMid ?? null,
    cloudHigh: row.cloudHigh ?? null,
    windSpeed: row.windSpeed,
    windGusts: row.windGusts,
    windDirection: row.windDirection ?? forecast.current.windDirection,
    precipitation,
    snowfall: conditionOf(row.weatherCode) === 'snow' ? 0.7 * precipitation : 0,
    visibility: row.visibility ?? null,
    temperature: row.temperature,
    humidity: row.humidity ?? null,
  }, forecast.hours)
  return {
    ...forecast,
    observation: forecast.observation ?? forecast.current,
    current,
    days: clampTodayToNow(todayRainFromNow(forecast.days, forecast.hours, now), current),
  }
}
