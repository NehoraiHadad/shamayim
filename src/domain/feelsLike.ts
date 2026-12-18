/**
 * The temperature the body feels, from the corrected air temperature, wind and humidity the app shows.
 *
 * Open-Meteo's `apparent_temperature` is Steadman's shade formula: it subtracts about 4 °C on any breezy mild day, so
 * the Hero said "מרגיש כמו 8°" at a sunny 12 °C noon in Jerusalem (live check, 18 Dec 2026), and it is ICON's raw
 * value, uncorrected. The two standard indices the public knows instead (as the US NWS and Environment Canada use them):
 * - wind chill (JAG/TI 2001) at 10 °C and below with wind over 4.8 km/h;
 * - the heat index (Rothfusz regression, with Steadman's simple form below 80 °F) from 27 °C with known humidity.
 * Between them the air is felt as it is.
 */

const WIND_CHILL_MAX_C = 10
const WIND_CHILL_MIN_KMH = 4.8
const HEAT_INDEX_MIN_C = 27

/** Wind chill, °C, from air °C and the 10 m wind in km/h. */
export function windChill(t: number, windKmh: number): number {
  const v = Math.pow(windKmh, 0.16)
  return 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * t * v
}

/** NWS heat index, °C, from air °C and relative humidity %. */
export function heatIndex(t: number, rh: number): number {
  const f = t * 9 / 5 + 32
  const simple = 0.5 * (f + 61 + (f - 68) * 1.2 + rh * 0.094)
  let hi = simple
  if ((simple + f) / 2 >= 80) {
    hi = -42.379 + 2.04901523 * f + 10.14333127 * rh - 0.22475541 * f * rh - 6.83783e-3 * f * f
      - 5.481717e-2 * rh * rh + 1.22874e-3 * f * f * rh + 8.5282e-4 * f * rh * rh - 1.99e-6 * f * f * rh * rh
    if (rh < 13 && f >= 80 && f <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(f - 95)) / 17)
    else if (rh > 85 && f >= 80 && f <= 87) hi += ((rh - 85) / 10) * ((87 - f) / 5)
  }
  return (hi - 32) * 5 / 9
}

const round1 = (v: number) => Math.round(v * 10) / 10

/** Feels-like °C: wind chill when cold and windy, heat index when hot, else the air temperature. */
export function feelsLike(t: number, windKmh: number, rh: number | null): number {
  if (t <= WIND_CHILL_MAX_C && windKmh > WIND_CHILL_MIN_KMH) return round1(Math.min(t, windChill(t, windKmh)))
  if (t >= HEAT_INDEX_MIN_C && rh !== null) return round1(Math.max(t, heatIndex(t, rh)))
  return t
}
