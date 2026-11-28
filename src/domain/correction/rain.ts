/**
 * The hourly chance of rain the app shows, calibrated against IMS rain gauges (research/verification/rain_calibration.py).
 * Open-Meteo's blended hourly precipitation_probability was overconfident in Israel: hours shown at 50–60 % rained 30 % of
 * the time, 90–100 % rained 67 %. Held out (later year, unseen stations), the seasonal table below raised the Brier skill
 * from 0.16 to 0.37, in every season and region. Verified for today only: Open-Meteo keeps no older runs of the probability.
 *
 * Only the number shown for each hour is calibrated. Window decisions (umbrella, "rain possible") read the maximum
 * over a window's hours of the uncalibrated value, which is already a fair chance for the window (daily skill 0.65);
 * the calibrated per-hour chances would understate it.
 */
import { RAIN_CHANCE } from './rainTables'
import { seasonWeightsAt } from './table'

function at(table: readonly number[], p: number): number {
  const x = Math.min(100, Math.max(0, p))
  const i = Math.floor(x)
  return i >= 100 ? table[100] : table[i] + (table[i + 1] - table[i]) * (x - i)
}

/** Calibrated chance of rain in the hour (%), from the blended probability `prob` (%) of the hour valid at `time`. */
export function hourlyRainChance(prob: number, time: string): number {
  const w = seasonWeightsAt(time)
  const value = w.reduce((sum, weight, s) => sum + weight * at(RAIN_CHANCE[s], prob), 0)
  return Math.round(value)
}
