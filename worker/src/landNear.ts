/**
 * `/v1/land-near?latitude=…&longitude=…`: the scene's near land grid (±5 km at 100 m: colour, NDVI, NDSI, snow and
 * their support, per Sentinel-2 acquisition) for one point, made here once and shared, instead of in every browser.
 *
 * The app used to read ~18 Sentinel-2 COG windows itself on the first open of each place and every 5 days (3–14 MB a
 * place, measured 18 Dec 2026), for a grid of ~100 kB. The Worker runs the very same `fetchNearLand`
 * (src/data/land/satellite.ts), so the grid is the one the app would have made, and sends it in the lossless wire form
 * (src/data/land/nearWire.ts), gzipped.
 *
 * - The imagery date is deterministic: the search runs "as of" the start of the current 5-day epoch
 *   (`epochStart`), so every isolate computes the same grid for a point within an epoch, and the app's 5-day refresh
 *   lines up with it.
 * - Kept in the Cache API per point and epoch, and in R2 per point (`land-near/v1/<lat>,<lon>`, ~100 kB): a new epoch
 *   recomputes; when that fails, the R2 copy up to 30 days old is served instead.
 * - No imagery (cloud, outside Sentinel-2): 204, remembered for a day. A failure (an imagery read that failed, so
 *   the grid would be thinner than the app's): 503, remembered for 10 minutes; the app then reads the imagery itself.
 *
 * Limits (Free plan, measured on 12 places on 18 Dec 2026): one grid is 13–49 COG/STAC requests, under the 50
 * external subrequests an invocation may make; a grid that would need more stops at `MAX_UPSTREAM_REQUESTS` and
 * answers 503 (the app reads it itself). CPU is ~100–300 ms a grid (Node, network excluded; inflate runs in the
 * runtime's native DecompressionStream), the same order as `/v1/sky-now` and `/v1/rainfall` cold misses that the plan's
 * per-isolate allowance already absorbs (100–200 ms seen in the logs), and it is spent once per point per 5 days.
 */
import { createOpenTiff } from '../../src/data/land/cogReader'
import { encodeNearGrid } from '../../src/data/land/nearWire'
import { fetchNearLand } from '../../src/data/land/satellite'
import type { NearLandGrid } from '../../src/data/land/nearTypes'
import { plain } from './plain'

export const LAND_NEAR_PATH = '/v1/land-near'
const DAY = 86_400_000
/** The imagery epoch, as the app's near-land refresh (`NEAR_TTL_MS`, src/data/land/landCache.ts). */
export const EPOCH_MS = 5 * DAY
/** An older grid is served when a new epoch's cannot be made, up to the app's own stale cap (`MAX_STALE_MS`). */
const STALE_MS = 30 * DAY
const NONE_MS = DAY
const FAILURE_MS = 10 * 60_000
/** Free plan: 50 external subrequests per invocation. The Cache API and R2 are not external. */
export const MAX_UPSTREAM_REQUESTS = 48
const UPSTREAM_TIMEOUT_MS = 20_000

export const epochStart = (now: number) => Math.floor(now / EPOCH_MS) * EPOCH_MS

export interface LandNearDeps {
  cache: { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> }
  bucket?: Pick<R2Bucket, 'get' | 'put'>
  fetch: typeof fetch
  now: () => number
  waitUntil: (promise: Promise<unknown>) => void
  origin: string
  /** Tests: the grid maker (default: `fetchNearLand` with a counted fetch). */
  makeGrid?: (lat: number, lon: number, asOf: Date, fetchImpl: typeof fetch) => Promise<NearLandGrid | null>
}

class BudgetSpent extends Error {}

/**
 * Inflate in the runtime (native) rather than pako; geotiff applies the predictor after `decodeBlock`. geotiff is
 * loaded only here, on a grid's first computation in an isolate, so it costs the Worker's other routes no startup.
 */
let decoderSet: Promise<void> | null = null
export function inflateNatively(): Promise<void> {
  decoderSet ??= (async () => {
    if (typeof DecompressionStream === 'undefined') return
    const { addDecoder, BaseDecoder } = await import('geotiff')
    class StreamDeflate extends BaseDecoder {
      async decodeBlock(buffer: ArrayBuffer): Promise<ArrayBuffer> {
        return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()
      }
    }
    addDecoder([8, 32946], () => StreamDeflate)
  })()
  return decoderSet
}

/** A fetch that refuses past `limit` requests, so a grid never ends short of what the app would have made. */
export function countedFetch(inner: typeof fetch, limit: number): typeof fetch {
  let used = 0
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    if (++used > limit) return Promise.reject(new BudgetSpent(`more than ${limit} upstream requests`))
    return inner(input, init)
  }) as typeof fetch
}

async function defaultMakeGrid(lat: number, lon: number, asOf: Date, fetchImpl: typeof fetch): Promise<NearLandGrid | null> {
  await inflateNatively()
  return fetchNearLand({ lat, lon }, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), asOf, { fetchImpl, openTiff: createOpenTiff(fetchImpl) })
}

/**
 * The grid for a point, or null when there is no imagery. Throws when it cannot be made completely: `fetchNearLand`
 * swallows a failed band read (an item then counts as missing), so a spent budget is seen through the counter and
 * turned into a failure, never into a thinner grid.
 */
async function computeGrid(lat: number, lon: number, asOf: Date, deps: LandNearDeps): Promise<NearLandGrid | null> {
  let spent = false, failed = false
  const counted = countedFetch(deps.fetch, MAX_UPSTREAM_REQUESTS)
  const watched = ((input: RequestInfo | URL, init?: RequestInit) => counted(input, init).then((res) => {
    // A 404 is an asset that is not there (the app skips it too); a 5xx or 429 is an outage, not the land.
    if (res.status >= 500 || res.status === 429) failed = true
    return res
  }, (err) => {
    if (err instanceof BudgetSpent) spent = true
    else failed = true
    throw err
  })) as typeof fetch
  const grid = await (deps.makeGrid ?? defaultMakeGrid)(lat, lon, asOf, watched)
  if (spent) throw new BudgetSpent('grid needs more upstream requests than one invocation may make')
  if (failed) throw new Error('an imagery read failed; not keeping a partial grid')
  return grid
}

async function gzip(bytes: Uint8Array): Promise<ArrayBuffer> {
  return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
}

/** Coordinates rounded to 4 decimals (~11 m), as every other route; null when missing or out of range. */
export function pointOf(url: URL): { lat: number; lon: number } | null {
  const read = (name: string, limit: number) => {
    const text = url.searchParams.get(name)
    if (text === null || !/^-?\d{1,3}(\.\d{1,20})?$/.test(text)) return null
    const v = Number(text)
    return Number.isFinite(v) && Math.abs(v) <= limit ? Math.round(v * 1e4) / 1e4 : null
  }
  const lat = read('latitude', 90), lon = read('longitude', 180)
  for (const name of url.searchParams.keys()) if (name !== 'latitude' && name !== 'longitude') return null
  return lat === null || lon === null ? null : { lat, lon }
}

const objectName = (lat: number, lon: number) => `land-near/v1/${lat},${lon}`

function gridResponse(body: ArrayBuffer, epoch: number, status: 'HIT' | 'MISS' | 'STALE', maxAgeS: number): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Content-Encoding': 'gzip',
      'X-Epoch': String(epoch),
      'X-Cache': status,
      'Cache-Control': `public, max-age=${Math.max(60, Math.round(maxAgeS))}`,
    },
  })
}

const noImagery = (epoch: number, maxAgeS: number) =>
  new Response(null, { status: 204, headers: { 'X-Epoch': String(epoch), 'Cache-Control': `public, max-age=${Math.round(maxAgeS)}` } })

/** One computation per point and epoch at a time within an isolate. */
const inflight = new Map<string, Promise<Response>>()

export async function landNear(url: URL, deps: LandNearDeps): Promise<Response> {
  const point = pointOf(url)
  if (!point) return plain(400, 'latitude and longitude (degrees) are required, and nothing else')
  const now = deps.now()
  const epoch = epochStart(now)
  const epochLeftS = (epoch + EPOCH_MS - now) / 1000
  const key = `${deps.origin}${LAND_NEAR_PATH}?e=${epoch}&latitude=${point.lat}&longitude=${point.lon}`

  const cached = await deps.cache.match(key).catch(() => undefined)
  if (cached) {
    if (cached.headers.get('X-Land') === 'none') return noImagery(epoch, epochLeftS)
    if (cached.headers.get('X-Land') === 'failed') return plain(503, 'Near land grid unavailable; read it directly')
    return gridResponse(await cached.arrayBuffer(), epoch, 'HIT', epochLeftS)
  }
  const pending = inflight.get(key)
  if (pending) return (await pending).clone()
  const task = answer(point, epoch, epochLeftS, key, deps).finally(() => inflight.delete(key))
  inflight.set(key, task)
  return (await task).clone()
}

async function answer(
  point: { lat: number; lon: number }, epoch: number, epochLeftS: number, key: string, deps: LandNearDeps,
): Promise<Response> {
  const name = objectName(point.lat, point.lon)
  const keep = (body: ArrayBuffer | null, land: 'grid' | 'none' | 'failed', ttlS: number) => deps.waitUntil(
    deps.cache.put(key, new Response(body, {
      headers: { 'X-Land': land, 'Cache-Control': `public, max-age=${Math.round(ttlS)}` },
    })).catch(() => undefined),
  )

  let older: { body: ArrayBuffer; epoch: number } | null = null
  try {
    const obj = await deps.bucket?.get(name)
    if (obj) {
      const storedEpoch = Number(obj.customMetadata?.epoch)
      const body = await obj.arrayBuffer()
      if (storedEpoch === epoch) {
        keep(body, 'grid', epochLeftS)
        return gridResponse(body, epoch, 'HIT', epochLeftS)
      }
      if (Number.isFinite(storedEpoch) && epoch - storedEpoch <= STALE_MS) older = { body, epoch: storedEpoch }
    }
  } catch (err) {
    console.warn('[land-near] R2 read failed', err)
  }

  try {
    const grid = await computeGrid(point.lat, point.lon, new Date(epoch), deps)
    if (!grid) {
      keep(null, 'none', NONE_MS / 1000)
      return noImagery(epoch, NONE_MS / 1000)
    }
    const body = await gzip(encodeNearGrid(grid))
    keep(body, 'grid', epochLeftS)
    if (deps.bucket) {
      deps.waitUntil(deps.bucket.put(name, body, { customMetadata: { epoch: String(epoch), date: grid.date } })
        .catch((err) => console.warn('[land-near] R2 write failed', err)))
    }
    console.log(`[land-near] ${point.lat},${point.lon} ${grid.date} ${grid.acquisitions.length} acq ${body.byteLength} B`)
    return gridResponse(body, epoch, 'MISS', epochLeftS)
  } catch (err) {
    console.warn(`[land-near] ${point.lat},${point.lon} failed`, err instanceof Error ? err.message : err)
    // The last epoch's grid is still the land; the next request tries the new epoch again.
    if (older) return gridResponse(older.body, older.epoch, 'STALE', FAILURE_MS / 1000)
    keep(null, 'failed', FAILURE_MS / 1000)
    return plain(503, 'Near land grid unavailable; read it directly')
  }
}
