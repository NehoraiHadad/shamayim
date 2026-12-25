import { FRESH_MS } from './cache'

/**
 * The forecast's requests, sent by the page itself (the inline script in `index.html`) before the app's script has
 * loaded and run: on a slow phone that is a second or two earlier, and the answers (a few kB) arrive beside the script.
 *
 * - A first visit asks for the default place at the addresses written in `index.html` (`earlyRequests.test.ts` holds them
 *   to the app's own).
 * - Later visits ask what the last forecast of the chosen place asked, kept here, once that forecast is no longer fresh
 *   (`useForecast` asks nothing before that).
 *
 * The app takes an answer by its exact address, once (`earlyFetch`); an address it does not ask for is left alone.
 */
export interface EarlyRequest { reply: Promise<Response>; abort: AbortController }
declare global {
  interface Window { __early?: Record<string, EarlyRequest | undefined> }
}

export const EARLY_KEY = 'shamayim:early:v1'
export interface EarlyPlan { place: string; after: number; urls: string[] }

let asked: string[] = []

/** `fetch`, or the answer the page already asked for at this address; `once`: not to be asked again at the next open. */
export function earlyFetch(url: string, init: { signal: AbortSignal }, { once = false } = {}): Promise<Response> {
  if (!once && !asked.includes(url)) asked.push(url)
  const early = typeof window === 'undefined' ? undefined : window.__early?.[url]
  if (!early || init.signal.aborted) return fetch(url, init)
  delete window.__early![url]
  const abort = () => early.abort.abort(init.signal.reason)
  init.signal.addEventListener('abort', abort, { once: true })
  // A request that failed on its way is sent again as the app's own.
  return early.reply.catch((err: unknown) => { if (init.signal.aborted) throw err; return fetch(url, init) })
}

/** A new forecast is being asked for: its addresses are the ones to keep. */
export const beginEarly = () => { asked = [] }

/** Keeps the addresses the place's forecast was asked at, for the next open. */
export function keepEarly(place: string, fetchedAt: number): void {
  try {
    localStorage.setItem(EARLY_KEY, JSON.stringify({ place, after: fetchedAt + FRESH_MS, urls: asked } satisfies EarlyPlan))
  } catch { /* Storage may be blocked or full: the app asks for itself. */ }
}
