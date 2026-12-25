import { blendDirection, blendNumber, blendWeatherCode, CLOUD_ICON_WEIGHT, iconWeight, roundTemperature, supportedCode,
  type ModelPair } from '../../domain/blend'
import { bracketAt } from '../../domain/bracket'
import { skyCodeForCover } from '../../domain/conditions'
import { applyCloudAdjustment, cloudAdjustment, cloudCalibrationWeight } from '../../domain/correction/cloud'
import { hourlyRainChance } from '../../domain/correction/rain'
import { regionTemperatureAdd, regionWind, type RegionContext } from '../../domain/correction/region'
import { hourlyTemperatureAdd, temperatureIconWeight } from '../../domain/correction/temperature'
import { correctGust, correctHumidity, humidityIconWeight } from '../../domain/correction/windHumidity'
import { minutesBetweenLocal } from '../../domain/minutes'
import type { NowField } from '../../domain/correction/follow'
import { offsetFn, type OffsetOf } from '../../domain/time'
import type { HourPoint, LocalTime, WindVector } from '../../domain/types'
import { DataError, obj, str, type Json } from './guards'
import { pairs, thickCloud, type Pair } from './mapHelpers'

/** Fill from original samples up to three wall-clock hours away, earlier first on ties. */
function fillNeighbours(stamps: readonly LocalTime[], values: readonly (number | null)[]) {
  let before = -1, after = 0
  return values.map((value, i) => {
    if (value !== null) {
      before = i
      return value
    }
    if (after <= i) {
      after = i + 1
      while (after < values.length && values[after] === null) after++
    }
    const back = before < 0 ? Infinity : minutesBetweenLocal(stamps[before], stamps[i])
    const ahead = after === values.length ? Infinity : minutesBetweenLocal(stamps[i], stamps[after])
    return Math.min(back, ahead) > 180 ? null : values[back <= ahead ? before : after]
  })
}

/**
 * `now` (the response's current time) and `utcOffset` place each hour's lead and standard-time hour for the
 * national temperature correction (domain/correction/temperature). `utcOffset` is each stamp's own offset (a
 * function), so the hours after a daylight-saving change read the tables at the right hour; a number is one offset
 * for every hour. `region` (domain/correction/region) corrects the Dead Sea shore's mean wind and the
 * temperature of mountain towns.
 */
export function mapHours(raw: Json, today: string, now: string, utcOffset: number | OffsetOf, calibrateClouds: boolean,
  calibrateRain = true, region: RegionContext | null = null) {
  const offsetOf = offsetFn(utcOffset)
  const hourly = obj(raw.hourly, 'hourly')
  const time = hourly.time
  if (!Array.isArray(time)) throw new DataError('hourly.time: missing')

  const length = time.length
  const temp = pairs(hourly, 'temperature_2m', length, 'hourly')
  const precipProb = pairs(hourly, 'precipitation_probability', length, 'hourly')
  const precipitation = pairs(hourly, 'precipitation', length, 'hourly')
  const weatherCode = pairs(hourly, 'weather_code', length, 'hourly')
  const cloudCover = pairs(hourly, 'cloud_cover', length, 'hourly')
  const cloudLow = pairs(hourly, 'cloud_cover_low', length, 'hourly')
  const cloudMid = pairs(hourly, 'cloud_cover_mid', length, 'hourly')
  const cloudHigh = pairs(hourly, 'cloud_cover_high', length, 'hourly')
  // Asked only once the Worker serves them (`request.ts`, ASK_SCENE_HOURLY); absent columns read as null.
  const windDirection = pairs(hourly, 'wind_direction_10m', length, 'hourly')
  const visibility = pairs(hourly, 'visibility', length, 'hourly')
  const aloft = (['850hPa', '700hPa', '300hPa'] as const).map((level) => ({
    speed: pairs(hourly, `wind_speed_${level}`, length, 'hourly'),
    from: pairs(hourly, `wind_direction_${level}`, length, 'hourly'),
  }))
  const cruiseT = pairs(hourly, 'temperature_250hPa', length, 'hourly')
  const cruiseRh = pairs(hourly, 'relative_humidity_250hPa', length, 'hourly')
  const cape = pairs(hourly, 'cape', length, 'hourly')
  const freezingLevel = pairs(hourly, 'freezing_level_height', length, 'hourly')
  const windSpeed10 = pairs(hourly, 'wind_speed_10m', length, 'hourly')
  const windGusts = pairs(hourly, 'wind_gusts_10m', length, 'hourly')
  const humidity = pairs(hourly, 'relative_humidity_2m', length, 'hourly')
  const snowDepth = pairs(hourly, 'snow_depth', length, 'hourly')
  const stamps = time.map((value, index) => str(value, `hourly.time[${index}]`))
  const dates = [...new Set(stamps.map(stamp => stamp.slice(0, 10)))]
  const todayIndex = dates.indexOf(today)
  const offsets = stamps.map(stamp => dates.indexOf(stamp.slice(0, 10)) - todayIndex)
  const weights = offsets.map(iconWeight)
  const fill = (read: (i: number) => number | null) => fillNeighbours(stamps, stamps.map((_, i) => read(i)))
  const numeric = (column: Pair[], weight: number | number[] = weights) =>
    fill(i => blendNumber(column[i], typeof weight === 'number' ? weight : weight[i]))
  const temperatures = numeric(temp, offsets.map(temperatureIconWeight)), modelTemperatures = numeric(temp)
  const probabilities = numeric(precipProb), rain = numeric(precipitation)
  // Each model's wet code is checked against its own cover and rate (blend.ts `supportedCode`).
  const codes = fill(i => blendWeatherCode(weatherCode[i], precipProb[i], weights[i],
    { cover: cloudCover[i], rate: precipitation[i] }))
  const dayCeilings = codeCeilings(stamps, weatherCode, cloudCover, precipitation)
  const cloudWeight = calibrateClouds ? CLOUD_ICON_WEIGHT : weights
  const cover = numeric(cloudCover, cloudWeight)
  const low = numeric(cloudLow, cloudWeight), mid = numeric(cloudMid, cloudWeight), high = numeric(cloudHigh, cloudWeight)
  const adjustments = stamps.map((stamp, i) => {
    if (!calibrateClouds || offsets[i] !== 0) return null
    const weight = cloudCalibrationWeight(minutesBetweenLocal(now, stamp))
    return weight === 0 ? null : cloudAdjustment({ cover: cloudCover[i], low: cloudLow[i], mid: cloudMid[i],
      high: cloudHigh[i], rain: precipitation[i] }, Number(stamp.slice(11, 13)), offsetOf(stamp), weight)
  })
  const rawDirection = stamps.map((_, i) => blendDirection(windDirection[i], weights[i]))
  const directions = fillNeighbours(stamps, rawDirection)
  const observedDirections = stamps.map((time, i) => ({ time, windDirection: rawDirection[i] }))
  const visible = numeric(visibility)
  const winds = aloft.map(({ speed, from }) => ({ speed: numeric(speed), from: fill(i => blendDirection(from[i], weights[i])) }))
  const cruiseTemp = numeric(cruiseT), cruiseHumidity = numeric(cruiseRh)
  const fuel = numeric(cape), freezing = numeric(freezingLevel)
  const speeds = numeric(windSpeed10), gusts = numeric(windGusts), depth = numeric(snowDepth)
  const humidities = numeric(humidity, offsets.map(humidityIconWeight)), modelHumidities = numeric(humidity)

  const hours: HourPoint[] = stamps.flatMap((stamp, index) => {
    const blendedTemp = temperatures[index]
    if (blendedTemp === null) return []
    const windSpeed = regionWind(speeds[index] ?? 0, stamp, now, offsetOf(stamp), region)
    const gust = gusts[index]
    const rh = humidities[index]
    const modelRh = modelHumidities[index]
    const code = codes[index] ?? 0
    const clouds = applyCloudAdjustment(cover[index], low[index], adjustments[index])
    // Preserve the reported dry-sky category when neither model supplies a numeric cover.
    const cloud = clouds.cover ?? (code === 3 ? 100 : code === 2 ? 65 : code === 1 ? 25 : 0)

    return [{
      time: stamp,
      temperature: roundTemperature(blendedTemp + hourlyTemperatureAdd(stamp, now, offsetOf(stamp))
        + regionTemperatureAdd(stamp, offsetOf(stamp), region)),
      modelTemperature: roundTemperature(modelTemperatures[index] ?? blendedTemp),
      precipProb: probabilities[index],
      // Calibrated against IMS gauges, so only inside Israel (the same region as the cloud calibration).
      ...(calibrateClouds ? { rainChance: probabilities[index] === null ? null
        : calibrateRain ? hourlyRainChance(probabilities[index], stamp) : Math.round(probabilities[index]) } : {}),
      precipitation: rain[index] ?? 0,
      weatherCode: skyCodeForCover(code, cloud),
      cloudCover: cloud,
      thickCloud: thickCloud(clouds.low, mid[index]),
      windSpeed,
      windGusts: gust === null ? 0 : correctGust(gust, windSpeed, stamp, now, offsetOf(stamp)),
      humidity: rh === null ? null : correctHumidity(rh, stamp, now, offsetOf(stamp)),
      ...(modelRh === null ? {} : { modelHumidity: modelRh }),
      snowDepth: depth[index] ?? 0,
      cloudLow: clouds.low,
      cloudMid: mid[index],
      cloudHigh: high[index],
      windDirection: directions[index],
      visibility: visible[index],
      windAloft: windAloft(winds.map(({ speed, from }) => vector(speed[index], from[index]))),
      cruise: cruiseOf(cruiseTemp[index], cruiseHumidity[index]),
      cape: fuel[index],
      freezingLevel: freezing[index],
    }]
  })
  const { before, after, fraction } = bracketAt(stamps.map((time, index) => ({ time, index })), now)
  // The current reading's own model (ICON; the backup's one model) hourly at its minute: "now" adds the current
  // reading's distance from it to the corrected hours (domain/correction/follow `nowFromHours`).
  const ownAtCurrent = (column: Pair[]) => {
    const own = (p: Pair | undefined) => p ? p.icon ?? p.ecmwf : null
    const a = before ? own(column[before.index]) : null
    const b = after && fraction > 0 ? own(column[after.index]) : null
    return a === null ? null : b === null ? a : a + (b - a) * fraction
  }
  const modelAtCurrent: Record<NowField, number | null> = {
    temperature: ownAtCurrent(temp), humidity: ownAtCurrent(humidity),
    windSpeed: ownAtCurrent(windSpeed10), windGusts: ownAtCurrent(windGusts),
  }
  if (!calibrateClouds) {
    return { hours, observedDirections, ecmwfCloud: undefined, adjustmentAtCurrent: undefined, dayCeilings, modelAtCurrent }
  }
  // The multi-model response gives one current reading (ICON). Sample the IFS cloud values around that time.
  const ecmwfAtCurrent = (column: Pair[]) => {
    const a = before ? column[before.index].ecmwf : null
    const b = after && fraction > 0 ? column[after.index].ecmwf : null
    return a === null || b === null ? a ?? b : a + (b - a) * fraction
  }
  const ecmwfCloud = {
    cloudCover: ecmwfAtCurrent(cloudCover),
    cloudLow: ecmwfAtCurrent(cloudLow),
    cloudMid: ecmwfAtCurrent(cloudMid),
    cloudHigh: ecmwfAtCurrent(cloudHigh),
  }
  // Interpolate the hourly adjustment separately so the provider's native current ICON reading is preserved.
  const a = before ? adjustments[before.index] : null
  const b = after && fraction > 0 ? adjustments[after.index] : null
  const adjustmentAtCurrent = a || b ? {
    cover: (a?.cover ?? 0) * (1 - fraction) + (b?.cover ?? 0) * fraction,
    low: (a?.low ?? 0) * (1 - fraction) + (b?.low ?? 0) * fraction,
  } : undefined
  return { hours, observedDirections, ecmwfCloud, adjustmentAtCurrent, dayCeilings, modelAtCurrent }
}

/** Per date, each model's most severe hourly code once checked by `supportedCode`; null where it has no code that day. */
function codeCeilings(stamps: readonly LocalTime[], code: Pair[], cover: Pair[], rate: Pair[]) {
  const ceilings = new Map<string, ModelPair<number>>()
  const higher = (a: number | null, b: number | null) => a === null ? b : b === null ? a : Math.max(a, b)
  stamps.forEach((stamp, i) => {
    const date = stamp.slice(0, 10)
    const day = ceilings.get(date) ?? { icon: null, ecmwf: null }
    ceilings.set(date, {
      icon: higher(day.icon, supportedCode(code[i].icon, cover[i].icon, rate[i].icon)),
      ecmwf: higher(day.ecmwf, supportedCode(code[i].ecmwf, cover[i].ecmwf, rate[i].ecmwf)),
    })
  })
  return ceilings
}

const vector = (speed: number | null, fromDeg: number | null): WindVector | null =>
  speed === null || fromDeg === null ? null : { speed, fromDeg }

/** The three levels, or null when none is known (the fields not asked yet). */
function windAloft([low, mid, high]: (WindVector | null)[]): HourPoint['windAloft'] {
  return low || mid || high ? { low, mid, high } : null
}

/** The air at cruise level (250 hPa), or null when either field is not known (not asked yet). */
const cruiseOf = (temperature: number | null, humidity: number | null): HourPoint['cruise'] =>
  temperature === null || humidity === null ? null : { temperature, humidity }
