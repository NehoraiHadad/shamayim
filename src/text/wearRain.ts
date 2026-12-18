import { THRESHOLDS as T } from '../config/thresholds'
import { rainHourStart, rainStartAt } from '../domain/rainHour'
import { clockOf, hourOf } from '../domain/time'
import type { HourPoint, LocalTime } from '../domain/types'
import { chanceReader, precipKindOf, type WindowFacts } from './facts'
import { ltr } from './isolate'
import { dayPartOf, DURING } from './phrases'
import type { Garment } from './wear'

export interface RainGear {
  text: string
  garment: Garment | null
}

/**
 * "בצהריים", "בבוקר ובערב", or the whole day when it spans more parts than are worth listing. A rain row covers the hour
 * that ends at its stamp, so it is named by the part of the day that hour begins in.
 */
function partsOf(hours: HourPoint[]): string {
  const parts = [...new Set(hours.map((h) => DURING[dayPartOf(hourOf(rainHourStart(h.time)))]))]
  return parts.length > 2 ? 'לאורך היום' : parts.join(' ו')
}

/** What to take for the rain or snow of a window, and when it comes. `hasCoat`: the layers already name a coat. */
export function rainGear(facts: WindowFacts, hasCoat: boolean, now?: LocalTime): RainGear | null {
  if (facts.rainProb < T.rain.possible) return null
  const likely = facts.rainProb >= T.rain.likely
  const floor = likely ? T.rain.startHour : T.rain.possible
  // Only the rain still to come: a row that ended before the window began has already fallen.
  const chance = chanceReader(facts.rainHours)
  const hours = facts.rainHours.filter((h) => chance(h) >= floor)
  const when = partsOf(hours)
  if (precipKindOf(hours) === 'snow') {
    const snow = `${likely ? 'צפוי' : 'ייתכן'} שלג ${when}`
    return hasCoat
      ? { text: `${snow}, כדאי נעליים אטומות.`, garment: null }
      : { text: `${snow}, קחו מעיל ונעליים אטומות.`, garment: 'coat' }
  }
  const start = hours[0] && now ? rainStartAt(hours[0].time, now) : null
  const rainWhen = now && start && start > now ? `בסביבות ${ltr(clockOf(start))}` : when
  return likely
    ? { text: `צפוי גשם ${rainWhen}, קחו מטרייה.`, garment: 'umbrella' }
    : { text: `ייתכן גשם ${rainWhen}, כדאי מעיל גשם קל בתיק.`, garment: 'rainJacket' }
}
