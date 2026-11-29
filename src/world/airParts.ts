import { LIGHT_DRIZZLE_MM_H } from '../domain/blend'
import { lateral, SCENE_CAMERA, type Camera } from '../domain/camera'
import { smoothstep } from '../domain/smoothstep'
import { mixOklab } from '../theme/oklab'
import { isSnowCode, SNOW_TEMP } from './snowLine'
import type { AirInput, AirState, Particles } from '../atmo/airTypes'

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t)
const ramp = (v: number, from: number, to: number) => clamp((v - from) / (to - from))
const NONE: Particles = { count: 0, speed: 0, length: 0, alpha: 0 }

/** Rain, drizzle, freezing rain, showers or thunder: the codes whose word is rain. */
export const isRainCode = (c: number) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95

/**
 * −1…1 on-screen drift of a wind from `direction`, + left → right: where it goes, through the camera, as the world's
 * `acrossOf` (the scene faces south, so a westerly, from 270°, moves right → left). Until C9 this assumed the old
 * mirrored view and had the sign the other way round.
 */
export function windU(direction: number, camera: Camera = SCENE_CAMERA): number {
  return lateral((direction + 180) % 360, camera)
}

export function streaks(kmh: number, u: number): Particles {
  const t = ramp(kmh, 18, 52)
  if (t === 0) return NONE
  const along = Math.abs(u) < 0.35 ? 0.3 : 1
  return {
    count: Math.round(44 * t),
    speed: 12 * kmh,
    length: lerp(40, 220, ramp(kmh, 20, 52)) * along,
    alpha: lerp(0.24, 0.4, t),
  }
}

/**
 * Low and mid cloud (`thickCloud`, %) from which this much of the sky is a deck that can rain. Half: the same "more
 * cloudy than clear" bound as the code check (domain/blend.ts `THIN_SKY_COVER`), not a fitted value.
 */
export const RAIN_DECK = 50

/**
 * Current rain rate, drawn only where the hour's word is rain: a rain or drizzle code (the strip's and card's word), so
 * the picture never rains under a dry word, nor a dry picture under a rain word with a cloud to fall from.
 * - A rain code with a near-zero rate still shows drizzle (0.2 mm/h), but only from a cloud that can rain: a deck of low
 *   and mid cloud (`RAIN_DECK`), a shower or thunder code, or an unknown deck (the old behaviour).
 * - Under a thin sky, a rate under light drizzle's `LIGHT_DRIZZLE_MM_H` (0.5 mm/h, the bound the code check uses) is
 *   not drawn: it is the two models' disagreement (one model's drizzle code, the other's dry hour), not rain at the place.
 * - A dry code draws nothing: the blended rate under it is mostly a trace one model gave (from 0.04 mm/h, ECMWF's
 *   0.1 mm at its 0.4 share) that the blend's code did not take as rain (domain/blend.ts `blendWeatherCode`).
 * Where rain is drawn, it is drawn at the blended rate. Scored against IMS gauges on a held-out year at unseen stations
 * (research/verification/rain_rules_score.py, "Drawing"): drawn hours 3.4 → 2.3 times the gauges' rain hours, ETS
 * 0.223 → 0.291, for 1,620 more missed rain hours (+56 %).
 */
export function rainRate(i: Pick<AirInput, 'weatherCode' | 'precipitation' | 'snowfall' | 'temperature' | 'rainMmH' | 'thickCloud'>): number {
  if (i.rainMmH !== undefined) return i.rainMmH
  if (isSnowCode(i.weatherCode) || (i.snowfall > 0 && i.temperature <= SNOW_TEMP)) return 0
  if (!isRainCode(i.weatherCode)) return 0
  const deck = i.weatherCode >= 80 || i.thickCloud == null || i.thickCloud >= RAIN_DECK
  if (!deck) return i.precipitation < LIGHT_DRIZZLE_MM_H ? 0 : i.precipitation
  return i.precipitation < 0.1 ? 0.2 : i.precipitation
}

export function rain(r: number, kmh: number, u: number, showerWeight: number): AirState['rain'] {
  if (r <= 0) return { ...NONE, slant: 0, breathe: 0 }
  const s = Math.sqrt(r)
  // Apparent fall speed (km/h-equivalent) tuned by eye: drizzle drifts, heavy rain stays rain-like.
  const fall = lerp(20, 60, smoothstep(0.3, 0.7, r))
  const slant = Math.min((50 * Math.PI) / 180, Math.atan((kmh * Math.abs(u)) / fall))
  return {
    count: Math.round(Math.min(480, 90 * s)),
    length: Math.min(28, 6 + 5 * s),
    speed: Math.min(1600, 500 + 220 * s),
    alpha: lerp(0.18, 0.32, ramp(s, 0.3, 4.5)),
    slant: Math.sign(u || 1) * slant,
    breathe: showerWeight,
  }
}

export function snow(cmh: number): AirState['snow'] {
  if (cmh <= 0) return { ...NONE, sway: 0 }
  const t = ramp(Math.sqrt(cmh), 0.1, 1.5)
  return { count: Math.round(Math.min(220, 90 * Math.sqrt(cmh))), speed: lerp(60, 120, t), length: lerp(1.5, 3, t), alpha: 0.7, sway: 12 }
}

/** Dust level: dust concentration when known, else PM10. */
const dustLevel = (i: AirInput) => i.dustConcentration ?? i.dust ?? i.pm10 ?? 0
export const dustShare = (i: AirInput) => smoothstep(40, 60, dustLevel(i))

export function grains(i: AirInput): Particles {
  const d = dustLevel(i)
  if (d < 150) return NONE
  const t = ramp(d, 150, 500)
  return { count: Math.round(lerp(60, 200, t)), speed: Math.max(8, 6 * i.windSpeed), length: lerp(1, 1.5, t), alpha: lerp(0.12, 0.2, t) }
}

/** Visibility in km: the measured value, tightened by a rough dust estimate. */
const dustVisibilityKm = (i: AirInput) => {
  const pm10 = i.opticalPm10 ?? i.pm10 ?? 0
  return pm10 > 0 ? 1300 / pm10 : Infinity
}

export function visibilityKm(i: AirInput): number {
  return clamp(Math.min(i.visibilityKm ?? 40, dustVisibilityKm(i)), 1, 40)
}

export function haze(i: AirInput, r: number, hot: boolean): AirState['haze'] {
  const v = visibilityKm(i)
  const extra = 0.3 * smoothstep(5, 10, r) + 0.2 * smoothstep(17.5, 22.5, r)
  const farFade = clamp(Math.pow(clamp(1 - (v - 3) / 22), 1.5) + extra)
  const nearFade = 0.6 * clamp(1 - (v - 1) / 5)
  const damp = mixOklab(hot ? '#F2CF92' : '#C9D2D8', '#6F8FA0', smoothstep(0.3, 0.7, r))
  const color = mixOklab(damp, '#D7BE8C', dustShare(i))
  const plainVisibilityKm = Math.max(1, Math.min(i.visibilityKm ?? 25, dustVisibilityKm(i)))
  return { farFade, nearFade, amount: farFade, color, visibilityKm: v, plainVisibilityKm }
}

export function heat(i: AirInput, r: number): AirState['heat'] {
  const h = Math.max(i.temperature, i.feelsLike)
  const sunny = i.sunElevation > 15 && i.cloudCover < 60 && r === 0
  if (!sunny || h < 30) return { band: 0, amplitude: 0, bloom: 0 }
  const bloom = clamp((h - 30) / 14)
  if (h < 35) return { band: 0, amplitude: 0, bloom }
  const t = ramp(h, 35, 45)
  return { band: lerp(24, 56, t), amplitude: lerp(0.6, 1.8, t), bloom }
}

export function cloud(cover: number, r: number): AirState['cloud'] {
  const c = cover / 100
  const darken = Math.max(c > 0.85 ? (r > 2.5 ? 0.25 : 0.1) : 0, r >= 7.5 ? 0.08 : 0)
  // Linear, so 20% cover already shows a few separate clouds (smoothstep left anything under ~40% invisible).
  return { coverage: cover < 10 ? 0 : c, low: cover > 30, darken }
}

export function rays(i: AirInput, r: number): number {
  const e = i.sunElevation
  if (r > 0 || i.cloudCover < 30 || i.cloudCover > 75 || e < 4 || e > 30) return 0
  return 0.1 * (e < 10 ? ramp(e, 4, 10) : 1 - ramp(e, 10, 30))
}
