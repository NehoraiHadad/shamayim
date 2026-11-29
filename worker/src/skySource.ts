/**
 * The Meteosat images behind `/v1/sky-now`, read from EUMETView's WMS (`view.eumetsat.int`, no key) once per slot
 * and product, decoded once, and kept as area grids (`sky.ts`) in this isolate's memory and the Cache API (`store.ts`).
 * So EUMETView sees one request per product per slot (and per colo, where the Cache API works), whatever the number
 * of users; while the newest slot is not out yet, one probe every two minutes.
 *
 * Measured 29 Nov 2026: a slot is served 15–20 minutes after its time; the cloud-top height can come out before the
 * mask or after it. A time that is not (yet) served comes back as an XML exception when it is past the newest, or
 * (the layers' time dimension has `nearestValue`) as the nearest image with a `Warning: 99 Nearest value used`
 * header, which is not the slot asked for. `format_options=antialias:none` changes nothing (the images are already
 * drawn without blending), and `image/png8` quantises the cloud-top colours, so plain `image/png` is read.
 */
import { decodePng } from './png'
import { AREA, AREA_HEIGHT, AREA_WIDTH, maskGrid, topGrid, type AreaGrid } from './sky'
import { readStored, writeStored, type SharedCache, type Stored } from './store'

export const WMS = 'https://view.eumetsat.int/geoserver/ows'
export type Product = 'clm' | 'cth'
const LAYERS: Record<Product, string> = { clm: 'msg_fes:clm', cth: 'msg_fes:cth' }

export const STEP_MS = 15 * 60_000
/** As the app's `maskSlots.ts`: a slot is served about 15 minutes after its time; earlier ones are not tried. */
const FIRST_LAG_MS = 14 * 60_000
/** How many slots back to look when the newest is not out (or EUMETView fails). */
const BACK_SLOTS = 4
/** A slot not out yet is asked again after this; one that is old and still missing, much later. */
const RETRY_MISSING_MS = 2 * 60_000
const RETRY_OLD_MISSING_MS = 30 * 60_000
/** A slot's grids are kept this long: the oldest a three-slot answer reads, with room. */
const KEEP_MS = 6 * 3_600_000
/** After a failure (5xx, timeout, a broken image), this isolate does not ask for the same image again for this long. */
const FAILURE_PAUSE_MS = 30_000
/** The service fails about one request in six (503, measured 2026-11-24) and answers the next. */
const RETRY_PAUSE_MS = 500

export interface SkySourceDeps {
  cache: SharedCache
  fetch: typeof fetch
  now: () => number
  waitUntil: (promise: Promise<unknown>) => void
  timeoutMs: number
  /** The Worker's own origin: Cache API keys must be URLs. */
  origin: string
  pause?: (ms: number) => Promise<void>
}

export type ProductRead =
  | { state: 'ok'; grid: AreaGrid; fetchedAt: number }
  /** Not served (yet): an XML exception, or another time's image. */
  | { state: 'missing' }
  /** EUMETView failed or timed out, or the image could not be read: unknown, never clear. */
  | { state: 'failed' }

/** The slots to try at `now`, newest first: the newest that may be out, then a few older ones. */
export function candidateSlots(now: number): number[] {
  const newest = Math.floor((now - FIRST_LAG_MS) / STEP_MS) * STEP_MS
  return Array.from({ length: BACK_SLOTS }, (_, k) => newest - k * STEP_MS)
}

export const isoSlot = (slot: number) => new Date(slot).toISOString().slice(0, 19) + 'Z'

/** WMS GetMap of the whole area for one product and slot. */
export function slotUrl(product: Product, slot: number): string {
  const q = new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetMap', layers: LAYERS[product], styles: '', format: 'image/png',
    transparent: 'true', crs: 'EPSG:3857', width: String(AREA_WIDTH), height: String(AREA_HEIGHT),
    bbox: `${AREA.west},${AREA.south},${AREA.east},${AREA.north}`, time: isoSlot(slot),
  })
  return `${WMS}?${q}`
}

/** The time GeoServer says it used instead of the one asked for (`Warning: 99 Nearest value used: time=…`), or null. */
export function servedTime(warning: string | null): number | null {
  const m = warning && /time=(\S+)/.exec(warning)
  if (!m) return null
  const t = Date.parse(m[1])
  return Number.isFinite(t) ? t : null
}

class Failed extends Error {}

const inflight = new Map<string, Promise<Stored>>()
const failedUntil = new Map<string, number>()

export function clearSkySource(): void {
  inflight.clear()
  failedUntil.clear()
}

/** A slot not served is kept as an empty grid (status 200: the Cache API is only trusted with plain answers). */
const MISSING: Omit<Stored, 'fetchedAt'> = { status: 200, body: '', contentType: 'text/plain' }
const isGrid = (s: Stored) => s.body.length > 0

async function fetchOnce(product: Product, slot: number, deps: SkySourceDeps): Promise<Stored> {
  const res = await deps.fetch(slotUrl(product, slot), {
    headers: { 'User-Agent': 'shamayim-weather-worker' },
    signal: AbortSignal.timeout(deps.timeoutMs),
  })
  if (res.status >= 500 || res.status === 429) throw new Failed(`EUMETView ${res.status}`)
  const type = res.headers.get('Content-Type') ?? ''
  const served = servedTime(res.headers.get('Warning'))
  if (res.status !== 200 || !type.startsWith('image/png') || (served !== null && served !== slot)) {
    await res.body?.cancel()
    return { ...MISSING, fetchedAt: deps.now() }
  }
  const bytes = new Uint8Array(await res.arrayBuffer())
  let grid: AreaGrid
  try {
    const image = await decodePng(bytes)
    grid = product === 'clm' ? maskGrid(image) : topGrid(image)
  } catch (err) {
    throw new Failed(`EUMETView image unreadable: ${err instanceof Error ? err.message : err}`)
  }
  return { status: 200, body: grid, contentType: 'text/plain', fetchedAt: deps.now() }
}

/** One fetch, and once more after a short pause if EUMETView failed (not when it answered "not served"). */
async function fetchProduct(product: Product, slot: number, deps: SkySourceDeps): Promise<Stored> {
  try {
    return await fetchOnce(product, slot, deps)
  } catch {
    await (deps.pause ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(RETRY_PAUSE_MS)
    return await fetchOnce(product, slot, deps)
  }
}

/** One slot of one product: kept, or read from EUMETView once (concurrent callers share the request). */
export async function readProduct(product: Product, slot: number, deps: SkySourceDeps): Promise<ProductRead> {
  const key = `${deps.origin}/v1/sky-now/area/${product}/${isoSlot(slot)}`
  const now = deps.now()
  const retryMissing = now - slot > 90 * 60_000 ? RETRY_OLD_MISSING_MS : RETRY_MISSING_MS
  const fresh = (s: Stored) => isGrid(s) || now - s.fetchedAt < retryMissing
  const kept = await readStored(deps.cache, key, fresh)
  if (kept && fresh(kept)) return isGrid(kept) ? { state: 'ok', grid: kept.body, fetchedAt: kept.fetchedAt } : { state: 'missing' }
  if ((failedUntil.get(key) ?? 0) > now) return { state: 'failed' }

  let stored: Stored
  let leader = false
  try {
    const pending = inflight.get(key)
    if (pending) stored = await pending
    else {
      leader = true
      const task = fetchProduct(product, slot, deps).finally(() => inflight.delete(key))
      inflight.set(key, task)
      stored = await task
    }
  } catch (err) {
    if (leader) {
      failedUntil.set(key, deps.now() + FAILURE_PAUSE_MS)
      console.warn('[sky-now]', product, isoSlot(slot), err instanceof Error ? err.message : err)
    }
    return { state: 'failed' }
  }
  if (leader) {
    failedUntil.delete(key)
    const keepMs = isGrid(stored) ? KEEP_MS : retryMissing
    deps.waitUntil(writeStored(deps.cache, key, stored, keepMs).catch(() => undefined))
  }
  return isGrid(stored) ? { state: 'ok', grid: stored.body, fetchedAt: stored.fetchedAt } : { state: 'missing' }
}
