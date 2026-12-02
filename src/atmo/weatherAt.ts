import { utcOf } from '../astro/utc'
import { LIGHT_DRIZZLE_MM_H } from '../domain/blend'
import { forecastObservation, readingWeight } from '../domain/forecastRefresh'
import { observedCode, radarRainWeight } from '../domain/observedRain'
import type { AirPoint, Forecast, LocalTime } from '../domain/types'
import { visibilityFromHumidity } from '../world/air'
import { isRainCode } from '../world/airParts'
import { layerCovers } from '../world/clouds'
import { isFogCode, nightMinimum } from '../world/mist'
import { isSnowHour } from '../world/snowLine'
import type { AirInput } from './airTypes'
import { bracketAt } from '../domain/bracket'
import { mixFieldWeather } from './fieldWeather'
import { weatherEffects, type PhaseInput } from './weatherEffects'
import { cloudMist, mixPrecedingHour, mixWeather, type Weather } from './weatherMix'

function airAt(air: AirPoint[] | null, at: LocalTime) {
  if (!air?.length) return undefined
  if (at <= air[0].time) return air[0]
  if (at >= air[air.length - 1].time) return air[air.length - 1]
  return air.find(point => point.time === at)
}
const clippedThick = (thick: number | null | undefined, total: number) => thick == null ? null : Math.min(thick, total)

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * The radar's rain at a minute (`forecast.radarRain`, domain/observedRain.ts): the drawn rate, the snow and the rain's
 * kind move from the models' to the band's by its weight, so the scene rains at the observed rate now and eases into
 * the hours by an hour on. The code turns from half weight on, as the hours' codes do; before that a dry code stays dry.
 */
function withRadarRain(forecast: Forecast, at: LocalTime, w: Weather): Weather {
  const r = forecast.radarRain
  const k = radarRainWeight(r, at)
  if (!r || k === 0 || (k < 0.5 && w.weatherCode < 51)) return w
  const weatherCode = k >= 0.5 ? observedCode(r, w.weatherCode) : w.weatherCode
  const snowfall = r.snow ? 0.7 * r.mmH : 0
  // Observed rain falls from the deck the forecast was given (observedRain.ts `rainReading`): its drizzle shows.
  const seen = weatherEffects({ weatherCode: observedCode(r, w.weatherCode), precipitation: r.mmH, snowfall,
    temperature: w.temperature, humidity: w.humidity, thickCloud: null }, null, r.snow)
  return {
    ...w,
    weatherCode,
    precipitation: lerp(w.precipitation, r.mmH, k),
    snowfall: lerp(w.snowfall, snowfall, k),
    rainMmH: lerp(w.rainMmH, seen.rainMmH, k),
    fallingSnow: lerp(w.fallingSnow, seen.fallingSnow, k),
    snowCloudRate: lerp(w.snowCloudRate, seen.snowCloudRate, k),
    showerWeight: lerp(w.showerWeight, seen.showerWeight, k),
    fieldWeather: mixFieldWeather(w.fieldWeather, seen.fieldWeather, k),
  }
}

/** What one forecast says of a minute. How it took over from an earlier one is `blendForecast`'s alone to weigh. */
export function weatherAt(forecast: Forecast, at: LocalTime, atMs: number, timezone: string,
  forced?: Partial<AirInput> | null): Weather {
  const weather = modelWeatherAt(forecast, at, atMs, timezone, forced)
  // A chosen sky (`?wx=`) is not overruled by the radar.
  return forced && Object.keys(forced).length ? weather : withRadarRain(forecast, at, weather)
}

function modelWeatherAt(forecast: Forecast, at: LocalTime, atMs: number, timezone: string,
  forced?: Partial<AirInput> | null): Weather {
  const forcedCloud = forced && ('cloudCover' in forced || 'thickCloud' in forced) ? forced : undefined
  // A forced rate (`?wx=rain:`) is chosen rain: drawn whatever the forecast's code, which alone would not draw it
  // (world/airParts.ts `rainRate` draws rain codes only), so it falls under a drizzle or rain code of its own.
  const forcedRain = forced?.weatherCode === undefined ? Math.max(0, forced?.precipitation ?? 0) : 0
  const phase = (source: PhaseInput) => ({
    weatherCode: forced?.weatherCode
      ?? (forcedRain > 0 && !isRainCode(source.weatherCode) ? (forcedRain < LIGHT_DRIZZLE_MM_H ? 51 : 61) : source.weatherCode),
    precipitation: forced?.precipitation ?? source.precipitation,
    snowfall: forced?.snowfall ?? source.snowfall,
    temperature: forced?.temperature ?? source.temperature,
    humidity: forced && 'humidity' in forced ? forced.humidity ?? null : source.humidity,
    // The deck the rain falls from (world/airParts.ts `rainRate`). A forced code or rate is a chosen sky: its drizzle shows.
    thickCloud: forced && 'thickCloud' in forced ? forced.thickCloud
      : forced?.weatherCode !== undefined || forcedRain > 0 ? null : source.thickCloud,
  })
  // A forced weather code is a chosen sky: the forecast's CAPE does not weigh it.
  const capeOf = (row?: { cape?: number | null }) => forced?.weatherCode === undefined ? row?.cape ?? null : null
  // A chosen temperature is a chosen air: the forecast's freezing level does not stand over it.
  const freezingOf = (row?: { freezingLevel?: number | null }) => forced?.temperature === undefined ? row?.freezingLevel ?? null : null
  const c = forecastObservation(forecast)
  const { before: hour, after: next, fraction } = bracketAt(forecast.hours, at)
  const backgroundTemp = hour && next ? hour.temperature + (next.temperature - hour.temperature) * fraction : hour?.temperature
  const nightMinTemp = nightMinimum(forecast.hours, at, backgroundTemp) ?? c.temperature

  // Precipitation codes describe the same period as the hourly rain. Fog and cloud cover use the instant timeline.
  const hourlyPhase = (row: NonNullable<typeof hour>) => {
    const sourcePhase = phase({ ...row, snowfall: 0 })
    const snow = isSnowHour(sourcePhase)
    // Open-Meteo's conversion: 10 mm water equivalent gives 7 cm of fresh snow.
    const snowfall = forced?.snowfall ?? (snow ? 0.7 * sourcePhase.precipitation : 0)
    return { precipitation: row.precipitation, windGusts: row.windGusts, snowfall,
      ...weatherEffects({ ...sourcePhase, snowfall }, capeOf(row), snow) }
  }

  const preceding = mixPrecedingHour(forecast.hours, at, hourlyPhase)
  const hourly = (row: NonNullable<typeof hour>): Weather => {
    const air = airAt(forecast.air, row.time)
    const period = preceding ?? hourlyPhase(row)
    const reportedVisibilityKm = row.visibility == null ? null : row.visibility / 1000
    const { covers, source } = layerCovers({ cloudCover: forcedCloud?.cloudCover ?? row.cloudCover,
      thickCloud: forcedCloud && 'thickCloud' in forcedCloud ? forcedCloud.thickCloud : row.thickCloud, hour: row })
    return {
      ...row,
      feelsLike: row.temperature,
      ...period,
      freezingLevel: freezingOf(row),
      thickCloud: clippedThick(row.thickCloud, row.cloudCover),
      snowDepth: row.snowDepth,
      windDirection: row.windDirection ?? c.windDirection,
      windAloft: row.windAloft ?? { low: null, mid: null, high: null },
      visibilityKm: reportedVisibilityKm ?? visibilityFromHumidity(row.humidity ?? 0),
      pm10: air?.pm10 ?? null,
      opticalPm10: air?.pm10 ?? 0,
      dust: air?.dust ?? null,
      dustConcentration: air?.dust ?? air?.pm10 ?? 0,
      cruise: row.cruise ?? null,
      mist: {
        humidityWeight: Number(row.humidity != null),
        weightedHumidity: row.humidity ?? 0,
        visibilityWeight: Number(reportedVisibilityKm != null),
        weightedVisibilityKm: reportedVisibilityKm ?? 0,
        fogCodeWeight: Number(reportedVisibilityKm == null && isFogCode(row.weatherCode)),
        ...cloudMist(covers, source),
        nightMinTemp,
      },
      covers,
      cloudSource: source,
      directionSource: row.windDirection != null ? 'hour' : 'current',
      visibilitySource: row.visibility != null ? 'hour' : row.humidity != null ? 'humidity' : 'default',
    }
  }

  const first = hour && hourly(hour)
  const background = first && next ? mixWeather(first, hourly(next), fraction) : first
  const aerosol = background ? null : bracketAt(forecast.air ?? [], at)
  const aerosolValue = (read: (point: AirPoint | undefined) => number) => {
    const before = read(aerosol?.before)
    return aerosol?.after ? before + (read(aerosol.after) - before) * aerosol.fraction : before
  }
  const hourlyMist = background?.mist
  const reportedVisibilityKm = c.visibility == null ? null : c.visibility / 1000
  const visibilityWeight = reportedVisibilityKm != null ? 1 : hourlyMist?.visibilityWeight ?? 0
  const thickCloud = clippedThick(c.thickCloud, c.cloudCover)
  const { covers, source } = forcedCloud && background ? { covers: background.covers, source: background.cloudSource }
    : layerCovers({ cloudCover: forcedCloud?.cloudCover ?? c.cloudCover,
      thickCloud: forcedCloud && 'thickCloud' in forcedCloud ? forcedCloud.thickCloud : thickCloud, hour: c })
  // Open-Meteo's current precipitation and snowfall are 15-minute totals. The scene uses hourly rates.
  const shown = { ...c, precipitation: c.precipitation * 4, snowfall: c.snowfall * 4 }
  const observation: Weather = {
    ...shown, thickCloud, covers,
    cloudSource: source,
    ...weatherEffects(phase(shown), capeOf(hour)),
    freezingLevel: background?.freezingLevel ?? freezingOf(hour),
    directionSource: 'current',
    windAloft: background?.windAloft ?? { low: null, mid: null, high: null },
    visibilitySource: c.visibility != null ? 'current' : background?.visibilitySource ?? (c.humidity == null ? 'default' : 'humidity'),
    visibilityKm: reportedVisibilityKm ?? background?.visibilityKm ?? visibilityFromHumidity(c.humidity ?? 0),
    humidity: c.humidity,
    snowDepth: background?.snowDepth ?? 0,
    pm10: background?.pm10 ?? aerosol?.before?.pm10 ?? aerosol?.after?.pm10 ?? null,
    opticalPm10: background?.opticalPm10 ?? aerosolValue((point) => point?.pm10 ?? 0),
    dust: background?.dust ?? aerosol?.before?.dust ?? null,
    dustConcentration: background?.dustConcentration ?? aerosolValue((point) => point?.dust ?? point?.pm10 ?? 0),
    cruise: background?.cruise ?? null,
    mist: {
      humidityWeight: Number(c.humidity != null),
      weightedHumidity: c.humidity ?? 0,
      visibilityWeight,
      weightedVisibilityKm: reportedVisibilityKm ?? hourlyMist?.weightedVisibilityKm ?? 0,
      fogCodeWeight: isFogCode(c.weatherCode) ? 1 - visibilityWeight : 0,
      ...cloudMist(covers, source),
      nightMinTemp,
    },
  }
  if (!background) return observation

  const minutesOff = (atMs - utcOf(c.time, timezone).getTime()) / 60_000
  const weight = readingWeight(minutesOff)
  return weight === 0 ? background : mixWeather(background, observation, weight)
}
