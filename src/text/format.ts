import { shortDate, weekdayHe } from '../domain/time'
import type { LocalDate } from '../domain/types'

/** Rounded temperature with a true minus sign (U+2212) and an optional degree mark. */
export function formatTemp(t: number, withDegree = true): string {
  const n = Math.round(t)
  const body = n < 0 ? `−${Math.abs(n)}` : String(n)
  return withDegree ? `${body}°` : body
}

/** "היום", "מחר", or the weekday name. */
export function dayName(date: LocalDate, today: LocalDate, tomorrow: LocalDate | undefined): string {
  if (date === today) return 'היום'
  if (date === tomorrow) return 'מחר'
  return weekdayHe(date).replace(/^יום\s+/, '')
}

export { shortDate }

/** Rain probability rounded to the nearest 10%. */
export function formatProb(p: number): string {
  return `${Math.round(p / 10) * 10}%`
}

/** UV index → Hebrew band (WHO scale). */
export function uvWord(uv: number): string {
  const n = Math.round(uv)
  return n <= 2 ? 'נמוכה' : n <= 5 ? 'בינונית' : n <= 7 ? 'גבוהה' : n <= 10 ? 'גבוהה מאוד' : 'קיצונית'
}

export const uvLabel = (uv: number): string => `${uvWord(uv)} (${Math.round(uv)})`
