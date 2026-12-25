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
  /** The answer of the route's `lastResort` (metno.ts) for a canonical query, or null; must never throw. */
  lastResort?: (query: string) => Promise<Response | null>
  /**
   * Local development only (`FORCE_FALLBACK` in `.dev.vars`, see index.ts): skip Open-Meteo, the Cache API and the
   * backup, and answer from the route's last resort straight away.
   */
  forceFallback?: boolean
}

/**
 * HIT: shared copy younger than the route's fresh time. MISS: just fetched. STALE: older copy served on error.
 * FALLBACK (set by metno.ts): another source's answer, when upstream failed and no copy was left.
 */
export type CacheStatus = 'HIT' | 'MISS' | 'STALE' | 'FALLBACK'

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

/** How long the second, unwatched try after a timeout may take: nobody waits for it, only the next request gains. */
const SLOW_RETRY_MS = 20_000

async function fetchUpstream(route: Route, query: string, deps: ProxyDeps, timeoutMs = route.timeoutMs ?? deps.timeoutMs): Promise<Stored> {
  const url = `${route.upstream}?${route.upstreamQuery?.(query) ?? query}`
  const init = {
    headers: { Accept: 'application/json', 'User-Agent': 'shamayim-weather-worker' },
    signal: AbortSignal.timeout(timeoutMs),
  }
  const res = route.upstreamFetch ? await route.upstreamFetch(url, (u) => deps.fetch(u, init)) : await deps.fetch(url, init)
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

/** Which layer answered a failed request (docs/plans/forecast-fallback.md step 3): one log line each, read in the dashboard. */
type FallbackLayer = 'stale' | 'backup' | 'metno' | 'none'

function logFallback(layer: FallbackLayer, route: Route): void {
  console.log(`[fallback] ${layer} /v1/${route.name}`)
}

/** The route's last resort, if it has one; null when it has none or it failed. */
async function lastResort(route: Route, query: string, deps: ProxyDeps): Promise<Response | null> {
  if (!route.lastResort || !deps.lastResort) return null
  try {
    return await deps.lastResort(query)
  } catch (err) {
    console.warn('[fallback] last resort threw', err)
    return null
  }
}

/**
 * Shared cache → upstream (coalesced) → on failure: a copy up to `preferCopyMs` old (Cache API, then the durable
 * backup), then the route's last resort (MET Norway for the forecast), then an older copy → the upstream refusal.
 */
export async function proxy(route: Route, query: string, key: string, deps: ProxyDeps): Promise<Response> {
  if (deps.forceFallback && route.lastResort) {
    const forced = await lastResort(route, query, deps)
    logFallback(forced ? 'metno' : 'none', route)
    return forced ?? errorJson(503, 'FORCE_FALLBACK is set and the fallback failed')
  }
  const age = (s: Stored) => deps.now() - s.fetchedAt
  const cached = await readStored(deps.cache, key, (s) => age(s) < route.freshMs)
  const usable = cached && age(cached) <= route.staleMs ? cached : null
  if (cached && age(cached) < route.freshMs) {
    return respond(cached, 'HIT', Math.floor((route.freshMs - age(cached)) / 1000))
  }
  /**
   * What a failure is answered with, read only on failure: the newest copy (the Cache API's, else the durable backup's)
   * while it is younger than the route's `preferCopyMs`; else the last resort (MET Norway); else that older copy;
   * `refusal` when none has anything.
   */
  const failKey = `${key}&failed=1`
  const onFailure = async (reason: string, refusal: () => Response, remember = true): Promise<Response> => {
    const copy = usable ?? await fromBackup(route, query, deps)
    const layer = copy === usable ? 'stale' : 'backup'
    if (copy && (route.preferCopyMs === undefined || age(copy) <= route.preferCopyMs)) {
      logFallback(layer, route)
      return respond(copy, 'STALE', 0, reason)
    }
    const other = await lastResort(route, query, deps)
    if (other) {
      logFallback('metno', route)
      return other
    }
    logFallback(copy ? layer : 'none', route)
    if (copy) return respond(copy, 'STALE', 0, reason)
    const res = refusal()
    if (route.failureMs && remember) {
      const failed: Stored = { status: res.status, body: await res.clone().text(),
        contentType: res.headers.get('Content-Type') ?? 'application/json', fetchedAt: deps.now() }
      deps.waitUntil(writeStored(deps.cache, failKey, failed, route.failureMs).catch(() => undefined))
    }
    return res
  }
  // A recent refusal with nothing to serve in its place: answered again without asking upstream (see `failureMs`).
  if (route.failureMs && !usable) {
    const failed = await readStored(deps.cache, failKey, (s) => age(s) < route.failureMs!)
    if (failed && age(failed) < route.failureMs) {
      return onFailure('recent upstream failure', () => respond(failed, 'MISS', 0), false)
    }
  }

  let result: { stored: Stored; leader: boolean }
  // The fetch and its writes run as one piece under waitUntil, so a slow upstream (normals) is kept even when the
  // client has given up and gone.
  const ask = (k: string, timeoutMs?: number) => coalesced(k, () => fetchUpstream(route, query, deps, timeoutMs)).then((r) => {
    if (r.stored.status === 200 && r.leader) {
      deps.waitUntil(writeStored(deps.cache, key, r.stored, route.staleMs).catch(() => undefined))
      const backup = deps.backup
      if (backup && route.backupMs) {
        deps.waitUntil(backupName(route.name, query).then((name) => keepBackup(backup, name, r.stored))
          .catch((err) => console.warn('[backup] write failed', err)))
      }
    }
    return r
  })
  const work = ask(key)
  deps.waitUntil(work.catch(() => undefined))
  try {
    result = await work
  } catch (err) {
    if (err instanceof InvalidUpstream) return onFailure('upstream data invalid', () => errorJson(502, 'Upstream data invalid'))
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    // A stall is usually over in seconds: one patient try behind this answer, so the app's next ask (`nextPollMs`, 20 s
    // later) finds a fresh copy instead of the same old one (production, 25 Dec 2026: a 22 h old forecast on one 4 s stall).
    if (timedOut && route.retrySlow) deps.waitUntil(ask(`${key}&slow=1`, SLOW_RETRY_MS).catch(() => undefined))
    return timedOut
      ? onFailure('upstream timeout', () => errorJson(504, 'Upstream timeout'))
      : onFailure('upstream unreachable', () => errorJson(502, 'Upstream unreachable'))
  }

  const { stored } = result
  if (stored.status === 200) {
    return respond(stored, 'MISS', Math.floor(route.freshMs / 1000))
  }
  // No copy to fall back on: the app needs Open-Meteo's own status and `reason` to explain the failure.
  if (!isUpstreamFailure(stored.status)) return respond(stored, 'MISS', 0)
  return onFailure(`upstream ${stored.status}`, () => respond(stored, 'MISS', 0))
}
