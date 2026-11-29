/**
 * Where the radar network has data: RainViewer's coverage map, opaque where no radar reaches and clear where one does.
 * A dry radar picture is evidence of no rain only where a radar looks (domain/observedRain.ts); outside, transparent
 * pixels in the rain frames mean "no data", not "dry".
 */

/** Zoom 7: ~1 km pixels at Israel's latitude, the free tier's finest. */
const ZOOM = 7
const PX = 256
/** Checked this far round the place: the dry verdict's 15 km (domain/observedRain.ts) and one ~4 km radar cell more. */
export const COVERAGE_KM = 20
/** Coverage pixels at least this opaque are outside the network. */
const OPAQUE = 128

export interface TileBox { x: number; y: number }

/** The place as global Web Mercator pixels at ZOOM, and the radius `km` in those pixels. */
function globalPixels(lat: number, lon: number, km: number) {
  const n = PX * 2 ** ZOOM
  const rad = (lat * Math.PI) / 180
  const gx = ((lon + 180) / 360) * n
  const gy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
  const metresPerPx = (156_543.03 * Math.cos(rad)) / 2 ** ZOOM
  return { gx, gy, r: (km * 1000) / metresPerPx }
}

/** The coverage tiles a circle of `km` round the place touches (one to four). */
export function coverageTiles(lat: number, lon: number, km = COVERAGE_KM): TileBox[] {
  const { gx, gy, r } = globalPixels(lat, lon, km)
  const tiles: TileBox[] = []
  for (let y = Math.floor((gy - r) / PX); y <= Math.floor((gy + r) / PX); y++)
    for (let x = Math.floor((gx - r) / PX); x <= Math.floor((gx + r) / PX); x++) tiles.push({ x, y })
  return tiles
}

export const coverageUrl = (host: string, t: TileBox) => `${host}/v2/coverage/0/${PX}/${ZOOM}/${t.x}/${t.y}/0/0_0.png`

/**
 * True when every coverage pixel within `km` of the place is clear (a radar sees it). `alphaAt` reads the coverage
 * alpha (0–255) of one pixel of one of `coverageTiles`, or null when that tile is unknown: then the answer is null.
 */
export function coveredAround(lat: number, lon: number, alphaAt: (tile: TileBox, px: number, py: number) => number | null,
  km = COVERAGE_KM): boolean | null {
  const { gx, gy, r } = globalPixels(lat, lon, km)
  for (let y = Math.floor(gy - r); y <= Math.ceil(gy + r); y++)
    for (let x = Math.floor(gx - r); x <= Math.ceil(gx + r); x++) {
      if ((x + 0.5 - gx) ** 2 + (y + 0.5 - gy) ** 2 > r * r) continue
      const alpha = alphaAt({ x: Math.floor(x / PX), y: Math.floor(y / PX) }, x - Math.floor(x / PX) * PX, y - Math.floor(y / PX) * PX)
      if (alpha === null) return null
      if (alpha >= OPAQUE) return false
    }
  return true
}

const seen = new Map<string, boolean>()

/** Reads (once per place and session) whether the radar sees all round it; null when the map cannot be read. */
export async function readCoverage(host: string, site: { lat: number; lon: number }, signal: AbortSignal): Promise<boolean | null> {
  const key = `${site.lat.toFixed(4)},${site.lon.toFixed(4)}`
  const known = seen.get(key)
  if (known !== undefined) return known
  const tiles = coverageTiles(site.lat, site.lon)
  const alphas = await Promise.all(tiles.map(async (t) => {
    const res = await fetch(coverageUrl(host, t), { signal })
    if (!res.ok) return null
    const bitmap = await createImageBitmap(await res.blob())
    const ctx = new OffscreenCanvas(PX, PX).getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0, PX, PX)
    return ctx.getImageData(0, 0, PX, PX).data
  }))
  const covered = coveredAround(site.lat, site.lon, (tile, px, py) => {
    const data = alphas[tiles.findIndex((t) => t.x === tile.x && t.y === tile.y)]
    return data ? data[(py * PX + px) * 4 + 3] : null
  })
  if (covered !== null) seen.set(key, covered)
  return covered
}
