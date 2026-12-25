import type { Place } from '../config/place'
import { isMorningTime, type MorningTime } from './contract'

/** What the device keeps for its morning summary; in the Cache API, which the page and the service worker both reach. */
export interface MorningPrefs { place: Place; at: MorningTime }

const CACHE = 'morning-summary'
const KEY = '/__morning/prefs'

export async function readPrefs(): Promise<MorningPrefs | null> {
  try {
    const hit = await (await caches.open(CACHE)).match(KEY)
    const value = hit ? await hit.json() as Partial<MorningPrefs> : null
    const p = value?.place
    return p && typeof p.lat === 'number' && typeof p.lon === 'number' && typeof p.nameHe === 'string' && isMorningTime(value?.at)
      ? value as MorningPrefs : null
  } catch {
    return null
  }
}

export async function writePrefs(prefs: MorningPrefs): Promise<void> {
  await (await caches.open(CACHE)).put(KEY, new Response(JSON.stringify(prefs), { headers: { 'Content-Type': 'application/json' } }))
}

export async function clearPrefs(): Promise<void> {
  await caches.delete(CACHE).catch(() => false)
}
