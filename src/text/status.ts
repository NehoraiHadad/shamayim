import { ltr } from './isolate'

const clock = new Intl.DateTimeFormat('he-IL', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Jerusalem',
})
const date = new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeZone: 'Asia/Jerusalem' })
const dayMonth = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem' })

function updatedAt(fetchedAt: number, now: number): string {
  const time = ltr(clock.format(fetchedAt))
  return date.format(fetchedAt) === date.format(now) ? time : `${time} ב־${ltr(dayMonth.format(fetchedAt))}`
}

export interface PillText {
  /** Short visible text. */
  text: string
  /** Full sentence for screen readers. */
  spoken: string
  /** The data is old enough that the pill should stand out (it then takes the warning tint). */
  warn?: true
}

/** Under this age the pill is just the refresh icon: fresh data needs no caption. */
export const QUIET_MINUTES = 30

/**
 * From this age a forecast that did update is still worth a warning: the Worker can serve a copy up to 48 h old while
 * Open-Meteo is down (`X-Cache: STALE`), and a clock time alone ("נכון ל־04:10") is easy to read past.
 */
export const OLD_HOURS = 3

/** What kept the data from updating: no connection, or the service (busy, or its request limit for this network). */
export type UpdateProblem = 'offline' | 'service' | null

/** The short note for a forecast from the backup source (docs/plans/forecast-fallback.md). */
export const FALLBACK_NOTE = 'מקור חלופי'
const FALLBACK_SPOKEN = 'השירות הרגיל לא זמין כרגע, והתחזית ממקור חלופי, MET Norway.'

function hoursAgo(hours: number): string {
  if (hours === 1) return 'לפני שעה'
  if (hours === 2) return 'לפני שעתיים'
  return `לפני ${ltr(String(hours))} שעות`
}

/** Freshness wording for the update pill (SPEC §6). Empty `text` while fresh; `spoken` always says the age. */
export function freshnessText(fetchedAt: number, problem: UpdateProblem, now = Date.now(), fallback = false): PillText {
  const age = ageText(fetchedAt, problem, now)
  if (!fallback || problem) return age
  // The backup source is calm news, not a fault: named even while fresh, and only tinted when it is also old.
  return {
    ...age,
    // "MET Norway" stays in the spoken line and the footer: on a phone the pill would squeeze the place's name.
    text: age.text ? `${FALLBACK_NOTE} · ${age.text}` : FALLBACK_NOTE,
    spoken: `${FALLBACK_SPOKEN} ${age.spoken}`,
  }
}

function ageText(fetchedAt: number, problem: UpdateProblem, now: number): PillText {
  const min = Math.max(0, Math.round((now - fetchedAt) / 60000))
  if (problem || min >= 60) {
    const at = updatedAt(fetchedAt, now)
    if (problem === 'offline') return { text: `אין חיבור · ${at}`, spoken: `אין חיבור. התחזית נכונה לשעה ${at}` }
    if (problem === 'service') return { text: `לא עודכן · ${at}`, spoken: `התחזית לא עודכנה. היא נכונה לשעה ${at}` }
    const hours = Math.floor(min / 60)
    if (hours >= 24) return { text: `עודכן ב־${at}`, spoken: `התחזית לא עודכנה יותר מיממה. היא נכונה לשעה ${at}`, warn: true }
    if (hours >= OLD_HOURS) return { text: `עודכן ${hoursAgo(hours)}`, spoken: `התחזית עודכנה ${hoursAgo(hours)}. היא נכונה לשעה ${at}`, warn: true }
    return { text: `נכון ל־${at}`, spoken: `התחזית נכונה לשעה ${at}` }
  }
  if (min < 1) return { text: '', spoken: 'עודכן עכשיו' }
  if (min === 1) return { text: '', spoken: 'עודכן לפני דקה' }
  if (min === 2) return { text: '', spoken: 'עודכן לפני שתי דקות' }
  const count = ltr(String(min))
  if (min < QUIET_MINUTES) return { text: '', spoken: `עודכן לפני ${count} דקות` }
  return { text: `לפני ${count} דק׳`, spoken: `עודכן לפני ${count} דקות` }
}

/** One-shot live-region sentence when connectivity/service status changes; null when unchanged. */
export function problemAnnouncement(prev: UpdateProblem, next: UpdateProblem, fetchedAt: number | null, now = Date.now()): string | null {
  if (prev === next) return null
  const at = fetchedAt !== null ? updatedAt(fetchedAt, now) : null
  if (next === 'offline') return at ? `אין חיבור. מוצגת התחזית מ־${at}.` : 'אין חיבור.'
  if (next === 'service') return at ? `התחזית לא עודכנה. מוצגת התחזית מ־${at}.` : 'התחזית לא עודכנה.'
  return prev === 'offline' ? 'החיבור חזר.' : null
}
