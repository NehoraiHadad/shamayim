/** Wall-clock time in an IANA time zone, as Open-Meteo writes it ("YYYY-MM-DDTHH:MM"), from Intl (no tz database here). */

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
    formatters.set(timeZone, f)
  }
  return f
}

/** Whether Intl knows the zone (the route's validator only checks its form). */
export function isTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone)
    return true
  } catch {
    return false
  }
}

/** "YYYY-MM-DDTHH:MM" in `timeZone` for an instant (epoch ms). */
export function localStamp(ms: number, timeZone: string): string {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(new Date(ms)).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

/** The zone's offset from UTC at an instant, in seconds (Israel: 7200 in winter, 10800 in summer). */
export function offsetSeconds(ms: number, timeZone: string): number {
  const wall = Date.parse(`${localStamp(ms, timeZone)}:00Z`)
  return Math.round((wall - Math.floor(ms / 60_000) * 60_000) / 1000)
}

/** The instant (epoch ms) of a wall-clock stamp in `timeZone`; in a DST gap or overlap, the earlier reading. */
export function utcOf(stamp: string, timeZone: string): number {
  const wall = Date.parse(`${stamp.length === 10 ? `${stamp}T00:00` : stamp.slice(0, 16)}:00Z`)
  let guess = wall - offsetSeconds(wall, timeZone) * 1000
  guess = wall - offsetSeconds(guess, timeZone) * 1000
  return guess
}

/** "GMT+2" style, as Open-Meteo's `timezone_abbreviation` for a fixed offset. */
export function offsetName(seconds: number): string {
  if (seconds === 0) return 'GMT'
  const h = Math.trunc(Math.abs(seconds) / 3600), m = Math.round((Math.abs(seconds) % 3600) / 60)
  return `GMT${seconds < 0 ? '-' : '+'}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`
}

/** The next calendar date ("YYYY-MM-DD"). */
export function nextDate(date: string, days = 1): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}
