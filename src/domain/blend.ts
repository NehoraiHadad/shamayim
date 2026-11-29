export const HIGH_RES_DAYS = 5
/** Cloud blend, calibrated on total cover from the MSG mask in research/verification. */
export const CLOUD_ICON_WEIGHT = 0.4

export interface ModelPair<T> { icon: T | null; ecmwf: T | null }

export function iconWeight(dayOffset: number): number {
  return dayOffset >= 0 && dayOffset < HIGH_RES_DAYS ? 0.6 : 0.4
}

export function blendNumber(pair: ModelPair<number>, weight: number): number | null {
  if (pair.icon === null) return pair.ecmwf
  if (pair.ecmwf === null) return pair.icon
  return pair.icon * weight + pair.ecmwf * (1 - weight)
}

/**
 * A direction (deg, 0 = north) from the two models: the weighted mean of their unit vectors, so 350° and 10° blend to
 * north, not south. When they cancel out (opposite and equal weights) the higher-weighted model's own value is kept.
 */
export function blendDirection(pair: ModelPair<number>, weight: number): number | null {
  if (pair.icon === null) return pair.ecmwf
  if (pair.ecmwf === null) return pair.icon
  const rad = Math.PI / 180
  const x = weight * Math.sin(pair.icon * rad) + (1 - weight) * Math.sin(pair.ecmwf * rad)
  const y = weight * Math.cos(pair.icon * rad) + (1 - weight) * Math.cos(pair.ecmwf * rad)
  if (Math.hypot(x, y) < 1e-6) return weight >= 0.5 ? pair.icon : pair.ecmwf
  return Math.round(((Math.atan2(x, y) / rad) + 360) % 360)
}

/**
 * Rain needs a cloud to fall from. A model whose own sky is mostly clear (total cover under half) and whose own rate is
 * only light drizzle has no deck to drizzle from: at the place, more of its sky is clear than cloudy, and the rate is
 * too small to be a passing shower's. Its wet code then says nothing about the place and gives way to the dry sky code
 * of its own cover.
 *
 * Both limits were scored against IMS gauges (research/verification/rain_rules_score.py, results/rain_rules.md):
 * - 50 %: "more clear than cloudy". The 29 Nov 2026 case at Shadmot Mehola had drizzle codes at 9–42 % cover. The
 *   grid search kept it: every station fold chose 50 %.
 * - 0.5 mm/h: below it, ECMWF's Open-Meteo code is 51 (light drizzle). Open-Meteo rounds to 0.1 mm, so 0.1–0.4 mm/h
 *   under a thin sky gives way; anything from 0.5 mm/h keeps its code whatever the cover. First set at 0.3 (the top of
 *   "light drizzle" in the usual classes); 0.5 scored better on the held-out year at stations the choice did not see
 *   (label ETS +0.014, 95 % +0.010 … +0.018, days resampled), at the cost of about 9 % more missed rain hours.
 * Showers and thunder (80+) keep their codes: convective rain falls from single clouds under a mostly clear sky.
 * Unknown cover or rate keeps the code (the old behaviour).
 */
export const THIN_SKY_COVER = 50
export const LIGHT_DRIZZLE_MM_H = 0.5

const isSteadyWet = (code: number) => code >= 51 && code < 80

/** A model's code once checked against its own cover and rate (`THIN_SKY_COVER`, `LIGHT_DRIZZLE_MM_H`). */
export function supportedCode(code: number | null, cover: number | null | undefined, rate: number | null | undefined): number | null {
  if (code === null || !isSteadyWet(code) || cover == null || rate == null) return code
  if (cover >= THIN_SKY_COVER || rate >= LIGHT_DRIZZLE_MM_H) return code
  return cover < 20 ? 0 : cover < 30 ? 1 : 2
}

/** Each model's own cover (%) and rate (mm/h) for the same period as its code. */
export interface CodeSupport { cover: ModelPair<number>; rate: ModelPair<number> }

export function blendWeatherCode(
  code: ModelPair<number>, precipProb: ModelPair<number>, weight: number, support?: CodeSupport,
): number | null {
  if (support) {
    code = {
      icon: supportedCode(code.icon, support.cover.icon, support.rate.icon),
      ecmwf: supportedCode(code.ecmwf, support.cover.ecmwf, support.rate.ecmwf),
    }
  }
  const iconWet = code.icon !== null && code.icon >= 51 && (precipProb.icon ?? -1) >= 40
  const ecmwfWet = code.ecmwf !== null && code.ecmwf >= 51 && (precipProb.ecmwf ?? -1) >= 40
  if (iconWet || ecmwfWet) {
    return weight >= 0.5 ? (iconWet ? code.icon : code.ecmwf) : (ecmwfWet ? code.ecmwf : code.icon)
  }
  return weight >= 0.5 ? (code.icon ?? code.ecmwf) : (code.ecmwf ?? code.icon)
}

/**
 * A model's day code no wetter than its own hours allow: a steady wet day code (51–79) whose every hour of that date
 * fails `supportedCode` takes the most severe of those checked hourly codes instead (Open-Meteo's day code is the
 * day's most severe hourly code). `ceiling` null (no hours of that date) keeps the code.
 */
export function cappedDayCode(code: number | null, ceiling: number | null | undefined): number | null {
  if (code === null || ceiling == null || !isSteadyWet(code) || ceiling >= 51) return code
  return ceiling
}

export function roundTemperature(value: number): number {
  return Math.round(value * 10) / 10
}
