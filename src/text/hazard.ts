import { THRESHOLDS as T } from '../config/thresholds'
import { radarRainWeight } from '../domain/observedRain'
import { bandWord } from '../domain/rainVerdict'
import { hourOf } from '../domain/time'
import type { Forecast, LocalTime } from '../domain/types'
import { dustHazard, dustLevel } from './airQuality'
import { windowFacts, type WindowFacts } from './facts'
import { afterMinutes, nowcastOf } from './nowcast'
import { dayPartOf, FROM, mm, nowcastPhrase, type DayPart } from './phrases'

/** When rain starts later in the part of the day it already is, "בלילה" reads as if the night were still ahead. */
const LATER: Partial<Record<DayPart, string>> = { evening: 'בהמשך הערב', night: 'בהמשך הלילה' }

/** Snow's millimetres are its melted water, not a depth anyone reads, so only rain quotes an amount. */
const amountOf = (w: WindowFacts) => w.precipKind === 'rain' && w.rainMm >= T.rain.quoteMm ? `, כ־${mm(w.rainMm)}` : ''
/**
 * Floods come from the rain that falls as rain. Thunder alone does not make a flood day (winter showers on the coast and
 * in the north carry thunder codes often); with thunder the cell's rain is the more local and intense, so the bar drops
 * from the flood amount to the heavy-rain amount (a gauge's 10 mm).
 */
const floodOf = (w: WindowFacts) =>
  w.liquidMm >= T.rain.floodMm || (w.thunder && w.liquidMm >= T.rain.heavyMm) ? '. חשש לשיטפונות בנחלים' : ''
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
    // From the whole forecast: the window's last rain row (the hour that ends just after its last instant) is in no `w.hours`.
    const later = { ...f, hours: f.hours.filter((h) => h.time >= from) }
    return { ...windowFacts(later, from, afterMinutes(w.hours.at(-1)?.time ?? from, 60)), pm10Max: w.pm10Max, pm10Mean24: w.pm10Mean24 }
  }
  function hazard(w: WindowFacts, when: string): string | null {
    // Heavy dust (a 24-hour mean at the alarm value) stands over rain; the line for the sensitive gives way to rain.
    const dust = dustHazard(w.pm10Mean24, when)
    if (dust && dustLevel(w.pm10Mean24!) === 'alarm') return dust
    w = afterStop(w)
    if (w.rainProb < T.rain.possible) return dust
    const amount = amountOf(w), flood = floodOf(w)
    if (change?.kind === 'start' && imminent(w, now)) {
      lead = `${nowcastPhrase(change, w.precipKind === 'snow').slice(0, -1)}${amount}${flood}.`
      return null
    }
    const part = dayPartOf(hourOf(w.rainStart!))
    const start = imminent(w, now) ? 'בשעות הקרובות' : part === dayPartOf(hourOf(now)) && LATER[part] ? LATER[part] : FROM[part]
    const again = change?.kind === 'stop' ? ' שוב' : ''
    const heavy = w.rainProb >= T.rain.heavy && w.rainMm >= T.rain.heavyMm
    const likely = w.rainProb >= T.rain.likely
    if (w.precipKind === 'snow') return `${heavy ? 'שלג כבד' : likely ? 'צפוי שלג' : 'ייתכן שלג'}${again} ${start}.`
    if (w.precipKind === 'mixed') return `${likely ? 'צפוי' : 'ייתכן'} גשם מעורב בשלג${again} ${start}${flood}.`
    if (heavy) return `גשם משמעותי${again} ${start}${amount}${flood}.`
    if (likely) return `צפוי גשם${again} ${start}${amount}${flood}.`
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
