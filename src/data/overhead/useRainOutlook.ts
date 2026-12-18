import { useEffect, useMemo, useState } from 'react'
import { outlookNow, type RadarOutlook } from '../../domain/outlookNow'
import { NO_ECHO, type HereEcho } from '../../domain/rainNow'
import { bandOfDbz, rainOutlook, type EchoGrid } from '../../domain/rainNowcast'
import { forcedRain } from '../../ui/devParams'
import { echoOf } from './radarColour'
import { readCoverage } from './radarCoverage'
import { parseRadarIndex, RAINVIEWER_INDEX, type RadarIndex } from './sources'

interface Site { lat: number; lon: number }

const ZOOM = 6
const PX = 256
/** 2 px per cell: ~4 km cells over a ~530 km square, fine enough to time rain to ~10 minutes. */
const CELL_PX = 2
/** The fine picture: zoom 7 (~1 km pixels, the free tier's finest), of which ±HERE_PX pixels round the place are kept. */
const HERE_ZOOM = 7
const HERE_PX = 30
const APART_MIN = 30
const REFRESH_MS = 5 * 60_000
/** A whole read (the index, then its images at once) gives up after this: a hung host never stacks reads. */
const READ_TIMEOUT_MS = 15_000

const metresPerPx = (lat: number, zoom: number) => (156_543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom

/**
 * One RainViewer image centred on the place, unsmoothed (`0_0`: RainViewer's smoothing spreads a shower into a faint
 * halo round it, read as rain where none falls), as dBZ per pixel (NO_ECHO where none).
 */
async function dbzImage(index: RadarIndex, path: string, site: Site, zoom: number, signal: AbortSignal): Promise<Int8Array | null> {
  const url = `${index.host}${path}/${PX}/${zoom}/${site.lat.toFixed(4)}/${site.lon.toFixed(4)}/2/0_0.png`
  const res = await fetch(url, { signal })
  if (!res.ok) return null
  const bitmap = await createImageBitmap(await res.blob())
  const ctx = new OffscreenCanvas(PX, PX).getContext('2d')
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0, PX, PX)
  const px = ctx.getImageData(0, 0, PX, PX).data
  const out = new Int8Array(PX * PX).fill(NO_ECHO)
  for (let i = 0; i < px.length; i += 4) {
    const echo = echoOf(px[i], px[i + 1], px[i + 2], px[i + 3])
    if (echo) out[i / 4] = Math.max(-127, Math.min(127, echo.dbz))
  }
  return out
}

/** The wide picture (zoom 6) → an echo grid of bands, each cell its strongest pixel's (`bandOfDbz`). */
export function gridOf(dbz: Int8Array, lat: number): EchoGrid {
  const size = PX / CELL_PX
  const cells = new Uint8Array(size * size)
  for (let p = 0; p < dbz.length; p++) {
    if (dbz[p] === NO_ECHO) continue
    const cell = Math.floor(Math.floor(p / PX) / CELL_PX) * size + Math.floor((p % PX) / CELL_PX)
    cells[cell] = Math.max(cells[cell], bandOfDbz(dbz[p]))
  }
  return { size, kmPerCell: (metresPerPx(lat, ZOOM) * CELL_PX) / 1000, cells }
}

/** The fine picture (zoom 7) → the square of ±HERE_PX pixels round the place (pixel 128 is the place, as at zoom 6). */
export function hereOf(dbz: Int8Array, lat: number): HereEcho {
  const size = 2 * HERE_PX + 1
  const out = new Int8Array(size * size)
  const c = PX / 2
  for (let y = 0; y < size; y++) out.set(dbz.subarray((c - HERE_PX + y) * PX + c - HERE_PX, (c - HERE_PX + y) * PX + c + HERE_PX + 1), y * size)
  return { size, kmPerPx: metresPerPx(lat, HERE_ZOOM) / 1000, dbz: out }
}

/** Wide grids already read for one place, by frame path (a frame's image never changes once published). */
export type GridCache = Map<string, EchoGrid>

async function echoGrid(index: RadarIndex, path: string, site: Site, signal: AbortSignal, cache?: GridCache): Promise<EchoGrid | null> {
  const known = cache?.get(`${index.host}${path}`)
  if (known) return known
  const dbz = await dbzImage(index, path, site, ZOOM, signal)
  const grid = dbz && gridOf(dbz, site.lat)
  if (grid && cache) cache.set(`${index.host}${path}`, grid)
  return grid
}

/**
 * Reads the two radar frames and returns the outlook at the newest frame's time; null when there are no frames. With a
 * `cache` (one place's), a wide grid read before is not fetched again: the older frame is usually last read's newest.
 */
export async function readOutlook(site: Site, signal: AbortSignal, cache?: GridCache): Promise<RadarOutlook | null> {
  const index = parseRadarIndex(await (await fetch(RAINVIEWER_INDEX, { signal })).json())
  const newest = index.frames.at(-1)
  if (!newest) return null
  const older = [...index.frames].reverse().find((f) => newest.time - f.time >= APART_MIN * 60_000) ?? null
  const [a, b, fine, covered] = await Promise.all([
    older ? echoGrid(index, older.path, site, signal, cache) : null,
    echoGrid(index, newest.path, site, signal, cache),
    // The fine picture only decides "raining here now" (domain/rainNow.ts); without it the grid stands in.
    dbzImage(index, newest.path, site, HERE_ZOOM, signal).catch(() => null),
    // Unknown coverage only withholds the dry verdict on "now" (domain/observedRain.ts); the outlook stands.
    readCoverage(index.host, site, signal).catch(() => null),
  ])
  if (!b) return null
  // Only the frames still in use are kept.
  if (cache) for (const path of cache.keys()) if (path !== `${index.host}${newest.path}` && path !== `${index.host}${older?.path}`) cache.delete(path)
  const apart = older ? (newest.time - older.time) / 60_000 : APART_MIN
  return { ...rainOutlook(a, b, apart), at: newest.time, grid: b, ...(covered === null ? {} : { covered }),
    ...(fine ? { here: hereOf(fine, site.lat) } : {}) }
}

/**
 * The radar's view of rain around the place: the newest RainViewer frame (wide and fine) and the one half an hour
 * before, three small images every five minutes while the page is shown (the older frame's grid is usually kept from
 * the last read). Aged every minute, so times count from now; null while unknown, and again once
 * the newest frame is over 45 minutes old (offline, or the radar stopped): the page then says nothing rather than guess.
 */
export function useRainOutlook(site: Site): RadarOutlook | null {
  const { lat, lon } = site
  const key = `${lat},${lon}`
  const [seen, setSeen] = useState<{ key: string; outlook: RadarOutlook } | null>(null)
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    const rain = import.meta.env.DEV ? forcedRain() : null
    if (!rain && (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined')) return
    const ctrl = new AbortController()
    const grids: GridCache = new Map()
    const read = import.meta.env.DEV && rain
      ? async () => import('./syntheticRain').then((m) => m.syntheticOutlook(m.parseRain(rain), lat, Date.now()))
      : () => readOutlook({ lat, lon }, AbortSignal.any([ctrl.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]), grids)
    // One read at a time, and none while the page is hidden: a background tab reads again when it is shown.
    let busy = false
    const run = async () => {
      if (busy || document.hidden) return
      busy = true
      try {
        const outlook = await read()
        if (outlook && !ctrl.signal.aborted) setSeen({ key: `${lat},${lon}`, outlook })
      } catch { /* offline, blocked or timed out: keep the last outlook until it is too old */ } finally { busy = false }
      if (!ctrl.signal.aborted) setClock(Date.now())
    }
    void run()
    const id = setInterval(run, REFRESH_MS)
    const tick = setInterval(() => { if (!document.hidden) setClock(Date.now()) }, 60_000)
    const onVisible = () => { if (!document.hidden) { setClock(Date.now()); void run() } }
    document.addEventListener('visibilitychange', onVisible)
    return () => { ctrl.abort(); clearInterval(id); clearInterval(tick); document.removeEventListener('visibilitychange', onVisible) }
  }, [lat, lon])
  return useMemo(() => (seen?.key === key ? outlookNow(seen.outlook, clock) : null), [seen, key, clock])
}
