import type { Place } from '../../config/place'
import { sharedPoint } from '../requestPoint'
import { landNearUrl } from '../weatherApi'
import { decodeNearGrid } from './nearWire'
import type { NearLandGrid } from './nearTypes'

/**
 * The near land grid, from the Worker's `/v1/land-near` (~100 kB, made once per point every 5 days for everyone) rather
 * than from Sentinel-2 itself (3–14 MB of COG windows and up to 49 requests per place, `satellite.ts`). The grid is
 * the same: the Worker runs `fetchNearLand`.
 *
 * - 204: the Worker found no usable imagery; so would the app (null, no direct read).
 * - Any failure (no Worker, an old Worker without the route, 503, a timeout, a body that is not a grid, a browser
 *   without DecompressionStream): the app reads the imagery itself, as before.
 * - Save-Data (or a 2G connection): never the direct read; the Worker's grid only.
 */
const TIMEOUT_MS = 25_000

type Connection = { saveData?: boolean; effectiveType?: string }

/** The user asked to save data, or the connection is 2G: the 3–14 MB direct read is skipped. */
export function savesData(nav: { connection?: Connection } | undefined = typeof navigator === 'undefined' ? undefined : navigator as { connection?: Connection }): boolean {
  const c = nav?.connection
  return Boolean(c?.saveData) || c?.effectiveType === 'slow-2g' || c?.effectiveType === '2g'
}

async function gunzip(bytes: ArrayBuffer): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export interface NearSharedDeps {
  fetchImpl?: typeof fetch
  direct?: (place: { lat: number; lon: number }, signal: AbortSignal) => Promise<NearLandGrid | null>
  saveData?: boolean
  url?: string | null
}

/** The Worker's grid for the place: a grid, null for "no imagery", or undefined when it could not be had. */
async function fromWorker(place: Place, signal: AbortSignal, deps: NearSharedDeps): Promise<NearLandGrid | null | undefined> {
  const point = sharedPoint(place)
  const url = deps.url !== undefined ? deps.url
    : landNearUrl(new URLSearchParams({ latitude: String(point.lat), longitude: String(point.lon) }))
  if (!url || typeof DecompressionStream === 'undefined') return undefined
  try {
    const res = await (deps.fetchImpl ?? fetch)(url, { priority: 'low', signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) })
    if (res.status === 204) return null
    if (!res.ok) return undefined
    return decodeNearGrid(await gunzip(await res.arrayBuffer())) ?? undefined
  } catch (err) {
    if (signal.aborted) throw err
    return undefined
  }
}

export async function fetchNearLandShared(place: Place, signal: AbortSignal, deps: NearSharedDeps = {}): Promise<NearLandGrid | null> {
  const shared = await fromWorker(place, signal, deps)
  if (shared !== undefined) return shared
  if (deps.saveData ?? savesData()) return null
  const direct = deps.direct ?? (await import('./satellite')).fetchNearLand
  return direct({ lat: place.lat, lon: place.lon }, signal)
}

/**
 * When a near grid was made, for its freshness: the Worker's grid is "as of" the start of its 5-day epoch, so the app
 * asks again when the Worker has a newer one, not 5 days after receiving it.
 */
export const nearSavedAt = (grid: NearLandGrid, now: number) =>
  Number.isFinite(grid.fetchedAt) && grid.fetchedAt > 0 ? Math.min(grid.fetchedAt, now) : now
