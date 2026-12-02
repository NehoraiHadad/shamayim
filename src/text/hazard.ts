import { THRESHOLDS as T } from '../config/thresholds'
import { radarRainWeight } from '../domain/observedRain'
import { bandWord } from '../domain/rainVerdict'
import { hourOf } from '../domain/time'
import type { Forecast, LocalTime } from '../domain/types'
import { windowFacts, type WindowFacts } from './facts'
import { afterMinutes, nowcastOf } from './nowcast'
import { dayPartOf, FROM, mm, nowcastPhrase, type DayPart } from './phrases'

/** When rain starts later in the part of the day it already is, "בלילה" reads as if the night were still ahead. */
const LATER: Partial<Record<DayPart, string>> = { evening: 'בהמשך הערב', night: 'בהמשך הלילה' }

const amountOf = (w: WindowFacts) => w.rainMm >= T.rain.quoteMm ? `, כ־${mm(w.rainMm)}` : ''
const floodOf = (w: WindowFacts) => w.thunder || w.rainMm >= T.rain.floodMm ? '. חשש לשיטפונות בנחלים' : ''
const imminent = (w: WindowFacts, now: LocalTime) => !w.rainStart || w.rainStart <= afterMinutes(now, 60)

/** Rain the radar sees now (`f.radarRain`), said as seen: "יורד עכשיו גשם חזק." */
function observedLead(f: Forecast, now: LocalTime): string | null {
  const r = f.radarRain
  if (!r || radarRainWeight(r, now) < 0.5) return null
  return `יורד עכשיו ${r.snow ? 'שלג' : bandWord(r.band)}.`
}

export function rainContext(f: Forecast, now: LocalTime) {
  const observed = observedLead(f, now)
  // Rain seen now stands over the model's 15-minute start or stop.
  const change = observed ? null : nowcastOf(f.nowcast, now)
  let lead = observed ?? (change ? nowcastPhrase(change) : null)
  function afterStop(w: WindowFacts): WindowFacts {
    if (change?.kind !== 'stop') return w
    const from = afterMinutes(now, change.minutes + 60)
    const later = { ...f, hours: w.hours.filter((h) => h.time >= from) }
    return { ...windowFacts(later, from, afterMinutes(w.hours.at(-1)?.time ?? from, 60)), pm10Max: w.pm10Max }
  }
  function hazard(w: WindowFacts, when: string): string | null {
    if (w.pm10Max !== null && w.pm10Max >= T.dust.heavy) return `אובך כבד ${when}, עדיף למעט בפעילות בחוץ.`
    w = afterStop(w)
    if (w.rainProb < T.rain.possible) return null
    const amount = amountOf(w), flood = floodOf(w)
    if (change?.kind === 'start' && imminent(w, now)) {
      lead = `${nowcastPhrase(change).slice(0, -1)}${amount}${flood}.`
      return null
    }
    const part = dayPartOf(hourOf(w.rainStart!))
    const start = imminent(w, now) ? 'בשעות הקרובות' : part === dayPartOf(hourOf(now)) && LATER[part] ? LATER[part] : FROM[part]
    const again = change?.kind === 'stop' ? ' שוב' : ''
    if (w.rainProb >= T.rain.heavy && w.rainMm >= T.rain.heavyMm) return `גשם משמעותי${again} ${start}${amount}${flood}.`
    if (w.rainProb >= T.rain.likely) return `צפוי גשם${again} ${start}${amount}${flood}.`
    return `ייתכן גשם מקומי${again} ${start}${flood}.`
  }
  return { hazard, afterStop, change, get lead() { return lead } }
}

/** Preserve existing sentence groups while keeping the complete summary within three sentences. */
export function limitSentences(groups: string[]): string[] {
  let left = 3
  return groups.flatMap((group) => {
    const parts = group.split(/(?<=\.)\s+/).slice(0, left)
    left -= parts.length
    return parts.length ? [parts.join(' ')] : []
  })
}
