/**
 * IMS radar archive (task R7 of docs/plans/rain-now-next.md): keeps the Israel Meteorological Service's own radar
 * frames in R2 beside RainViewer's (radarArchive.ts), so the two can be scored against the IMS rain gauges (R9).
 *
 * The IMS has no documented radar API. Its website reads a JSON list (`ims.gov.il/he/radar_satellite`, asked for as
 * JSON) whose `types.IMSRadar` holds the IMS radar, one PNG every 5 minutes, and `types.radar` the composite radar
 * ("מכ״ם משולב"), one GIF every 10 minutes; both about 2 hours back. Each entry gives `forecast_time` (Israel local
 * time), `created` and `file_name` (a path under /sites/default/files/ims_data/map_images/). The IMS's terms allow
 * reuse with credit, promise no continuity, and ask a continuous service to watch for gaps: so the list is checked for
 * shape (anything else is logged and skipped) and a radar that is on but has not published for half an hour is logged.
 *
 * Objects (BACKUP bucket): `imsradar/<YYYY>/<MM>/<DD>/<YYYYMMDDTHHMMZ>_ims.png` and `..._composite.gif` (frame time,
 * UTC), bytes unchanged, with the source path, `created`, the radar's status code from the file name (`_0.png`: OK) and
 * the fetch time as metadata; and once a run the list itself, `imsradar/index/<YYYYMMDDTHHMMZ>.json` (run time), so the
 * colour bar of every day is kept. About 288 radar frames (~30 KB) and 48 composites (~160 KB) a day: ~0.5 GB a month.
 * The composite is kept twice an hour only (minute 0 and 30): enough to see whether it covers what the IMS radar alone
 * misses (the Hula and Golan), at a sixth of the fetches.
 *
 * Budget: one fetch for the list, at most MAX_IMS_PER_RUN radar frames and MAX_COMPOSITE_PER_RUN composites (newest
 * first is not needed: the list keeps 2 h, oldest first so nothing falls out). With the rest of the hourly run
 * (radarArchive.ts) that stays under the free plan's 50 external fetches: see the sum there.
 */
import { storedChecker, type RadarStore } from './radarArchive'

export const IMS_LIST_URL = 'https://ims.gov.il/he/radar_satellite'
const IMS_ORIGIN = 'https://ims.gov.il'
const FILE_ROOT = '/sites/default/files/ims_data/map_images/'
export const IMS_RADAR_PREFIX = 'imsradar/'
export const MAX_IMS_PER_RUN = 12
export const MAX_COMPOSITE_PER_RUN = 2
/** A radar that is on but whose newest frame is older than this is reported (the terms' monitoring). */
export const IMS_GAP_MIN = 30
const TIMEOUT_MS = 15_000
const HEADERS = { Accept: 'application/json', 'User-Agent': 'shamayim (weather app; +https://shamayim.nehoraihadad.com)' }

export type ImsProduct = 'ims' | 'composite'

export interface ImsFrame {
  product: ImsProduct
  /** Frame time, UTC epoch ms. */
  time: number
  path: string
  created: string
  /** The status code in the file name (`…_0.png`: the radar is OK); '' when the name has none. */
  status: string
}

export interface ImsRadarDeps {
  bucket: RadarStore
  fetch: typeof fetch
  now: () => number
}

export interface ImsRadarResult {
  frames: number
  stored: number
  skipped: number
  failed: number
  /** Minutes since the newest IMS radar frame, when the IMS says its rain radar is on; null otherwise. */
  gapMin: number | null
}

/** UTC epoch ms of an Israel local time "YYYY-MM-DD HH:MM:SS" (IST +2, IDT +3), or NaN. */
export function israelToUtc(local: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local)
  if (!m) return NaN
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0))
  // The offset at the instant two hours earlier is the right one except within the hour of a change; check it.
  for (const hours of [2, 3]) {
    const t = asUtc - hours * 3_600_000
    if (localStamp(t) === `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`) return t
  }
  return NaN
}

/** Made once (building one costs far more than using it; up to two calls per listed frame). */
let jerusalem: Intl.DateTimeFormat | null = null

function localStamp(t: number): string {
  jerusalem ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(jerusalem.formatToParts(new Date(t)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

const stampOf = (t: number) => {
  const iso = new Date(t).toISOString()
  return { day: `${iso.slice(0, 4)}/${iso.slice(5, 7)}/${iso.slice(8, 10)}`,
    stamp: `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}Z` }
}

/** `imsradar/2026/12/07/20261207T2050Z_ims.png` for the IMS radar frame at 20:50 UTC. */
export function imsRadarKey(f: Pick<ImsFrame, 'product' | 'time' | 'path'>): string {
  const { day, stamp } = stampOf(f.time)
  const ext = f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase()
  return `${IMS_RADAR_PREFIX}${day}/${stamp}_${f.product}.${ext}`
}

/** The frames of the list, oldest first; throws when the list is not the one this code knows. */
export function imsFrames(list: unknown): { frames: ImsFrame[]; radarOn: boolean } {
  const data = (list as { data?: { types?: Record<string, unknown>; rain_radar_is_active?: unknown } })?.data
  const types = data?.types
  if (!types || !Array.isArray(types.IMSRadar) || !Array.isArray(types.radar)) throw new Error('unexpected list')
  const frames: ImsFrame[] = []
  for (const [product, entries] of [['ims', types.IMSRadar], ['composite', types.radar]] as const) {
    for (const e of entries as Array<Record<string, unknown>>) {
      const path = e?.file_name, local = e?.forecast_time
      if (typeof path !== 'string' || typeof local !== 'string') continue
      if (!path.startsWith(FILE_ROOT) || path.includes('..') || !/\.(png|gif)$/i.test(path)) continue
      const time = israelToUtc(local)
      if (!Number.isFinite(time)) continue
      const status = product === 'ims' ? (/_(\d+)\.png$/i.exec(path)?.[1] ?? '') : ''
      frames.push({ product, time, path, created: typeof e.created === 'string' ? e.created : '', status })
    }
  }
  frames.sort((a, b) => a.time - b.time || a.product.localeCompare(b.product))
  return { frames, radarOn: String(data?.rain_radar_is_active) === '1' }
}

/** Composites are kept at minute 0 and 30 only. */
const wanted = (f: ImsFrame) => f.product === 'ims' || new Date(f.time).getUTCMinutes() % 30 === 0

export async function archiveImsRadar(deps: ImsRadarDeps): Promise<ImsRadarResult> {
  const res = await deps.fetch(IMS_LIST_URL, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`list HTTP ${res.status}`)
  const text = await res.text()
  const { frames, radarOn } = imsFrames(JSON.parse(text))
  const runAt = deps.now()
  await deps.bucket.put(`${IMS_RADAR_PREFIX}index/${stampOf(runAt).stamp}.json`, new TextEncoder().encode(text).buffer as ArrayBuffer, {
    httpMetadata: { contentType: 'application/json' }, customMetadata: { source: IMS_LIST_URL, fetchedAt: String(runAt) },
  })
  const newestIms = frames.filter((f) => f.product === 'ims').at(-1)?.time
  const gapMin = radarOn ? (newestIms === undefined ? Infinity : Math.round((runAt - newestIms) / 60_000)) : null
  const result: ImsRadarResult = { frames: frames.length, stored: 0, skipped: 0, failed: 0, gapMin }
  const left: Record<ImsProduct, number> = { ims: MAX_IMS_PER_RUN, composite: MAX_COMPOSITE_PER_RUN }
  // Newest first: a run takes at most an hour of frames, so after a missed run it keeps up and loses only that hour.
  const todo = frames.filter(wanted).reverse()
  const stored = await storedChecker(deps.bucket, todo.map(imsRadarKey))
  for (const f of todo) {
    const key = imsRadarKey(f)
    if (await stored(key)) { result.skipped++; continue }
    if (left[f.product] <= 0) continue
    left[f.product]--
    try {
      const img = await deps.fetch(`${IMS_ORIGIN}${f.path}`, { headers: { 'User-Agent': HEADERS['User-Agent'] },
        signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!img.ok) throw new Error(`HTTP ${img.status}`)
      const bytes = await img.arrayBuffer()
      if (!bytes.byteLength) throw new Error('empty image')
      await deps.bucket.put(key, bytes, {
        httpMetadata: { contentType: img.headers.get('Content-Type') ?? (f.path.endsWith('.gif') ? 'image/gif' : 'image/png') },
        customMetadata: { source: f.path, created: f.created, status: f.status, fetchedAt: String(deps.now()) },
      })
      result.stored++
    } catch (err) {
      result.failed++
      console.warn(`[ims-radar] ${key}: ${err}`)
    }
  }
  return result
}

/** The cron's entry: never throws, so it cannot disturb the rest of the hourly run. */
export async function imsRadarCron(bucket: RadarStore | undefined, deps: Omit<ImsRadarDeps, 'bucket'>): Promise<void> {
  if (!bucket) {
    console.warn('[ims-radar] skipped: BACKUP R2 bucket missing')
    return
  }
  try {
    const r = await archiveImsRadar({ ...deps, bucket })
    console.log(`[ims-radar] ${r.stored} stored, ${r.skipped} kept, ${r.failed} failed (${r.frames} listed)`)
    if (r.gapMin !== null && r.gapMin > IMS_GAP_MIN) console.warn(`[ims-radar] radar on but no frame for ${r.gapMin} min`)
  } catch (err) {
    console.warn(`[ims-radar] failed: ${err}`)
  }
}
