import type { Place } from '../config/place'
import { rollForward } from '../domain/now'
import type { Forecast, LocalTime } from '../domain/types'
import { composeSummary } from '../text/compose'
import { isolateText, tempText } from '../text/isolate'
import { wearTip } from '../text/wear'

export interface MorningNote { title: string; body: string }

/** A shared copy kept through an outage can be old: past this, the note says it has no forecast rather than an old one. */
const MAX_AGE_MS = 18 * 3600_000

export const NO_FORECAST: MorningNote = { title: 'בוקר טוב', body: 'התחזית לא נטענה הפעם. לחיצה תפתח את שמיים.' }

/** The notification's words: the app's own sentences and what to wear, under the place and the day's range. */
export function morningNote(place: Place, forecast: Forecast, now: LocalTime, at: number): MorningNote {
  if (at - forecast.fetchedAt > MAX_AGE_MS) return NO_FORECAST
  const f = rollForward(forecast, now)
  const today = f.days.find((d) => d.date === now.slice(0, 10))
  const sentences = composeSummary(f, now)
  if (!today || !sentences.length) return NO_FORECAST
  const wear = wearTip(f, now)
  return {
    title: `${place.nameHe}: ${tempText(today.tempMin)} עד ${tempText(today.tempMax)}`,
    body: [sentences.join(' '), wear?.when === 'היום' ? isolateText(wear.text) : null].filter(Boolean).join('\n'),
  }
}
