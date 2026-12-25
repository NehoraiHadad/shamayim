import type { Forecast } from '../domain/types'

const VERSION = 'v4'
export const FRESH_MS = 15 * 60 * 1000
export const STALE_MS = 12 * 60 * 60 * 1000

const key = (placeId: string) => `shamayim:${VERSION}:${placeId}`

/** localStorage may be unavailable (private mode, quota); every access is guarded. */
export function readCache(placeId: string): Forecast | null {
  try {
    const raw = localStorage.getItem(key(placeId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Forecast
    return parsed?.placeId === placeId && Array.isArray(parsed.days) ? parsed : null
  } catch {
    return null
  }
}

export function writeCache(forecast: Forecast): void {
  try {
    localStorage.setItem(key(forecast.placeId), JSON.stringify(forecast))
  } catch {
    // Storage full or blocked: the app still works without the cache.
  }
}

export type Freshness = 'fresh' | 'aging' | 'stale'

export function freshnessOf(forecast: Forecast, now = Date.now()): Freshness {
  const age = now - forecast.fetchedAt
  if (age < FRESH_MS) return 'fresh'
  if (age < STALE_MS) return 'aging'
  return 'stale'
}

/** Old data is asked for again soon, then slower: Open-Meteo's stalls pass within a minute, its outages do not. */
const RETRY_OLD_MS = [20_000, 60_000, 3 * 60_000]

/**
 * How long until the forecast on screen is asked for again. Fresh: when it stops being fresh. Old (the server answered
 * with its last good copy, or did not answer): after `attempt` tries, 20 s, 1 min, 3 min, then every 15 min.
 */
export function nextPollMs(fetchedAt: number | undefined, attempt: number, now = Date.now()): number {
  if (fetchedAt === undefined) return FRESH_MS
  const left = fetchedAt + FRESH_MS - now
  return left > 0 ? left : RETRY_OLD_MS[attempt] ?? FRESH_MS
}
