/**
 * Radar archive (task R0 of docs/plans/rain-now.md): keeps RainViewer's past radar frames over Israel in R2 so they
 * can be scored against the IMS rain gauges later (shamayim-data, scripts/radar_from_r2.py and radar_score.py).
 *
 * RainViewer's free API keeps only the last ~2 h of frames (one every 10 min). Once an hour (the `25 * * * *` cron)
 * the Worker reads the index and stores, for each frame it has not kept yet, the exact tiles the offline logger
 * samples (shamayim-data scripts/radar_log.py): the two plain zoom-6 tiles over Israel's gauges, 256 px, Universal
 * Blue, smoothed, snow shown (`<host><path>/256/6/<x>/<y>/2/1_1.png`). The PNG bytes are stored unchanged (no
 * decoding here: the CPU limit), with the host, path and fetch time as metadata.
 *
 * Since 7 Dec 2026 each frame keeps the three zoom-7 tiles over Israel unsmoothed (`.../256/7/76/<y>/2/0_0.png`): what
 * the app reads for "is it raining here now" (docs/plans/rain-now-evidence.md). Since R7 (docs/plans/rain-now-next.md)
 * those are all it keeps: the smoothed zoom-6 tiles (2 Dec–8 Dec 2026) were dropped to make room for the IMS radar
 * (imsRadarArchive.ts), and the zoom-6 picture the app reads for motion and arrival is the zoom-7 one at half the scale.
 *
 * Objects: `radar/<YYYY>/<MM>/<DD>/<YYYYMMDDTHHMMZ>_7raw_<x>_<y>.png` (frame time, UTC; before 8 Dec also
 * `..._6_<x>_<y>.png`, the smoothed zoom-6 tiles) in the BACKUP bucket, 3 × 144 objects a day of 5–15 KB each.
 *
 * Budget (the free plan's 50 external fetches per invocation; R2 calls count apart, under 1,000): the hourly cron's
 * other jobs use up to 12 (IMS files 2, Open-Meteo 1, IMS regions 9); this archive one for the index and three per new
 * frame, at most MAX_FRAMES_PER_RUN frames (oldest first; normally 6 new frames an hour), so 1 + 18 = 19; the IMS radar
 * archive 1 + 12 + 2 = 15. 46 in all.
 */

const INDEX_URL = 'https://api.rainviewer.com/public/weather-maps.json'
export const RADAR_PREFIX = 'radar/'
const PX = 256
interface Tile { z: number; x: number; y: number; raw: boolean }
/** The zoom-7 unsmoothed tiles over every IMS rain gauge. */
export const RADAR_TILES: ReadonlyArray<Tile> = [
  { z: 7, x: 76, y: 51, raw: true }, { z: 7, x: 76, y: 52, raw: true }, { z: 7, x: 76, y: 53, raw: true },
]
export const MAX_FRAMES_PER_RUN = 6
const TIMEOUT_MS = 15_000

export interface RadarStore {
  head(key: string): Promise<unknown | null>
  put(key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string }; customMetadata: Record<string, string> }): Promise<unknown>
  /** R2's listing; when present, a run lists each day's folder once instead of asking `head` for every object. */
  list?(options: { prefix: string; cursor?: string; limit?: number }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>
}

/** Pages of a listing read at most (1,000 keys each; a day holds ~430 RainViewer or ~360 IMS objects). */
const MAX_LIST_PAGES = 3

/**
 * Whether each object is already stored, asked once per day folder with `list` (1–2 R2 calls a run instead of the
 * ~40 `head`s of RainViewer's 13 frames × 3 tiles, or the IMS radar's ~28); `head` for each key when the store cannot
 * list or a listing fails.
 */
export async function storedChecker(bucket: RadarStore, keys: string[]): Promise<(key: string) => Promise<boolean>> {
  const byHead = async (key: string) => Boolean(await bucket.head(key))
  if (!bucket.list) return byHead
  const folders = [...new Set(keys.map((k) => k.slice(0, k.lastIndexOf('/') + 1)))]
  const known = new Set<string>()
  try {
    for (const prefix of folders) {
      let cursor: string | undefined
      for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const listed = await bucket.list({ prefix, cursor, limit: 1000 })
        for (const o of listed.objects) known.add(o.key)
        if (!listed.truncated) { cursor = undefined; break }
        cursor = listed.cursor
      }
      if (cursor !== undefined) return byHead // longer than expected: do not trust a partial list
    }
  } catch (err) {
    console.warn(`[radar-archive] list failed, asking each object: ${err}`)
    return byHead
  }
  return async (key: string) => known.has(key)
}

export interface RadarDeps {
  bucket: RadarStore
  fetch: typeof fetch
  now: () => number
}

export interface RadarResult {
  frames: number
  stored: number
  skipped: number
  failed: number
}

interface Frame {
  time: number
  path: string
}

/** `radar/2026/12/02/20261202T0820Z_6_38_25.png` for the frame at 2026-12-02 08:20 UTC. */
export function radarKey(frameTime: number, z: number, x: number, y: number, raw = false): string {
  const iso = new Date(frameTime * 1000).toISOString()
  const [yyyy, mm, dd] = [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)]
  const stamp = `${yyyy}${mm}${dd}T${iso.slice(11, 13)}${iso.slice(14, 16)}Z`
  return `${RADAR_PREFIX}${yyyy}/${mm}/${dd}/${stamp}_${z}${raw ? 'raw' : ''}_${x}_${y}.png`
}

function pastFrames(index: unknown): { host: string; frames: Frame[] } {
  const body = index as { host?: unknown; radar?: { past?: unknown } }
  if (typeof body?.host !== 'string' || !Array.isArray(body.radar?.past)) throw new Error('unexpected index')
  const frames = (body.radar.past as Frame[])
    .filter((f) => Number.isInteger(f?.time) && typeof f?.path === 'string' && f.path.startsWith('/'))
    .sort((a, b) => a.time - b.time)
  return { host: body.host, frames }
}

/** Stores the frames not yet archived; a failed tile is left for the next run (the frame stays in the index ~2 h). */
export async function archiveRadar(deps: RadarDeps): Promise<RadarResult> {
  const res = await deps.fetch(INDEX_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`index HTTP ${res.status}`)
  const { host, frames } = pastFrames(await res.json())
  const result: RadarResult = { frames: frames.length, stored: 0, skipped: 0, failed: 0 }
  const stored = await storedChecker(deps.bucket,
    frames.flatMap((f) => RADAR_TILES.map((t) => radarKey(f.time, t.z, t.x, t.y, t.raw))))
  let fetchedFrames = 0
  for (const frame of frames) {
    const missing: Array<Tile & { key: string }> = []
    for (const tile of RADAR_TILES) {
      const key = radarKey(frame.time, tile.z, tile.x, tile.y, tile.raw)
      if (await stored(key)) result.skipped++
      else missing.push({ ...tile, key })
    }
    if (!missing.length) continue
    if (fetchedFrames >= MAX_FRAMES_PER_RUN) break
    fetchedFrames++
    for (const { key, z, x, y, raw } of missing) {
      const path = `${frame.path}/${PX}/${z}/${x}/${y}/2/${raw ? '0_0' : '1_1'}.png`
      try {
        const tile = await deps.fetch(`${host}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
        if (!tile.ok) throw new Error(`HTTP ${tile.status}`)
        const bytes = await tile.arrayBuffer()
        if (!bytes.byteLength) throw new Error('empty tile')
        await deps.bucket.put(key, bytes, {
          httpMetadata: { contentType: tile.headers.get('Content-Type') ?? 'image/png' },
          customMetadata: { host, path, fetchedAt: String(deps.now()) },
        })
        result.stored++
      } catch (err) {
        result.failed++
        console.warn(`[radar-archive] ${key}: ${err}`)
      }
    }
  }
  return result
}

/** The cron's entry: never throws, so it cannot disturb the rest of the hourly run. */
export async function radarCron(bucket: RadarStore | undefined, deps: Omit<RadarDeps, 'bucket'>): Promise<void> {
  if (!bucket) {
    console.warn('[radar-archive] skipped: BACKUP R2 bucket missing')
    return
  }
  try {
    const r = await archiveRadar({ ...deps, bucket })
    console.log(`[radar-archive] ${r.stored} stored, ${r.skipped} kept, ${r.failed} failed (${r.frames} frames)`)
  } catch (err) {
    console.warn(`[radar-archive] failed: ${err}`)
  }
}
