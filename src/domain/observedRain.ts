/**
 * Rain now is observed (docs/plans/sky-now.md §D): where a fresh radar picture, with radar data all round the place,
 * shows no rain near it and none on its way, "now" is dry whatever the models' codes say. The veto fades into the
 * models by an hour ahead. Rain the radar does see is left to the models and the radar page: this only takes rain away.
 *
 * Every limit below is a physical or a data-quality bound, chosen so that the veto stays out when unsure. None is fitted;
 * fitting waits for the scorecard's rain hours (IMS gauges).
 */
import { skyCodeForCover } from './conditions'
import { minutesBetweenLocal } from './minutes'
import type { RadarOutlook } from './outlookNow'
import type { CurrentWeather, Forecast, HourPoint, LocalTime, NowcastPoint } from './types'

/** RainViewer publishes a frame every 10 minutes and ~10 behind: a newer picture than 20 minutes is always there. */
export const FRESH_MIN = 20
/** No echo this close: rain within ~4 radar cells of the place could reach it in minutes, or be falling unseen at the edge. */
export const DRY_KM = 15
/** With the rain's motion unknown, no echo within the distance a fast front (60 km/h) covers in the veto's hour. */
export const UNTRACKED_KM = 60
/** The veto's reach: full at now, gone an hour ahead (straight-line nowcasts lose their skill past about an hour). */
export const FADE_MIN = 60
/**
 * Drizzle from an overcast low deck is often too shallow for the radar beam over the valleys. Under this much low cloud
 * a drizzle code is left to the model.
 */
export const DRIZZLE_DECK = 80

/**
 * True when the radar says "dry now and for the hour": a picture no older than FRESH_MIN, data all round the place,
 * no echo over it or within DRY_KM, and none expected within FADE_MIN (or, with no measured motion, none within
 * UNTRACKED_KM).
 */
export function radarSaysDry(o: RadarOutlook | null, nowMs: number): boolean {
  if (!o || o.covered !== true) return false
  const age = (nowMs - o.at) / 60_000
  // A clock before the frame (a pinned past minute) is not "now" for this picture.
  if (age > FRESH_MIN || age < -5) return false
  if (o.now !== 0 || (o.nearest && o.nearest.km <= DRY_KM)) return false
  if (o.motion === null) return !o.nearest || o.nearest.km > UNTRACKED_KM
  return o.arrivesIn === null || o.arrivesIn > FADE_MIN
}

/** The veto's strength `lead` minutes after now: 1 now, linearly 0 by FADE_MIN. */
export const vetoWeight = (lead: number) => Math.min(1, Math.max(0, 1 - Math.max(0, lead) / FADE_MIN))

const isWet = (code: number) => code >= 51
/** Radar-blind drizzle (`DRIZZLE_DECK`). */
const blindDrizzle = (code: number, low: number | null | undefined) => code >= 51 && code <= 57 && (low ?? 0) >= DRIZZLE_DECK
/** The dry sky code for a cover, as the rest of the app classes it (conditions.ts). */
const dryCode = (cover: number) => skyCodeForCover(0, cover)

/** An hour row covers the hour ending at its time; the veto takes it at the middle of what is still to come of it. */
function hourLead(time: LocalTime, now: LocalTime): number | null {
  const toEnd = minutesBetweenLocal(now, time)
  if (toEnd <= 0) return null
  return Math.max(0, toEnd - 30)
}

function vetoHour(h: HourPoint, w: number): HourPoint {
  if (w === 0 || blindDrizzle(h.weatherCode, h.cloudLow)) return h
  const keep = 1 - w
  const scale = (p: number | null | undefined) => (p == null ? p : Math.round(p * keep))
  const recode = isWet(h.weatherCode) && w >= 0.5
  if (!recode && h.precipitation === 0 && !h.precipProb && !h.rainChance) return h
  return {
    ...h,
    precipitation: Math.round(h.precipitation * keep * 100) / 100,
    precipProb: scale(h.precipProb) ?? null,
    ...(h.rainChance === undefined ? {} : { rainChance: scale(h.rainChance) ?? null }),
    weatherCode: recode ? dryCode(h.cloudCover) : h.weatherCode,
  }
}

function vetoReading(c: CurrentWeather): CurrentWeather {
  if (blindDrizzle(c.weatherCode, c.cloudLow) || (c.precipitation === 0 && !isWet(c.weatherCode))) return c
  // Snow is precipitation the radar sees too; nothing falls now.
  return { ...c, precipitation: 0, snowfall: 0, weatherCode: isWet(c.weatherCode) ? dryCode(c.cloudCover) : c.weatherCode }
}

function vetoNowcast(points: NowcastPoint[] | null, now: LocalTime): NowcastPoint[] | null {
  if (!points) return points
  return points.map((p) => {
    const toEnd = minutesBetweenLocal(now, p.time)
    if (toEnd <= 0 || p.precipitation === 0) return p
    const w = vetoWeight(Math.max(0, toEnd - 7.5))
    return w === 0 ? p : { ...p, precipitation: Math.round(p.precipitation * (1 - w) * 100) / 100 }
  })
}

/**
 * The forecast with the radar's dry verdict applied to now and the next hour: the current reading (and the original
 * one, when still near now) falls dry, and the hours and 15-minute points within the hour lose rain by `vetoWeight`
 * (a wet code turns to the dry sky code of its cover once the veto is at least half). Cloud is not touched.
 * Unchanged when the radar does not say dry (`radarSaysDry`).
 */
export function withObservedRain(forecast: Forecast, o: RadarOutlook | null, now: LocalTime, nowMs: number): Forecast {
  if (!radarSaysDry(o, nowMs)) return forecast
  const veto = (f: Forecast): Forecast => {
    const observation = f.observation && minutesBetweenLocal(f.observation.time, now) <= 45
      ? vetoReading(f.observation) : f.observation
    return {
      ...f,
      current: vetoReading(f.current),
      ...(f.observation ? { observation } : {}),
      hours: f.hours.map((h) => {
        const lead = hourLead(h.time, now)
        return lead === null ? h : vetoHour(h, vetoWeight(lead))
      }),
      nowcast: vetoNowcast(f.nowcast, now),
      ...(f.previous ? { previous: { ...f.previous, forecast: veto(f.previous.forecast) } } : {}),
    }
  }
  return veto(forecast)
}

