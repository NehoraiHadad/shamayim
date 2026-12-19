/**
 * Rain now is observed (docs/plans/sky-now.md §D, docs/plans/rain-now.md R1, docs/plans/rain-now-evidence.md). Whether it
 * rains at the place now is decided once, by `rainNow` (domain/rainNow.ts), and written into the forecast here. Rain
 * (`kind: 'rain'`): "now" rains at the band's nominal rate. Dry with a fresh, covering picture that shows no rain near and
 * none on its way: "now" is dry whatever the models' codes say (the veto). Rain aloft that evaporates before the ground
 * (`kind: 'aloft'`): the reading is dry, the hours are left to the models. The tail of a band passing (`kind: 'ending'`)
 * leaves the forecast to the models: it may still drizzle, but it is not called rain. Either way the radar's word fades into the
 * models by an hour ahead. Stale or uncovered radar leaves the models.
 *
 * Every limit below is a physical or a data-quality bound, chosen so that the radar stays out when unsure. None is
 * fitted; fitting waits for the scorecard's rain hours (IMS gauges, rain-now.md R0).
 */
import { skyCodeForCover } from './conditions'
import { minutesBetweenLocal } from './minutes'
import type { RadarOutlook } from './outlookNow'
import { FRESH_MIN, rainNow, speaksForNow, type RainNow } from './rainNow'
import type { Band } from './rainNowcast'
import { mapTiming } from './rainVerdict'
import type { CurrentWeather, Forecast, HourPoint, LocalTime, NowcastPoint, RadarRain, RadarTiming } from './types'

export { FRESH_MIN }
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
  if (!speaksForNow(o, nowMs)) return false
  if (o.now !== 0 || (o.nearest && o.nearest.km <= DRY_KM)) return false
  if (o.motion === null) return !o.nearest || o.nearest.km > UNTRACKED_KM
  return o.arrivesIn === null || o.arrivesIn > FADE_MIN
}

/**
 * Nominal rates (mm/h) for the radar's bands: light, moderate, heavy. The radar gives no millimetres; these only size
 * the drawn rain and the hour's amount, and the words go by the band.
 */
export const BAND_MM_H = [0, 0.5, 3, 10] as const
/** WMO codes for observed rain and snow by band: slight, moderate, heavy. */
const RAIN_CODE = [0, 61, 63, 65] as const
const SNOW_CODE = [0, 71, 73, 75] as const
/** At or below this air temperature (°C) what the radar sees reaches the ground as snow (the scene's `SNOW_TEMP`). */
export const SNOW_AT = 2

/** The veto's strength `lead` minutes after now: 1 now, linearly 0 by FADE_MIN. */
export const vetoWeight = (lead: number) => Math.min(1, Math.max(0, 1 - Math.max(0, lead) / FADE_MIN))

const isWet = (code: number) => code >= 51
/** Radar-blind drizzle (`DRIZZLE_DECK`). */
const blindDrizzle = (code: number, low: number | null | undefined) => code >= 51 && code <= 57 && (low ?? 0) >= DRIZZLE_DECK
/** The dry sky code for a cover, as the rest of the app classes it (conditions.ts). */
const dryCode = (cover: number) => skyCodeForCover(0, cover)

/**
 * How much the radar's rain stands at a minute: fully at the time it was seen, none an hour on (`vetoWeight`), and none
 * well before it. 0 without observed rain.
 */
export function radarRainWeight(r: RadarRain | undefined, at: LocalTime): number {
  if (!r) return 0
  const lead = minutesBetweenLocal(r.at, at)
  return lead < -15 ? 0 : vetoWeight(lead)
}

/**
 * Observed rain falls from a cloud: the least cover (%) that the cloud corrections may leave at a minute, or at an hour
 * row (`hour`), while the radar's rain stands there. The drizzle deck (`DRIZZLE_DECK`) at full weight; 0 without it.
 */
export function radarDeck(f: Pick<Forecast, 'radarRain'>, at: LocalTime, hour = false): number {
  const r = f.radarRain
  if (!r) return 0
  if (!hour) return DRIZZLE_DECK * radarRainWeight(r, at)
  const lead = hourLead(at, r.at)
  return lead === null ? 0 : DRIZZLE_DECK * vetoWeight(lead)
}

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

/** The code observed rain takes over a model code: the band's, but a thunder code stays (radar strength is not lightning). */
export const observedCode = (r: RadarRain, model: number) => (model >= 95 && !r.snow ? model : r.code)
const round2 = (v: number) => Math.round(v * 100) / 100
const atLeast = (v: number | null | undefined, floor: number) => (v == null ? v : Math.max(v, floor))

/** A reading with the radar's rain: its code, its rate as the reading's 15-minute total, and a deck to fall from. */
function rainReading(c: CurrentWeather, r: RadarRain): CurrentWeather {
  const quarter = r.mmH / 4
  return {
    ...c,
    weatherCode: observedCode(r, c.weatherCode),
    precipitation: round2(quarter),
    // Open-Meteo's conversion: 10 mm water equivalent gives 7 cm of fresh snow.
    snowfall: r.snow ? round2(0.7 * quarter) : 0,
    cloudCover: Math.max(c.cloudCover, DRIZZLE_DECK),
    thickCloud: atLeast(c.thickCloud, DRIZZLE_DECK),
    cloudLow: atLeast(c.cloudLow, DRIZZLE_DECK),
  }
}

/**
 * An hour row moved toward the radar's rain by `w` (as the veto moves it toward dry): its chance, its deck, and its
 * code from half on. Its millimetres stay the models': the radar gives none, so no amount said or summed stands on it
 * (the scene draws the band's rate from `radarRain` itself).
 */
function rainHour(h: HourPoint, r: RadarRain, w: number): HourPoint {
  if (w === 0) return h
  const toward = (from: number, to: number) => from + (to - from) * w
  const deck = DRIZZLE_DECK * w
  return {
    ...h,
    precipProb: h.precipProb == null ? h.precipProb : Math.round(toward(h.precipProb, 100)),
    ...(h.rainChance == null ? {} : { rainChance: Math.round(toward(h.rainChance, 100)) }),
    weatherCode: w >= 0.5 ? observedCode(r, h.weatherCode) : h.weatherCode,
    cloudCover: Math.max(h.cloudCover, deck),
    thickCloud: atLeast(h.thickCloud, deck),
    cloudLow: atLeast(h.cloudLow, deck),
  }
}

/**
 * The forecast with the radar's rain written into now and the next hour (`rainNow`): the reading (and the
 * original one, when still near now) takes the band's code and rate, the hours under way and next move toward it by
 * `vetoWeight`, and a deck of at least `DRIZZLE_DECK` stands over it. Near 0 °C (`SNOW_AT`, the reading's temperature,
 * which carries the IMS stations' live correction) it is snow. The rain is kept as `radarRain` for the scene.
 */
function addObservedRain(forecast: Forecast, band: Exclude<Band, 0>, now: LocalTime): Forecast {
  const snow = forecast.current.temperature <= SNOW_AT
  const r: RadarRain = { at: now, band, mmH: BAND_MM_H[band], code: (snow ? SNOW_CODE : RAIN_CODE)[band], snow }
  const add = (f: Forecast): Forecast => {
    const observation = f.observation && minutesBetweenLocal(f.observation.time, now) <= 45
      ? rainReading(f.observation, r) : f.observation
    return {
      ...f,
      current: rainReading(f.current, r),
      ...(f.observation ? { observation } : {}),
      hours: f.hours.map((h) => {
        const lead = hourLead(h.time, now)
        return lead === null ? h : rainHour(h, r, vetoWeight(lead))
      }),
      radarRain: r,
      ...(f.previous ? { previous: { ...f.previous, forecast: add(f.previous.forecast) } } : {}),
    }
  }
  return add(forecast)
}

/**
 * The forecast with the radar's word on now and the next hour, as `rain` (domain/rainNow.ts) decided it (by default
 * from the radar and the forecast's own humidity, without gauges). Rain: see
 * `addObservedRain`. Dry (and `radarSaysDry`): the current reading (and the original one, when still near now) falls
 * dry, and the hours and 15-minute points within the hour lose rain by `vetoWeight` (a wet code turns to the dry sky
 * code of its cover once the veto is at least half); cloud is not touched. Aloft: only the readings fall dry, since
 * the rain overhead may yet reach the ground as the air below moistens. Unchanged otherwise, and when the picture is
 * stale or its coverage unknown.
 */
export function withObservedRain(forecast: Forecast, o: RadarOutlook | null, now: LocalTime, nowMs: number,
  rain: RainNow = rainNow(o, null, forecast.current.humidity, nowMs)): Forecast {
  const f = observedOnly(forecast, o, now, nowMs, rain)
  return o ? { ...f, radarTiming: radarTiming(o, rain, now, nowMs) } : f
}

/**
 * How much earlier than the radar's arrival time the rain may come. Replayed on the R2 archive against IMS gauges
 * (7–19 Dec 2026): "dry until the rain arrives" held 70 % of the time, as rain often came early; ending the dry window
 * 20 minutes before the arrival raised it to 86 % and 81 % on each held-out half of the days. The no-rain-near window
 * (FADE_MIN) held 98 % and is unchanged. shamayim-data rain_timing/RESULTS.md.
 */
export const ARRIVAL_MARGIN_MIN = 20

/**
 * The rain map's timing for the summary (`mapTiming`), as of `now`, with how long the radar vouches the place stays dry:
 * until ARRIVAL_MARGIN_MIN before the coming rain arrives, or FADE_MIN when `radarSaysDry` (the veto's own reach). Only a fresh, covering picture
 * that sees no rain over the place vouches for anything.
 */
export function radarTiming(o: RadarOutlook, rain: RainNow, now: LocalTime, nowMs: number): RadarTiming {
  const dry = rain.kind === 'dry' && speaksForNow(o, nowMs)
  const dryFor = !dry ? 0
    : o.arrivesIn !== null ? Math.max(0, o.arrivesIn - ARRIVAL_MARGIN_MIN) : radarSaysDry(o, nowMs) ? FADE_MIN : 0
  return { at: now, ...mapTiming(o, rain), dryFor }
}

function observedOnly(forecast: Forecast, o: RadarOutlook | null, now: LocalTime, nowMs: number, rain: RainNow): Forecast {
  if (rain.kind === 'rain') return addObservedRain(forecast, rain.band, now)
  const hours = rain.kind === 'dry' && radarSaysDry(o, nowMs)
  if (!hours && rain.kind !== 'aloft') return forecast
  const veto = (f: Forecast): Forecast => {
    const observation = f.observation && minutesBetweenLocal(f.observation.time, now) <= 45
      ? vetoReading(f.observation) : f.observation
    return {
      ...f,
      current: vetoReading(f.current),
      ...(f.observation ? { observation } : {}),
      ...(hours ? {
        hours: f.hours.map((h) => {
          const lead = hourLead(h.time, now)
          return lead === null ? h : vetoHour(h, vetoWeight(lead))
        }),
        nowcast: vetoNowcast(f.nowcast, now),
      } : {}),
      ...(f.previous ? { previous: { ...f.previous, forecast: veto(f.previous.forecast) } } : {}),
    }
  }
  return veto(forecast)
}
