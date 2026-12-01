/**
 * Sunrise, sunset and the sun's elevation from NOAA's solar calculator (the spreadsheet's equations: Meeus, low
 * precision, about a minute), for the MET Norway fallback, which gives neither.
 */

const RAD = Math.PI / 180
const DAY_MS = 86_400_000
/** The sun's upper limb on a sea-level horizon, with standard refraction. */
const RISE_ZENITH = 90.833

interface Solar { declination: number; eqTimeMin: number }

function solar(ms: number): Solar {
  const jc = (ms / DAY_MS + 2440587.5 - 2451545) / 36525
  const l0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360
  const m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
  const c = Math.sin(m * RAD) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
    + Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * jc) + Math.sin(3 * m * RAD) * 0.000289
  const omega = 125.04 - 1934.136 * jc
  const appLong = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD)
  const meanObliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60
  const obliq = meanObliq + 0.00256 * Math.cos(omega * RAD)
  const declination = Math.asin(Math.sin(obliq * RAD) * Math.sin(appLong * RAD)) / RAD
  const y = Math.tan((obliq / 2) * RAD) ** 2
  const eqTimeMin = 4 / RAD * (y * Math.sin(2 * l0 * RAD) - 2 * e * Math.sin(m * RAD)
    + 4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD) - 0.5 * y * y * Math.sin(4 * l0 * RAD)
    - 1.25 * e * e * Math.sin(2 * m * RAD))
  return { declination, eqTimeMin }
}

/** The sun's elevation above the horizon (degrees, no refraction) at an instant. */
export function sunElevation(ms: number, lat: number, lon: number): number {
  const { declination, eqTimeMin } = solar(ms)
  const minutes = ((ms % DAY_MS) + DAY_MS) % DAY_MS / 60_000
  const hourAngle = ((minutes + eqTimeMin + 4 * lon) / 4) - 180
  const cosZenith = Math.sin(lat * RAD) * Math.sin(declination * RAD)
    + Math.cos(lat * RAD) * Math.cos(declination * RAD) * Math.cos(hourAngle * RAD)
  return 90 - Math.acos(Math.max(-1, Math.min(1, cosZenith))) / RAD
}

/** The sun is up: its upper limb above a sea-level horizon (Open-Meteo's `is_day` follows sunrise and sunset). */
export function isDaylight(ms: number, lat: number, lon: number): boolean {
  return sunElevation(ms, lat, lon) > 90 - RISE_ZENITH
}

/** Sunrise or sunset (epoch ms) on the calendar date that starts at `base` (UTC midnight); null when it does not happen. */
function crossing(base: number, lat: number, lon: number, rising: boolean): number | null {
  let at = base + (720 - 4 * lon) * 60_000
  for (let i = 0; i < 2; i++) {
    const { declination, eqTimeMin } = solar(at)
    const cosHa = Math.cos(RISE_ZENITH * RAD) / (Math.cos(lat * RAD) * Math.cos(declination * RAD))
      - Math.tan(lat * RAD) * Math.tan(declination * RAD)
    if (cosHa < -1 || cosHa > 1) return null
    const ha = Math.acos(cosHa) / RAD
    at = base + (720 - 4 * lon - eqTimeMin + (rising ? -4 : 4) * ha) * 60_000
  }
  return at
}

/**
 * Sunrise and sunset (epoch ms) of a calendar date ("YYYY-MM-DD") at a place, on that date's solar day there (right
 * wherever the zone roughly follows the longitude); null when the sun does not rise or set (polar day or night).
 */
export function sunTimes(date: string, lat: number, lon: number): { rise: number | null; set: number | null } {
  const base = Date.parse(`${date}T00:00:00Z`)
  return { rise: crossing(base, lat, lon, true), set: crossing(base, lat, lon, false) }
}
