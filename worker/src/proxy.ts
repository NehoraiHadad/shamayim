import { backupName, keepBackup, type Backup } from './backup'
import type { Route } from './routes'
import { readStored, writeStored, type SharedCache, type Stored } from './store'

export interface ProxyDeps {
  cache: SharedCache
  fetch: typeof fetch
  now: () => number
  waitUntil: (promise: Promise<unknown>) => void
  timeoutMs: number
  /** The durable copy behind the Cache API (routes with `backupMs`); absent in tests that do not use it. */
  backup?: Backup
}

/** HIT: shared copy younger than the route's fresh time. MISS: just fetched. STALE: older copy served on error. */
export type CacheStatus = 'HIT' | 'MISS' | 'STALE'

/** One upstream request per key at a time within this isolate; concurrent misses wait for the same answer. */
const inflight = new Map<string, Promise<Stored>>()

class InvalidUpstream extends Error {}

/** The cache key: route path + canonical query, on the Worker's own origin (Cache API keys must be URLs). */
export function cacheKey(origin: string, path: string, query: string): string {
  return `${origin}${path}?${query}`
}

/** Open-Meteo's refusal, `{"error":true,"reason":…}` in either key order; a forecast starts with `{"latitude"`. */
export function isErrorBody(body: string): boolean {
  return /"error"\s*:\s*true/.test(body.slice(0, 200))
}

async function fetchUpstream(route: Route, query: string, deps: ProxyDeps): Promise<Stored> {
  const res = await deps.fetch(`${route.upstream}?${route.upstreamQuery?.(query) ?? query}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'shamayim-weather-worker' },
    signal: AbortSignal.timeout(deps.timeoutMs),
  })
  let body = await res.text()
  // Open-Meteo has been seen to answer an overload with 200 and its error body (research 2026-12-01): read that as
  // the 503 it is, so it is neither cached nor written over the durable backup.
  const status = res.status === 200 && isErrorBody(body) ? 503 : res.status
  if (status === 200 && route.transform) {
    try { body = route.transform(body) } catch { throw new InvalidUpstream() }
  }
  return {
    status,
    body,
    contentType: res.headers.get('Content-Type') ?? 'application/json',
    fetchedAt: deps.now(),
  }
}

/** Runs the upstream fetch once per key; the caller that started it (`leader`) stores the result. */
async function coalesced(key: string, run: () => Promise<Stored>): Promise<{ stored: Stored; leader: boolean }> {
  const pending = inflight.get(key)
  if (pending) return { stored: await pending, leader: false }
  const task = run().finally(() => inflight.delete(key))
  inflight.set(key, task)
  return { stored: await task, leader: true }
}

function respond(stored: Stored, status: CacheStatus, maxAgeS: number, staleReason?: string): Response {
  const headers: Record<string, string> = {
    'Content-Type': stored.contentType,
    'X-Fetched-At': String(stored.fetchedAt),
    'X-Cache': status,
    'Cache-Control': maxAgeS > 0 ? `public, max-age=${maxAgeS}` : 'no-store',
  }
  if (staleReason) headers['X-Stale-Reason'] = staleReason
  return new Response(stored.body, { status: stored.status, headers })
}

function errorJson(status: number, reason: string): Response {
  return new Response(JSON.stringify({ error: true, reason }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

/** A refusal or outage that a cached copy should cover (429 = Open-Meteo's limit, 5xx = their trouble). */
const isUpstreamFailure = (status: number) => status === 429 || status >= 500

/** The durable copy for a failed request, if the route keeps one and it is young enough; never throws. */
async function fromBackup(route: Route, query: string, deps: ProxyDeps): Promise<Stored | null> {
  if (!deps.backup || !route.backupMs) return null
  try {
    const stored = await deps.backup.get(await backupName(route.name, query))
    return stored && deps.now() - stored.fetchedAt <= route.backupMs ? stored : null
  } catch (err) {
    console.warn('[backup] read failed', err)
    return null
  }
}

/**
 * Shared cache → upstream (coalesced) → stale copy on failure (the Cache API's, then the durable backup's) → upstream
 * refusal passed through unchanged.
 */
export async function proxy(route: Route, query: string, key: string, deps: ProxyDeps): Promise<Response> {
  const age = (s: Stored) => deps.now() - s.fetchedAt
  const cached = await readStored(deps.cache, key, (s) => age(s) < route.freshMs)
  const usable = cached && age(cached) <= route.staleMs ? cached : null
  /** What a failure can still be answered with: the Cache API's copy, else the durable one (read only on failure). */
  const fallback = async () => usable ?? await fromBackup(route, query, deps)
  if (cached && age(cached) < route.freshMs) {
    return respond(cached, 'HIT', Math.floor((route.freshMs - age(cached)) / 1000))
  }

  let result: { stored: Stored; leader: boolean }
  try {
    result = await coalesced(key, () => fetchUpstream(route, query, deps))
  } catch (err) {
    if (err instanceof InvalidUpstream) {
      const old = await fallback()
      return old ? respond(old, 'STALE', 0, 'upstream data invalid') : errorJson(502, 'Upstream data invalid')
    }
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    const old = await fallback()
    if (old) return respond(old, 'STALE', 0, timedOut ? 'upstream timeout' : 'upstream unreachable')
    return timedOut ? errorJson(504, 'Upstream timeout') : errorJson(502, 'Upstream unreachable')
  }

  const { stored, leader } = result
  if (stored.status === 200) {
    if (leader) {
      deps.waitUntil(writeStored(deps.cache, key, stored, route.staleMs).catch(() => undefined))
      const backup = deps.backup
      if (backup && route.backupMs) {
        deps.waitUntil(backupName(route.name, query).then((name) => keepBackup(backup, name, stored))
          .catch((err) => console.warn('[backup] write failed', err)))
      }
    }
    return respond(stored, 'MISS', Math.floor(route.freshMs / 1000))
  }
  const old = isUpstreamFailure(stored.status) ? await fallback() : null
  if (old) return respond(old, 'STALE', 0, `upstream ${stored.status}`)
  // No copy to fall back on: the app needs Open-Meteo's own status and `reason` to explain the failure.
  return respond(stored, 'MISS', 0)
}
