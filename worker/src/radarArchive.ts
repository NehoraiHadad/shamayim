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
 * Objects: `radar/<YYYY>/<MM>/<DD>/<YYYYMMDDTHHMMZ>_<z>_<x>_<y>.png` (frame time, UTC) in the BACKUP bucket, about
 * 2 × 144 objects a day of 5–15 KB each (up to ~100 MB a month, against R2's free 10 GB): no retention yet.
 *
 * Budget: the hourly cron already uses up to 12 fetches (IMS files 2, Open-Meteo 1, IMS regions 9). This adds one for
 * the index and two per new frame, at most MAX_FRAMES_PER_RUN frames (oldest first, so nothing falls out of the
 * ~2 h window: normally 6 new frames an hour), so at most 1 + 16 = 17 more, 29 in all under the free plan's 50.
 */

const INDEX_URL = 'https://api.rainviewer.com/public/weather-maps.json'
export const RADAR_PREFIX = 'radar/'
const ZOOM = 6
const PX = 256
/** The zoom-6 tiles holding every IMS rain gauge and the app's 5-cell footprint around it (radar_log.py). */
export const RADAR_TILES: ReadonlyArray<readonly [x: number, y: number]> = [[38, 25], [38, 26]]
export const MAX_FRAMES_PER_RUN = 8
const TIMEOUT_MS = 15_000

export interface RadarStore {
  head(key: string): Promise<unknown | null>
  put(key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string }; customMetadata: Record<string, string> }): Promise<unknown>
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
export function radarKey(frameTime: number, z: number, x: number, y: number): string {
  const iso = new Date(frameTime * 1000).toISOString()
  const [yyyy, mm, dd] = [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)]
  const stamp = `${yyyy}${mm}${dd}T${iso.slice(11, 13)}${iso.slice(14, 16)}Z`
  return `${RADAR_PREFIX}${yyyy}/${mm}/${dd}/${stamp}_${z}_${x}_${y}.png`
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
  let fetchedFrames = 0
  for (const frame of frames) {
    const missing: Array<{ key: string; x: number; y: number }> = []
    for (const [x, y] of RADAR_TILES) {
      const key = radarKey(frame.time, ZOOM, x, y)
      if (await deps.bucket.head(key)) result.skipped++
      else missing.push({ key, x, y })
    }
    if (!missing.length) continue
    if (fetchedFrames >= MAX_FRAMES_PER_RUN) break
    fetchedFrames++
    for (const { key, x, y } of missing) {
      const path = `${frame.path}/${PX}/${ZOOM}/${x}/${y}/2/1_1.png`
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
