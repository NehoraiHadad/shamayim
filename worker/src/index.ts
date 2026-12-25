/**
 * Shamayim weather proxy: a shared, cached front for the three Open-Meteo endpoints the app uses, so the number of
 * requests to Open-Meteo follows the number of places rather than the number of users.
 */
import { checkOrigin, corsHeaders, parseOrigins, preflight } from './cors'
import { COMETS_PATH, cometsResponse, isCometRun, refreshComets } from './comets'
import { FORECAST_LOG_CRON, writeForecastLog } from './forecastLog'
import { GROUND_PATH, groundFor, type GroundDeps } from './ground'
import { IMS_KEY, imsFor, refreshImsForecast, type ImsRun } from './imsForecast'
import { LAND_NEAR_PATH, landNear } from './landNear'
import { liveFor, refreshLive, type LiveRun } from './live'
import { keptLow, lowFor } from './lowSoFar'
import { metnoForecast } from './metno'
import { publicPaths, publicRead } from './publicApi'
import { plain } from './plain'
import { cacheKey, proxy, type ProxyDeps } from './proxy'
import { ROUTES, routeFor } from './routes'
import { atHeight, snapNormalsQuery } from './normals'
import { SKY_AHEAD_PATH, skyAhead } from './skyAhead'
import { SKY_NOW_PATH, skyNow } from './skyNow'
import { r2Backup } from './backup'
import { MORNING_PATH, morning } from './morning'
import { radarCron } from './radarArchive'
import { imsRadarCron } from './imsRadarArchive'
import { FEEDBACK_PATH, takeFeedback } from './feedback'
import { castVote, TOTALS_PATH, VOTE_PATH, voteTotals } from './styleVote'
import { canonicalQuery } from './validate'
import { overFeedbackLimit, overMorningLimit, overVoteLimit, overVotesOfAll, type VoteLimits } from './voteLimit'

/** VoteLimits is temporary (`wrangler.toml` [[ratelimits]]). */
export interface Env extends VoteLimits {
  /** Comma-separated browser origins allowed to call the Worker. */
  ALLOWED_ORIGINS?: string
  /** Additional browser origins for the three read-only public routes only. */
  PUBLIC_API_ORIGINS?: string
  PUBLIC_API_LIMIT?: RateLimit
  /** IMS (Israel Meteorological Service) API token, a secret: `wrangler secret put IMS_TOKEN`. */
  IMS_TOKEN?: string
  /** Where the hourly live-correction run is kept (`wrangler.toml` [[kv_namespaces]]). */
  LIVE?: KVNamespace
  /** The durable copy of each place's last good forecast (`wrangler.toml` [[r2_buckets]], backup.ts). */
  BACKUP?: R2Bucket
  /** The morning summary's devices and sender (morning.ts). */
  MORNING?: DurableObjectNamespace
  /**
   * Local development only: any value makes `/v1/forecast` skip Open-Meteo and its copies and answer from the MET Norway
   * fallback (metno.ts), to see it in the app. Set it in `worker/.dev.vars` (`FORCE_FALLBACK=1`), never in
   * wrangler.toml; it is honoured only for requests to localhost, so a stray dashboard variable cannot turn it on.
   */
  FORCE_FALLBACK?: string
}

/** The latest live run, kept per isolate for a few minutes so `/v1/live` does not read KV on every request. */
let liveMemo: { run: LiveRun | null; readAt: number } | null = null
const LIVE_MEMO_MS = 5 * 60_000

async function liveRun(env: Env, now: number): Promise<LiveRun | null> {
  if (!env.LIVE) return null
  if (liveMemo && now - liveMemo.readAt < LIVE_MEMO_MS) return liveMemo.run
  const raw = await env.LIVE.get('live')
  liveMemo = { run: raw ? (JSON.parse(raw) as LiveRun) : null, readAt: now }
  return liveMemo.run
}

export function clearLiveMemo(): void {
  liveMemo = null
}

/**
 * `/v1/live?latitude=…&longitude=…[&elevation=…]`: the network's current forecast anomaly around a place (see live.ts).
 * With the place's height (m), stations far above or below it count less. At a place on a station also `low`: the
 * lowest temperature the station has measured since midnight (lowSoFar.ts).
 */
async function live(url: URL, env: Env, ctx: ExecutionContext, cache: Cache): Promise<Response> {
  const place = placeOf(url)
  if (!place) return plain(400, 'latitude and longitude are required')
  const elevationText = url.searchParams.get('elevation')
  const elevation = elevationText === null || elevationText === '' ? null : Number(elevationText)
  if (elevation !== null && (!Number.isFinite(elevation) || elevation < -500 || elevation > 9000)) {
    return plain(400, 'elevation must be metres between -500 and 9000')
  }
  const now = Date.now()
  const deps = env.IMS_TOKEN ? groundDeps(url, env.IMS_TOKEN, ctx, cache) : null
  const measured = deps && lowFor(place.lat, place.lon, deps).catch(() => null)
  // The app shows no number before this answer (openMeteo/provider.ts), so IMS (1–3 s) gets a moment and no more; its
  // request goes on for the next asker, and the last low answered here today stands in.
  if (measured) ctx.waitUntil(measured)
  const [run, low] = await Promise.all([liveRun(env, now), measured && Promise.race([measured, after(LOW_WAIT_MS)])])
  const kept = deps && !low ? await keptLow(place.lat, place.lon, deps).catch(() => null) : null
  const answer = { ...liveFor(run, place.lat, place.lon, now, elevation), low: low ?? kept }
  return new Response(JSON.stringify(answer), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
  })
}

const LOW_WAIT_MS = 300
const after = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), ms))

/** The latest IMS forecast run, kept per isolate like the live run. */
let imsMemo: { run: ImsRun | null; readAt: number } | null = null

async function imsRun(env: Env, now: number): Promise<ImsRun | null> {
  if (!env.LIVE) return null
  if (imsMemo && now - imsMemo.readAt < LIVE_MEMO_MS) return imsMemo.run
  const raw = await env.LIVE.get(IMS_KEY)
  imsMemo = { run: raw ? (JSON.parse(raw) as ImsRun) : null, readAt: now }
  return imsMemo.run
}

export function clearImsMemo(): void {
  imsMemo = null
}

/** Latitude and longitude from the query, or null when either is missing or out of range. */
function placeOf(url: URL): { lat: number; lon: number } | null {
  const latText = url.searchParams.get('latitude')
  const lonText = url.searchParams.get('longitude')
  const lat = Number(latText)
  const lon = Number(lonText)
  if (!latText || !lonText || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null
  }
  return { lat, lon }
}

/** `/v1/ims?latitude=…&longitude=…`: the IMS city and INCA forecasts near a place (see imsForecast.ts). */
async function ims(url: URL, env: Env): Promise<Response> {
  const place = placeOf(url)
  if (!place) return plain(400, 'latitude and longitude are required')
  const now = Date.now()
  const answer = imsFor(await imsRun(env, now), place.lat, place.lon, now)
  return new Response(JSON.stringify(answer), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
  })
}

const UPSTREAM_TIMEOUT_MS = 10_000
/** MET Norway and the IMS city page, after Open-Meteo has already failed: short, the app waits 8 s in all. */
const FALLBACK_TIMEOUT_MS = 3_000
/** EUMETView answers in about a second; a slot that takes longer is left for the next request. */
const SATELLITE_TIMEOUT_MS = 6_000

/** `/v1/sky-now?latitude=…&longitude=…`: the observed cloud map around a place (see skyNow.ts). */
async function sky(url: URL, ctx: ExecutionContext, cache: Cache): Promise<Response> {
  const place = placeOf(url)
  if (!place) return plain(400, 'latitude and longitude are required')
  return skyNow(place.lat, place.lon, {
    cache: { match: (key) => cache.match(key), put: (key, res) => cache.put(key, res) },
    fetch: (input, init) => fetch(input, init),
    now: Date.now,
    waitUntil: (promise) => ctx.waitUntil(promise),
    timeoutMs: SATELLITE_TIMEOUT_MS,
    origin: url.origin,
  })
}

/** IMS answers a station's day in about 1–3 s; the app waits for the radar anyway. */
const GROUND_TIMEOUT_MS = 6_000

const groundDeps = (url: URL, token: string, ctx: ExecutionContext, cache: Cache): GroundDeps => ({
  cache: { match: (key) => cache.match(key), put: (key, res) => cache.put(key, res) },
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
  waitUntil: (promise) => ctx.waitUntil(promise),
  token,
  origin: url.origin,
  timeoutMs: GROUND_TIMEOUT_MS,
})

/** `/v1/ground?latitude=…&longitude=…`: the nearest IMS rain gauges' last half hour and humidity (see ground.ts). */
async function ground(url: URL, env: Env, ctx: ExecutionContext, cache: Cache): Promise<Response> {
  const place = placeOf(url)
  if (!place) return plain(400, 'latitude and longitude are required')
  if (!env.IMS_TOKEN) return plain(503, 'IMS token not configured')
  const answer = await groundFor(place.lat, place.lon, groundDeps(url, env.IMS_TOKEN, ctx, cache))
  return new Response(JSON.stringify(answer), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
  })
}

const NORMALS_PATH = '/v1/normals'

/**
 * `/v1/normals?latitude=…&longitude=…[&elevation=…]`: the climate table of the place's 0.1° cell (normals.ts), its
 * temperatures moved to the place's height — the `elevation` given, else Open-Meteo's for the exact point (cached).
 */
async function normals(url: URL, env: Env, ctx: ExecutionContext, cache: Cache): Promise<Response> {
  const params = new URLSearchParams(url.searchParams)
  const elevationText = params.get('elevation')
  params.delete('elevation')
  const route = ROUTES[NORMALS_PATH]
  const checked = canonicalQuery(route, params)
  if (!checked.ok) return plain(400, checked.reason)
  let given: number | null = null
  if (elevationText !== null && elevationText !== '') {
    given = Number(elevationText)
    if (!Number.isFinite(given) || given < -500 || given > 9000) return plain(400, 'elevation must be metres between -500 and 9000')
  }
  const deps = proxyDeps(ctx, cache, env)
  const cell = snapNormalsQuery(checked.query)
  const height = given !== null ? Promise.resolve(given) : pointHeight(checked.query, url.origin, deps)
  const [res, elevation] = await Promise.all([proxy(route, cell, cacheKey(url.origin, NORMALS_PATH, cell), deps), height])
  if (res.status !== 200 || elevation === null) return res
  return new Response(atHeight(await res.text(), elevation), res)
}

/** Open-Meteo's ground height (m) at a point, through the cached `/v1/elevation` route; null when it has none. */
async function pointHeight(query: string, origin: string, deps: ProxyDeps): Promise<number | null> {
  try {
    const route = ROUTES['/v1/elevation']
    const res = await proxy(route, query, cacheKey(origin, '/v1/elevation', query), deps)
    if (res.status !== 200) return null
    const z = ((await res.json()) as { elevation?: unknown[] })?.elevation?.[0]
    return typeof z === 'number' && Number.isFinite(z) ? z : null
  } catch {
    return null
  }
}

const isLocalHost = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]'

/** The shared cache, upstream and clock every Open-Meteo route is proxied with; with `url`, also the fallback layers. */
function proxyDeps(ctx: ExecutionContext, cache: Cache, env?: Env, url?: URL): ProxyDeps {
  const shared = {
    cache: { match: (key: string) => cache.match(key), put: (key: string, res: Response) => cache.put(key, res) },
    fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
    now: Date.now,
    waitUntil: (promise: Promise<unknown>) => ctx.waitUntil(promise),
  }
  return {
    ...shared,
    ...(env?.BACKUP ? { backup: r2Backup(env.BACKUP) } : {}),
    ...(url ? {
      lastResort: (query: string) => metnoForecast(query, { ...shared, timeoutMs: FALLBACK_TIMEOUT_MS, origin: url.origin }),
      forceFallback: Boolean(env?.FORCE_FALLBACK) && isLocalHost(url.hostname),
    } : {}),
    timeoutMs: UPSTREAM_TIMEOUT_MS,
  }
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const out = new Response(res.body, res)
  for (const [name, value] of Object.entries(extra)) out.headers.set(name, value)
  return out
}

export async function handle(request: Request, env: Env, ctx: ExecutionContext, cache: Cache): Promise<Response> {
  const origin = request.headers.get('Origin')
  const url = new URL(request.url)
  const isPublic = publicPaths.has(url.pathname)
  const origins = parseOrigins(env.ALLOWED_ORIGINS)
  if (isPublic) for (const entry of parseOrigins(env.PUBLIC_API_ORIGINS)) origins.add(entry)
  const check = checkOrigin(origin, origins)
  const method = url.pathname === VOTE_PATH || url.pathname === FEEDBACK_PATH
    || (url.pathname === MORNING_PATH && request.method !== 'GET') ? 'POST' : 'GET'
  if (request.method === 'OPTIONS') return preflight(origin, check, method)
  const cors = corsHeaders(origin, check)
  // A disallowed site's browser would still send a simple GET; refuse it before it spends upstream quota.
  if (check === 'denied') return withHeaders(plain(403, 'Origin not allowed'), cors)
  if (request.method !== method) return withHeaders(plain(405, 'Method not allowed'), { ...cors, Allow: `${method}, OPTIONS` })

  if (isPublic) {
    const now = Date.now()
    const response = await publicRead(request, url, {
      rain: { ...proxyDeps(ctx, cache), origin: url.origin },
      forecast: () => imsRun(env, now), live: () => liveRun(env, now),
      limiter: env.PUBLIC_API_LIMIT,
    })
    return withHeaders(response, { ...cors, ...(check === 'allowed' ? { 'Access-Control-Expose-Headers': 'Retry-After' } : {}) })
  }
  if ((url.pathname === VOTE_PATH || url.pathname === TOTALS_PATH) && await overVoteLimit(request, env)) {
    return withHeaders(plain(429, 'Too many requests'), cors)
  }
  if (url.pathname === VOTE_PATH) {
    // Only the app's own pages vote: unlike the reads, a request without an Origin is refused.
    const answer = check === 'allowed' ? await castVote(request, env.LIVE, Date.now(), () => overVotesOfAll(env)) : plain(403, 'Origin not allowed')
    return withHeaders(answer, cors)
  }
  if (url.pathname === FEEDBACK_PATH) {
    // As the vote: only the app's own pages, and a few reports a minute from one address.
    if (check !== 'allowed') return withHeaders(plain(403, 'Origin not allowed'), cors)
    if (await overFeedbackLimit(request, env)) return withHeaders(plain(429, 'Too many requests'), cors)
    const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? null
    return withHeaders(await takeFeedback(request, env.LIVE, Date.now(), country), cors)
  }
  if (url.pathname === MORNING_PATH) {
    // Only the app's own pages sign up; reading the public key is open.
    if (request.method === 'POST' && check !== 'allowed') return withHeaders(plain(403, 'Origin not allowed'), cors)
    if (await overMorningLimit(request, env)) return withHeaders(plain(429, 'Too many requests'), cors)
    return withHeaders(await morning(request, env.MORNING), cors)
  }
  if (url.pathname === TOTALS_PATH) return withHeaders(await voteTotals(env.LIVE, Date.now()), cors)
  if (url.pathname === '/v1/live') return withHeaders(await live(url, env, ctx, cache), cors)
  if (url.pathname === '/v1/ims') return withHeaders(await ims(url, env), cors)
  if (url.pathname === GROUND_PATH) return withHeaders(await ground(url, env, ctx, cache), cors)
  if (url.pathname === SKY_NOW_PATH) return withHeaders(await sky(url, ctx, cache), cors)
  if (url.pathname === SKY_AHEAD_PATH) return withHeaders(await skyAhead(url, proxyDeps(ctx, cache)), cors)
  if (url.pathname === COMETS_PATH) {
    return withHeaders(url.search ? plain(400, 'Comet feed takes no query parameters') : await cometsResponse(env.LIVE, Date.now()), cors)
  }
  if (url.pathname === NORMALS_PATH) return withHeaders(await normals(url, env, ctx, cache), cors)
  if (url.pathname === LAND_NEAR_PATH) {
    return withHeaders(await landNear(url, {
      cache: { match: (key) => cache.match(key), put: (key, res) => cache.put(key, res) },
      bucket: env.BACKUP, fetch: (input, init) => fetch(input, init), now: Date.now,
      waitUntil: (promise) => ctx.waitUntil(promise), origin: url.origin,
    }), cors)
  }
  const route = routeFor(url.pathname)
  if (!route) return withHeaders(plain(404, 'Not found'), cors)
  const checked = canonicalQuery(route, url.searchParams)
  if (!checked.ok) return withHeaders(plain(400, checked.reason), cors)

  const response = await proxy(route, checked.query, cacheKey(url.origin, url.pathname, checked.query), proxyDeps(ctx, cache, env, url))
  return withHeaders(response, cors)
}

/** The Durable Object's class, by the name in wrangler.toml. */
export { MorningPush } from './morning'

export default {
  fetch(request, env, ctx) {
    return handle(request, env, ctx, caches.default)
  },
  /**
   * wrangler.toml [triggers]: hourly, read the IMS stations and store the live anomalies, and keep the IMS forecasts
   * for `/v1/ims` (imsForecast.ts); every 6 hours, also log the
   * IMS and Open-Meteo forecasts for later verification (forecastLog.ts), and once a day, on the 12:40 UTC run, refresh
   * the comet evidence (comets.ts). The hourly run also archives RainViewer's new radar frames over Israel in R2
   * (radarArchive.ts) and the IMS radar's (imsRadarArchive.ts), on their own: they never throw, and run whether or not
   * the rest can.
   */
  scheduled(event, env, ctx) {
    try {
      scheduledRuns(event, env, ctx)
    } finally {
      if (event.cron !== FORECAST_LOG_CRON) {
        const archive = { fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, init), now: Date.now }
        ctx.waitUntil(radarCron(env.BACKUP, archive))
        ctx.waitUntil(imsRadarCron(env.BACKUP, archive))
      }
    }
  },
} satisfies ExportedHandler<Env>

/** The cron's KV jobs: the live correction and IMS forecasts hourly, the forecast log and comets every 6 hours. */
function scheduledRuns(event: ScheduledController, env: Env, ctx: ExecutionContext): void {
  const kv = env.LIVE
  if (!kv) {
    console.warn('[cron] skipped: LIVE KV namespace missing')
    return
  }
  const deps = { kv, fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, init), now: Date.now }
  if (event.cron === FORECAST_LOG_CRON) {
    ctx.waitUntil(writeForecastLog(deps).then((key) => console.log(`[log] ${key}`)))
    if (isCometRun(event.scheduledTime)) {
      ctx.waitUntil(refreshComets(deps).then((count) => console.log(`[comets] ${count} bright comets`)))
    }
    return
  }
  // The IMS forecast files are public: refreshed hourly whether or not the live correction can run.
  ctx.waitUntil(refreshImsForecast(deps).then((run) => console.log(`[ims] ${run?.points.length ?? 0} points`)))
  const token = env.IMS_TOKEN
  if (!token) {
    console.warn('[live] skipped: IMS_TOKEN secret missing')
    return
  }
  ctx.waitUntil(refreshLive({ ...deps, token }).then((run) => console.log(`[live] ${run.stations.length} stations`)))
}
