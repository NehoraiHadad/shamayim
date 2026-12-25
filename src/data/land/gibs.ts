import type { Coordinate } from '../landmarks/project'
import { tilesAround, tileXY } from '../terrain/dem'
import { decodeGibsNdviTile, defaultDecodeJpeg, type DecodedRgbTile } from './gibsDecode'
import type { FarLandGrid } from './types'

/**
 * Far-field land observations (±60 km) from NASA GIBS WMTS (NASA EOSDIS public domain,
 * `Access-Control-Allow-Origin: *`). NDVI and 8-day SR RGB are fetched and validated independently
 * so blank 200 tiles, single missing tiles or one failing layer never discard sibling data.
 */
export const GIBS_WMTS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best'
export const MODIS_NDVI_LAYER = 'MODIS_Terra_NDVI_8Day'
export const MODIS_SR_LAYER = 'MODIS_Terra_L3_SurfaceReflectance_Bands143_8Day'
export const GIBS_ZOOM = 8
export const FAR_REACH_KM = 60
export const FAR_STEP_KM = 2
const TILE = 256
/** Candidate days back for the rolling 8-day NDVI, newest first. */
export const NDVI_DAYS_BACK = [2, 4, 7, 11, 15, 19, 23]

export interface FarFetchDeps {
  fetchImpl?: typeof fetch
  decodeJpeg?: (b: Uint8Array, exp?: { width: number; height: number }) => Promise<DecodedRgbTile | null>
  /** Dates known to be missing (default: the page's own, kept in localStorage; a fresh one with a custom fetch). */
  missing?: MissingDates
}

/**
 * Dates a layer does not have yet (the place's own tile 404: the composite is not published), so later places and refreshes skip
 * them instead of asking for each tile again (~24 404s per first open, measured 18 Dec 2026). Remembered for 6 hours:
 * GIBS publishes a composite days after its period, and a date missing now may be there later.
 */
export interface MissingDates { has(layer: string, date: string): boolean; add(layer: string, date: string): void }
const MISSING_MS = 6 * 3_600_000
const MISSING_KEY = 'shamayim-gibs-missing-v1'

export function createMissingDates(store: Pick<Storage, 'getItem' | 'setItem'> | null = null, now = Date.now): MissingDates {
  let seen: Record<string, number> = {}
  try { seen = JSON.parse(store?.getItem(MISSING_KEY) ?? '{}') as Record<string, number> } catch { seen = {} }
  const fresh = (at: number | undefined) => typeof at === 'number' && now() - at >= 0 && now() - at < MISSING_MS
  return {
    has: (layer, date) => fresh(seen[`${layer}/${date}`]),
    add: (layer, date) => {
      for (const [k, at] of Object.entries(seen)) if (!fresh(at)) delete seen[k]
      seen[`${layer}/${date}`] = now()
      try { store?.setItem(MISSING_KEY, JSON.stringify(seen)) } catch { /* storage full or off: memory only */ }
    },
  }
}

let pageMissing: MissingDates | null = null
function pageMissingDates(): MissingDates {
  if (!pageMissing) {
    let store: Storage | null = null
    try { store = typeof localStorage === 'undefined' ? null : localStorage } catch { store = null }
    pageMissing = createMissingDates(store)
  }
  return pageMissing
}
export interface FarSample {
  ndvi: number | null; ndviSource: `gibs:${string}` | null; ndviDate: string | null
  rgb: [number, number, number] | null; rgbSource: `gibs:${string}` | null; rgbDate: string | null
}
export interface FarCellSample extends FarSample { row: number; col: number; idx: number }

export const gibsNdviUrl = (date: string, z: number, row: number, col: number): string =>
  `${GIBS_WMTS}/${MODIS_NDVI_LAYER}/default/${date}/GoogleMapsCompatible_Level9/${z}/${row}/${col}.png`

export const gibsSrUrl = (date: string, z: number, row: number, col: number): string =>
  `${GIBS_WMTS}/${MODIS_SR_LAYER}/default/${date}/GoogleMapsCompatible_Level8/${z}/${row}/${col}.jpeg`

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Candidate 8-day DOY-aligned dates (`DOY = 1 + 8k`) on or before `now - 8d`, newest first. */
export function srCompositeDates(now: Date, count = 3): string[] {
  const out: string[] = []
  let ms = now.getTime() - 8 * 86_400_000
  for (let i = 0; i < count; i++) {
    const d = new Date(ms), jan1 = Date.UTC(d.getUTCFullYear(), 0, 1)
    const doy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - jan1) / 86_400_000)
    const aligned = jan1 + Math.floor(doy / 8) * 8 * 86_400_000
    out.push(isoDate(aligned)); ms = aligned - 86_400_000
  }
  return out
}

interface FootprintIndex { key: string; pIdx: number; outIdx: number }

function buildFootprintIndex(place: Coordinate, size: number): FootprintIndex[] {
  const out: FootprintIndex[] = [], cosLat = Math.cos((place.lat * Math.PI) / 180)
  for (let row = 0; row < size; row++) {
    const lat = place.lat + (FAR_REACH_KM - (row + 0.5) * FAR_STEP_KM) / 111.32
    for (let col = 0; col < size; col++) {
      const lon = place.lon + ((col + 0.5) * FAR_STEP_KM - FAR_REACH_KM) / (111.32 * cosLat)
      const pt = tileXY(lat, lon, GIBS_ZOOM), tx = Math.floor(pt.x), ty = Math.floor(pt.y)
      const px = Math.min(TILE - 1, Math.floor((pt.x - tx) * TILE)), py = Math.min(TILE - 1, Math.floor((pt.y - ty) * TILE))
      out.push({ key: `${tx}/${ty}`, pIdx: py * TILE + px, outIdx: row * size + col })
    }
  }
  return out
}

async function fetchLayer<T, G>(
  layer: string, home: string, keys: string[], dates: string[], urlOf: (date: string, row: number, col: number) => string,
  decode: (bytes: Uint8Array) => Promise<T | null>,
  sample: (tiles: Map<string, T>) => { grid: G; validCount: number },
  fetchImpl: typeof fetch, missing: MissingDates, signal?: AbortSignal,
): Promise<{ date: string; grid: G } | null> {
  for (const date of dates) {
    if (missing.has(layer, date)) continue
    const tiles = new Map<string, T>()
    let notFound = 0
    const load = async (key: string) => {
      const [col, row] = key.split('/').map(Number)
      try {
        const res = await fetchImpl(urlOf(date, row, col), { signal })
        if (res.status === 404) notFound++
        if (!res.ok) return
        const decoded = await decode(new Uint8Array(await res.arrayBuffer()))
        if (decoded) tiles.set(key, decoded)
      } catch (err) { if (signal?.aborted) throw err }
    }
    // The place's own tile first: a composite not published yet has none, and the others need not be asked for.
    await load(home)
    if (notFound) { missing.add(layer, date); continue }
    await Promise.all(keys.map((key) => key === home ? undefined : load(key)))
    if (tiles.size === 0) continue
    const sampled = sample(tiles)
    if (sampled.validCount > 0) return { date, grid: sampled.grid }
  }
  return null
}

/** Fetches far-field GIBS 8-day NDVI and 8-day surface reflectance RGB independently over ±60 km. */
export async function fetchFarLand(
  place: Coordinate, signal?: AbortSignal, now = new Date(), deps: FarFetchDeps = {},
): Promise<FarLandGrid | null> {
  const fetchImpl = deps.fetchImpl ?? fetch, decodeJpeg = deps.decodeJpeg ?? defaultDecodeJpeg
  const missing = deps.missing ?? (deps.fetchImpl ? createMissingDates() : pageMissingDates())
  const keys = tilesAround(place.lat, place.lon, FAR_REACH_KM, GIBS_ZOOM)
  const own = tileXY(place.lat, place.lon, GIBS_ZOOM), home = `${Math.floor(own.x)}/${Math.floor(own.y)}`
  const size = Math.round((2 * FAR_REACH_KM) / FAR_STEP_KM)
  const index = buildFootprintIndex(place, size)
  // The rolling 8-day NDVI is published 1–3 weeks late (18 Dec 2026: newest day 1 Dec, 17 days back), so 2–7 days
  // back alone never found one. Dates not there yet are asked once per 6 hours (`MissingDates`).
  const ndviDates = NDVI_DAYS_BACK.map((d) => isoDate(now.getTime() - d * 86_400_000))
  const sampleNdvi = (tiles: Map<string, Float32Array>) => {
    const grid = new Float32Array(size * size).fill(Number.NaN)
    let validCount = 0
    for (const { key, pIdx, outIdx } of index) {
      const t = tiles.get(key)
      if (t && Number.isFinite(t[pIdx])) { grid[outIdx] = t[pIdx]; validCount++ }
    }
    return { grid, validCount }
  }
  const sampleRgb = (tiles: Map<string, Uint8Array>) => {
    const grid = new Uint8Array(size * size * 3)
    let validCount = 0
    for (const { key, pIdx, outIdx } of index) {
      const t = tiles.get(key)
      if (!t) continue
      const si = pIdx * 3, r = t[si], g = t[si + 1], b = t[si + 2]
      if (r || g || b) { const oi = outIdx * 3; grid[oi] = r; grid[oi + 1] = g; grid[oi + 2] = b; validCount++ }
    }
    return { grid, validCount }
  }
  const decodeNdvi256 = async (b: Uint8Array) => { const t = await decodeGibsNdviTile(b); return t.width === TILE && t.height === TILE ? t.data : null }
  const decodeRgb256 = async (b: Uint8Array) => { const t = await decodeJpeg(b, { width: TILE, height: TILE }); return t && t.width === TILE && t.height === TILE && t.data.length === TILE * TILE * 3 ? t.data : null }
  const safe = <R>(p: Promise<R | null>) => p.catch((err) => { if (signal?.aborted) throw err; return null })
  const [ndviLayer, srLayer] = await Promise.all([
    safe(fetchLayer(MODIS_NDVI_LAYER, home, keys, ndviDates, (d, r, c) => gibsNdviUrl(d, GIBS_ZOOM, r, c), decodeNdvi256, sampleNdvi, fetchImpl, missing, signal)),
    safe(fetchLayer(MODIS_SR_LAYER, home, keys, srCompositeDates(now), (d, r, c) => gibsSrUrl(d, GIBS_ZOOM, r, c), decodeRgb256, sampleRgb, fetchImpl, missing, signal)),
  ])
  if (!ndviLayer && !srLayer) return null
  return {
    date: ndviLayer?.date ?? null, source: ndviLayer ? `gibs:${ndviLayer.date}` : null,
    ...(srLayer ? { rgbDate: srLayer.date, rgbSource: `gibs:${srLayer.date}` as const, rgb: srLayer.grid } : {}),
    fetchedAt: now.getTime(), lat: place.lat, lon: place.lon, reachKm: FAR_REACH_KM, stepKm: FAR_STEP_KM, size,
    ndvi: ndviLayer?.grid ?? new Float32Array(size * size).fill(Number.NaN),
  }
}

/** Samples the far-field GIBS grid at `(lat, lon)` with cell indices, or null outside ±60 km / nodata. */
export function farCellAt(grid: FarLandGrid, lat: number, lon: number): FarCellSample | null {
  const nKm = (lat - grid.lat) * 111.32, eKm = (lon - grid.lon) * 111.32 * Math.cos((grid.lat * Math.PI) / 180)
  const col = Math.floor((eKm + grid.reachKm) / grid.stepKm), row = Math.floor((grid.reachKm - nKm) / grid.stepKm)
  if (row < 0 || col < 0 || row >= grid.size || col >= grid.size) return null
  const idx = row * grid.size + col, v = grid.ndvi[idx], o = idx * 3
  const ndvi = grid.source && Number.isFinite(v) ? v : null
  const rgb: [number, number, number] | null = grid.rgb && grid.rgbSource && (grid.rgb[o] || grid.rgb[o + 1] || grid.rgb[o + 2])
    ? [grid.rgb[o], grid.rgb[o + 1], grid.rgb[o + 2]] : null
  if (ndvi === null && rgb === null) return null
  return {
    row, col, idx,
    ndvi, ndviSource: ndvi !== null ? grid.source : null, ndviDate: ndvi !== null ? grid.date : null,
    rgb, rgbSource: rgb !== null ? (grid.rgbSource ?? null) : null, rgbDate: rgb !== null ? (grid.rgbDate ?? null) : null,
  }
}

export const farAt = (grid: FarLandGrid, lat: number, lon: number): FarSample | null => farCellAt(grid, lat, lon)
