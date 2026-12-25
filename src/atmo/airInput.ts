import { sunPosition } from '../astro/sun'
import { utcOf } from '../astro/utc'
import { blendForecast } from '../domain/forecastRefresh'
import { blendObservations, correctCloudCover, type CloudObservation } from '../domain/observedCloud'
import { modelsBaseAt, modelsSky, type ModelsBase } from '../domain/modelsMap'
import { radarDeck } from '../domain/observedRain'
import { SKY_GRID, skyAt, skyDomeAt, type SkyAt, type SkyCovers, type SkyCoversTotal } from '../domain/observedSky'
import { datePart } from '../domain/time'
import type { Forecast, LocalTime } from '../domain/types'
import { layerCovers, unionOf } from '../world/clouds'
import type { AirInput } from './airTypes'
import { weatherAt } from './weatherAt'
import { cloudMist, mixWeather, type Weather } from './weatherMix'

/** Where the sky is computed: the place's coordinates and its wall-clock zone. */
export interface SkySite {
  lat: number
  lon: number
  timezone: string
}

/** True sun altitude in degrees at a wall-clock minute (twilight depth included, floored at −18 = full night). */
export function sunElevation(at: LocalTime, site: SkySite): number {
  return Math.max(-18, sunPosition(utcOf(at, site.timezone), site.lat, site.lon).altitude)
}

export interface AirTimeline {
  /** Receipt clock for a pinned scene; ordinary live and scrub use the app's current minute. */
  arrivalMs?: number
  observedCloud?: CloudObservation | null
  /** The covers as seen from the place are all that is asked of the observed map: `observedSky` is left out. */
  coversOnly?: boolean
}

/** What the satellite says of the shown minute's covers: by place where it gave a map, else the one corrected number. */
interface ObservedCovers { covers: SkyCovers; total: number; sky: SkyAt | null }

/**
 * The covers at a minute from an observation: with a map (`/v1/sky-now`), the map at that minute weighted over the dome
 * (`domain/observedSky.ts`); without one, today's corrected cover (`correctCloudCover`). A newly arrived observation
 * eases in over the one before it, as the corrected cover does; the map's grids are the newest one's.
 */
function observedCovers(obs: CloudObservation, at: LocalTime, atMs: number, nowMs: number, weather: Weather,
  modelCoverAt: (minute: LocalTime) => number, base: ModelsBase | null, coversOnly: boolean): ObservedCovers | null {
  const model = modelCoversOf(weather)
  // Without an observation that speaks, the models' map (B2) where there is one, else the one model cover.
  const modelOnly: ObservedCovers = base ? aheadCovers(base) : { covers: weather.covers, total: model.total, sky: null }
  const result = blendObservations<ObservedCovers>(obs, nowMs, modelOnly, (sample) => {
    if (sample.map && coversOnly) {
      const dome = skyDomeAt(sample.map, atMs, model, base)
      return dome ? { covers: dome, total: dome.total, sky: null } : modelOnly
    }
    if (sample.map) {
      const sky = skyAt(sample.map, atMs, model, base)
      return sky ? { covers: sky.dome, total: sky.dome.total, sky } : modelOnly
    }
    const cover = correctCloudCover({ ...sample, previous: undefined, receivedAt: undefined }, at, nowMs, weather.cloudCover,
      modelCoverAt)
    return { covers: correctedWeather(weather, cover).covers, total: cover / 100, sky: null }
  }, (a, b, t) => ({ covers: { low: lerp(a.covers.low, b.covers.low, t), mid: lerp(a.covers.mid, b.covers.mid, t),
    high: lerp(a.covers.high, b.covers.high, t) }, total: lerp(a.total, b.total, t), sky: b.sky ?? a.sky }))
  return result === modelOnly ? null : result
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** The shown minute's covers at the place (0–1): what the models' map and the observed map depart from. */
const modelCoversOf = (weather: Weather): SkyCoversTotal => ({ ...weather.covers, total: weather.cloudCover / 100 })

/** The covers the models' map alone gives: as seen from the place. */
function aheadCovers(base: ModelsBase): ObservedCovers {
  const sky = modelsSky(base)
  return { covers: { low: sky.dome.low, mid: sky.dome.mid, high: sky.dome.high }, total: sky.dome.total, sky }
}

/** The shown weather with the covers the map gave: by layer as seen from the place, and their total. */
function mappedWeather(weather: Weather, { covers, total }: ObservedCovers): Weather {
  const cover = Math.min(100, Math.max(0, total * 100))
  const thickCloud = weather.thickCloud == null ? null : Math.min(cover, weather.thickCloud)
  const layers = { low: covers.low, mid: covers.mid, high: covers.high }
  return { ...weather, cloudCover: cover, thickCloud, covers: layers,
    mist: { ...weather.mist, ...cloudMist(layers, weather.cloudSource) } }
}

function correctedWeather(weather: Weather, cover: number): Weather {
  if (cover === weather.cloudCover) return weather
  const { low, mid, high } = weather.covers
  const thickCloud = weather.thickCloud == null ? null : Math.min(cover, weather.thickCloud)
  const union = unionOf(weather.covers)
  // Layer overlap can give a different union from the reported total. Thin it proportionally
  // so that the drawn layers reach zero when the corrected total does.
  const correctedUnion = cover < weather.cloudCover
    ? 100 * union * (cover / weather.cloudCover)
    : Math.min(100, union * 100 + cover - weather.cloudCover)
  const { covers } = layerCovers({ cloudCover: correctedUnion, thickCloud, hour: union > 0
    ? { cloudLow: low * 100, cloudMid: mid * 100, cloudHigh: high * 100 } : undefined })
  return { ...weather, cloudCover: cover, thickCloud, covers,
    mist: { ...weather.mist, ...cloudMist(covers, weather.cloudSource) } }
}

/**
 * Rain the radar sees falls from cloud overhead (domain/observedRain.ts `radarDeck`): a satellite cover thinner than the
 * deck is raised to it at the low layer, and its map, which would clear the cells the rain falls from, gives way.
 */
function keepRainDeck(weather: Weather, deckPct: number): Weather {
  const deck = deckPct / 100
  if (deck <= 0 || (weather.covers.low >= deck && weather.cloudCover >= deckPct)) return weather
  const covers = { ...weather.covers, low: Math.max(weather.covers.low, deck) }
  return { ...weather, cloudCover: Math.max(weather.cloudCover, deckPct),
    thickCloud: weather.thickCloud == null ? null : Math.max(weather.thickCloud, deckPct), covers,
    mist: { ...weather.mist, ...cloudMist(covers, weather.cloudSource) } }
}

/** Sample live or scrub weather at the viewed minute and evaluate arrivals at the app's current minute. */
export function airInput(forecast: Forecast, now: LocalTime, site: SkySite, selected: LocalTime | null,
  forced?: Partial<AirInput> | null, { arrivalMs, observedCloud, coversOnly = false }: AirTimeline = {}): AirInput & Weather & { live: boolean; observedSky: SkyAt | null } {
  const live = selected === null
  const at = selected ?? now
  const instant = utcOf(at, site.timezone)
  const nowMs = arrivalMs ?? (at === now ? instant : utcOf(now, site.timezone)).getTime()
  const forcedCloud = forced && ('cloudCover' in forced || 'thickCloud' in forced) ? forced : undefined
  const sample = (minute: LocalTime, ms = utcOf(minute, site.timezone).getTime()) =>
    blendForecast(forecast, nowMs, (source) => weatherAt(source, minute, ms, site.timezone, forced), mixWeather)
  const weather = sample(at, instant.getTime())
  let observationModels: Map<LocalTime, number> | undefined
  const modelCoverAt = (minute: LocalTime) => {
    if (minute === at) return weather.cloudCover
    observationModels ??= new Map()
    const cached = observationModels.get(minute)
    if (cached !== undefined) return cached
    const cover = sample(minute).cloudCover
    observationModels.set(minute, cover)
    return cover
  }
  // The models' own map round the place (`/v1/sky-ahead`, B2), on the observed map's nodes; none for a chosen sky.
  const grid = observedCloud?.map ?? { size: SKY_GRID.size, kmPerCell: SKY_GRID.kmPerCell }
  const base = forecast.skyAhead && !forcedCloud && (!observedCloud || observedCloud.map)
    ? modelsBaseAt(forecast.skyAhead, at, modelCoversOf(weather), grid.size, grid.kmPerCell) : null
  // A map (`/v1/sky-now`) replaces the one corrected number; a chosen sky (`?wx=cloud:`) is never mapped.
  const mapped = (observedCloud?.map && !forcedCloud
    ? observedCovers(observedCloud, at, instant.getTime(), nowMs, weather, modelCoverAt, base, coversOnly) : null)
    ?? (base ? aheadCovers(base) : null)
  const cover = mapped || !observedCloud
    ? weather.cloudCover : correctCloudCover(observedCloud, at, nowMs, weather.cloudCover, modelCoverAt)
  const corrected = mapped ? mappedWeather(weather, mapped) : forcedCloud ? { ...weather, cloudCover: cover } : correctedWeather(weather, cover)
  const kept = forcedCloud ? corrected : keepRainDeck(corrected, radarDeck(forecast, at))
  const shown = {
    ...kept,
    observedSky: kept === corrected ? mapped?.sky ?? null : null,
    date: datePart(at),
    localHour: Number(at.slice(11, 13)) + Number(at.slice(14, 16)) / 60,
    sunElevation: Math.max(-18, sunPosition(instant, site.lat, site.lon).altitude),
    ...forced,
    live,
    preview: !live,
  }
  if (forced && ('dust' in forced || 'pm10' in forced)) shown.dustConcentration = shown.dust ?? shown.pm10 ?? 0
  if (forced && 'pm10' in forced) shown.opticalPm10 = shown.pm10 ?? 0
  return shown
}
