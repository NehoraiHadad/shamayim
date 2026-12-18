import type { LocalTime } from './types'

// No value imports: e2e scripts load this file under plain Node (type-stripping only, no extensionless resolution).

/** Current wall-clock time in a timezone, formatted like Open-Meteo ("2026-11-16T14:05"). */
export function nowIn(timezone: string, at = new Date()): LocalTime {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/** Whether the events fall in the same local hour, on the same date. */
export function sameLocalHour(a: LocalTime, b: LocalTime): boolean {
  return a.slice(0, 13) === b.slice(0, 13)
}
