import { bracketAt } from './bracket'
import { skyCodeForCover } from './conditions'
import { arrivalWeight, forecastObservation, readingWeight } from './forecastRefresh'
import { minutesBetweenLocal } from './minutes'
import { smoothstep } from './smoothstep'
import type { CloudSighting } from './cloudSightings'
import { modelsBaseAt, modelsSky } from './modelsMap'
import { radarDeck } from './observedRain'
import { SKY_GRID, skyDomeAt, type SkyCoversTotal, type SkyMap } from './observedSky'
import type { Forecast, HourPoint, LocalTime } from './types'

/** What the satellite saw around the place: the cloudy share of pixels (0–100) at a wall-clock time. */
export interface CloudObservation {
  cover: number
  at: LocalTime
  receivedAt?: number
  previous?: CloudObservation
  /** The covers of the slots right before it, newest first, as far as they are known without a gap. */
  before?: readonly number[]
  /** The place is within the region where the short-range persistence forecast was verified. */
  calibratedPersistence?: boolean
  /** 0–1: how much daylight the satellite saw by; without it the mask misses fog and takes cold ground for cloud. */
  daylight?: number
  /** The single cloud patches near the place, biggest-looking first (see `cloudSightings`). */
  sightings?: CloudSighting[]
  /** The map round the place (`/v1/sky-now`), when the Worker gave it: then the covers are read by place (`observedSky`). */
  map?: SkyMap
}

/** Satellite data runs ~20–35 minutes late, so allow full trust through 40 minutes. */
const FRESH_MIN = 40
/** Individual patches are too old to show as live sightings after 100 minutes. */
const STALE_MIN = 100
/** Fade bulk cover to the model by the documented ~2.5-hour horizon as the observed sky loses relevance. */
const COVER_FADE_MIN = 150
/** Cap the error in percentage points because a binary cloud mask can misclassify pixels: the most one slot alone may say. */
const MAX_SHIFT = 40
/** This many slots in a row, all clear or all cloudy, are no pixel's mistake: the cap gives way. */
export const AGREEING_SLOTS = 3
/** Points off all clear (or all cloudy): a slot this near it agrees wholly, one this far not at all. */
const UNANIMOUS = 2
const DIVIDED = 10
/** Without daylight, an error this big may be fog the mask misses, or cold ground it takes for cloud: the cap comes back. */
const NIGHT_DOUBT = [70, 90] as const

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** 0–1 trust in an observation by its age at `now`. */
export function observationWeight(obs: CloudObservation, now: LocalTime): number {
  const age = minutesBetweenLocal(obs.at, now)
  // Allow a slightly ahead timestamp for live sightings when the clocks differ.
  if (age < -15) return 0
  return clamp(1 - (age - FRESH_MIN) / (STALE_MIN - FRESH_MIN), 0, 1)
}

/** Apply receipt weights from newest to oldest, including the first arrival from a model-only sky. */
export function blendObservations<T>(obs: CloudObservation, nowMs: number | undefined, empty: T,
  sample: (obs: CloudObservation) => T, mix: (before: T, after: T, weight: number) => T): T {
  const weight = obs.receivedAt === undefined || nowMs === undefined ? 1 : arrivalWeight(obs.receivedAt, nowMs)
  if (weight === 1) return sample(obs)
  const before = obs.previous ? blendObservations(obs.previous, nowMs, empty, sample, mix) : empty
  return weight === 0 ? before : mix(before, sample(obs), weight)
}

/** Whether the observation has fully taken over from the one before it (or there is none): what it says no longer changes with the clock. */
export const observationSettled = (obs: CloudObservation | null | undefined, nowMs: number): boolean =>
  !obs || obs.receivedAt === undefined || arrivalWeight(obs.receivedAt, nowMs) === 1

/** 0–1 trust in what an observation says of the cover at a minute: from its own time on, till the documented horizon. */
function coverTrust(age: number): number {
  return age < 0 ? 0 : clamp((COVER_FADE_MIN - age) / (COVER_FADE_MIN - FRESH_MIN), 0, 1)
}

const lerp = (from: number, to: number, weight: number) => from + (to - from) * weight

/** 0–1: the slots up to the observation's agree on a wholly clear sky, or on a wholly cloudy one. */
function agreement({ cover, before = [] }: CloudObservation): number {
  if (before.length < AGREEING_SLOTS - 1) return 0
  const covers = [cover, ...before.slice(0, AGREEING_SLOTS - 1)]
  const on = (sky: number) => 1 - smoothstep(UNANIMOUS, DIVIDED, Math.max(...covers.map((seen) => Math.abs(seen - sky))))
  return Math.max(on(0), on(100))
}

/** Maximum departure from the model supported by the mask. */
function correctionLimit(obs: CloudObservation, error: number): number {
  const doubt = (1 - (obs.daylight ?? 0)) * smoothstep(...NIGHT_DOUBT, Math.abs(error))
  return lerp(MAX_SHIFT, 100, agreement(obs) * (1 - doubt))
}

/**
 * A short forecast that the latest cover persists. Give it less weight if the three masks disagree,
 * the model expects a rapid change, or a large discrepancy in low light could be a mask error.
 * The lead-time blend was replayed against later masks (research/verification).
 */
function persistenceWeight(obs: CloudObservation, age: number, error: number, modelChange: number): number {
  const [previous, oldest] = obs.before ?? []
  if (!obs.calibratedPersistence || previous === undefined || oldest === undefined || age >= 105) return 0
  const spread = Math.max(obs.cover, previous, oldest) - Math.min(obs.cover, previous, oldest)
  const stability = 1 - smoothstep(10, 30, spread)
  const doubt = (1 - (obs.daylight ?? 0)) * smoothstep(55, 85, Math.abs(error))
  const tendency = 1 - smoothstep(25, 60, Math.abs(modelChange))
  const lead = smoothstep(0, 30, age) * (1 - smoothstep(45, 105, age))
  return 0.8 * (0.5 + 0.5 * stability) * (1 - doubt) * tendency * lead
}

/** Combine cloud persistence and the observation-corrected model at the viewed minute. */
export function correctCloudCover(obs: CloudObservation, at: LocalTime, nowMs: number | undefined, modelAt: number,
  modelCoverAt: (minute: LocalTime) => number): number {
  return blendObservations(obs, nowMs, modelAt, (sample) => {
    const age = minutesBetweenLocal(sample.at, at)
    const trust = coverTrust(age)
    if (trust === 0) return modelAt
    const observedModel = modelCoverAt(sample.at)
    const error = sample.cover - observedModel
    const limit = correctionLimit(sample, error)
    const correctedModel = clamp(modelAt + clamp(error, -limit, limit) * trust, 0, 100)
    const persistence = clamp(sample.cover, modelAt - limit, modelAt + limit)
    return lerp(correctedModel, persistence, persistenceWeight(sample, age, error, modelAt - observedModel))
  }, lerp)
}

/** The model's cover at a minute as the scene takes it (`atmo/weatherAt.ts`): the hours, and the reading near its time. */
function modelCover(forecast: Forecast, at: LocalTime): number {
  const reading = forecastObservation(forecast)
  const { before, after, fraction } = bracketAt(forecast.hours, at)
  const hour = before?.cloudCover ?? reading.cloudCover
  return lerp(lerp(hour, after?.cloudCover ?? hour, fraction), reading.cloudCover,
    readingWeight(minutesBetweenLocal(reading.time, at)))
}

/** An hour's own layer covers (0–1) and total; without layers, its cover counted thick (as `layerCovers` does). */
function hourCovers(hour: Pick<HourPoint, 'cloudCover' | 'cloudLow' | 'cloudMid' | 'cloudHigh'>, total = hour.cloudCover): SkyCoversTotal {
  const t = clamp(total / 100, 0, 1)
  if (hour.cloudLow == null || hour.cloudMid == null || hour.cloudHigh == null) {
    const each = 1 - Math.sqrt(1 - t)
    return { low: each, mid: each, high: 0, total: t }
  }
  return { low: hour.cloudLow / 100, mid: hour.cloudMid / 100, high: hour.cloudHigh / 100, total: t }
}

/**
 * The card and the strip from the map (`obs.map`): now, and each hour while the map is trusted, the cover as seen from
 * the place (`observedSky.ts`), the same the scene draws; the model's beyond. With the models' map (`forecast.skyAhead`)
 * the observed map fades into it, and it alone stands for the hours it covers when there is no observation. The weather
 * code is re-coded for the cover.
 */
function withObservedMap(forecast: Forecast, obs: (CloudObservation & { map: SkyMap }) | null, now: LocalTime): Forecast {
  const ahead = forecast.skyAhead
  const size = obs?.map.size ?? SKY_GRID.size, step = obs?.map.kmPerCell ?? SKY_GRID.kmPerCell
  const skyOf = (at: LocalTime, model: SkyCoversTotal) => {
    // The models' map (B2) the observed one fades into, and stands alone without it.
    const base = ahead ? modelsBaseAt(ahead, at, model, size, step) : null
    if (!obs) return base ? modelsSky(base).dome : null
    return skyDomeAt(obs.map, obs.map.slot + minutesBetweenLocal(obs.at, at) * 60_000, model, base)
  }
  const nowHour = bracketAt(forecast.hours, now).before
  const sky = skyOf(now, hourCovers(nowHour ?? forecast.current, modelCover(forecast, now)))
  const coverNow = Math.max(sky ? clamp(100 * sky.total, 0, 100) : forecast.current.cloudCover, radarDeck(forecast, now))
  let changed = coverNow !== forecast.current.cloudCover
  const hours = forecast.hours.map((h) => {
    const seen = skyOf(h.time, hourCovers(h))
    if (!seen) return h
    const cover = Math.max(clamp(100 * seen.total, 0, 100), radarDeck(forecast, h.time, true))
    if (cover === h.cloudCover) return h
    changed = true
    return { ...h, cloudCover: cover, weatherCode: skyCodeForCover(h.weatherCode, cover) }
  })
  return changed ? {
    ...forecast,
    hours,
    current: coverNow === forecast.current.cloudCover ? forecast.current
      : { ...forecast.current, cloudCover: coverNow, weatherCode: skyCodeForCover(forecast.current.weatherCode, coverNow) },
  } : forecast
}

/**
 * Apply the correction to the weather card and hourly strip. The scene samples it at its own exact minute. With a map
 * (`obs.map`) the covers are read by place (`withObservedMap`); without one, the middle 30 km corrects the model. Where
 * the radar sees rain now (`forecast.radarRain`), the cover is not thinned below the deck it falls from (`radarDeck`).
 */
export function withObservedCloud(forecast: Forecast, obs: CloudObservation | null, now: LocalTime, nowMs?: number): Forecast {
  if (!obs) return forecast.skyAhead ? withObservedMap(forecast, null, now) : forecast
  if (obs.map) return withObservedMap(forecast, { ...obs, map: obs.map }, now)
  const modelCovers = new Map<LocalTime, number>()
  const modelCoverAt = (at: LocalTime) => {
    const cached = modelCovers.get(at)
    if (cached !== undefined) return cached
    const cover = modelCover(forecast, at)
    modelCovers.set(at, cover)
    return cover
  }
  const adjust = (at: LocalTime, cover: number) => correctCloudCover(obs, at, nowMs, cover, modelCoverAt)
  // The card stands on the scene's corrected minute as far as an observation is trusted, and on its own reading otherwise.
  const trust = blendObservations(obs, nowMs, 0, (sample) => coverTrust(minutesBetweenLocal(sample.at, now)), lerp)
  const modelNow = modelCoverAt(now)
  const coverNow = trust === 0 ? forecast.current.cloudCover : Math.max(radarDeck(forecast, now),
    clamp(adjust(now, modelNow) + (forecast.current.cloudCover - modelNow) * (1 - trust), 0, 100))
  let changed = coverNow !== forecast.current.cloudCover
  const hours = forecast.hours.map((h) => {
    const cover = Math.max(adjust(h.time, h.cloudCover), radarDeck(forecast, h.time, true))
    if (cover === h.cloudCover) return h
    changed = true
    return { ...h, cloudCover: cover, weatherCode: skyCodeForCover(h.weatherCode, cover) }
  })
  return changed ? {
    ...forecast,
    hours,
    current: coverNow === forecast.current.cloudCover ? forecast.current
      : { ...forecast.current, cloudCover: coverNow, weatherCode: skyCodeForCover(forecast.current.weatherCode, coverNow) },
  } : forecast
}
