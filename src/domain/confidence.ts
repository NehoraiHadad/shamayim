import { THRESHOLDS } from '../config/thresholds'
import { HIGH_RES_DAYS } from './blend'
import type { Confidence, DayPoint } from './types'

export function confidenceFor(
  spread: { tempMax: number; precipProb: number }, dayOffset: number,
): Confidence {
  const c = THRESHOLDS.confidence
  if (spread.tempMax > c.tempMaxLow || spread.precipProb >= c.precipProbLow || dayOffset >= HIGH_RES_DAYS) return 'low'
  if (spread.tempMax > c.tempMaxMedium || spread.precipProb >= c.precipProbMedium) return 'medium'
  return 'high'
}

/**
 * The confidence a day can honestly show. It reads the two models' agreement, so with one model (the backup source,
 * docs/plans/forecast-fallback.md) only the horizon's 'low' is left and anything nearer is not known: null hides it.
 */
export function shownConfidence(day: Pick<DayPoint, 'confidence' | 'lowConfidence'>, models: readonly string[]): Confidence | null {
  if (models.length < 2) return day.lowConfidence ? 'low' : null
  return day.confidence ?? (day.lowConfidence ? 'low' : 'high')
}
