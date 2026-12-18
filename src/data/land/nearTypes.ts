/**
 * The near-field Sentinel-2 grid's types, apart from `types.ts` so the Worker (`worker/src/landNear.ts`) can build
 * the grid without the app's browser-only modules.
 */

/** Acquisition date of one contributing Sentinel-2 STAC granule (`YYYY-MM-DD`, UTC). */
export interface AcquisitionMeta { date: string }

/** Near-field Sentinel-2 L2A grid (±5 km at 100 m steps) in its native UTM projection. */
export interface NearLandGrid {
  /** Newest contributing acquisition date (`YYYY-MM-DD`). */
  date: string
  source: `s2:${string}`
  fetchedAt: number
  lat: number
  lon: number
  /** Home UTM CRS in which the metric grid is aligned (eliminates meridian-convergence drift). */
  utmZone: number
  utmSouth: boolean
  /** West edge (easting, m) and north edge (northing, m) of cell `(0, 0)` in `(utmZone, utmSouth)`. */
  originE: number
  originN: number
  reachM: number
  stepM: number
  size: number
  /** Area-weighted mean valid-ground sRGB bytes (`size * size * 3`), 0 when no valid RGB pixel. */
  rgb: Uint8Array
  /** Area-weighted mean valid-ground NDVI `[-1, 1]` (`size * size`), NaN when unavailable. */
  ndvi: Float32Array
  /** Area-weighted mean valid-ground NDSI `[-1, 1]` (`size * size`), NaN when unavailable. */
  ndsi: Float32Array
  /** Observed snow fraction from SCL class 11 among valid non-water pixels (`[0, 1]`, NaN when unknown). */
  snow: Float32Array
  /** Area-weighted SCL-valid and per-measurement support fractions `[0, 1]`. */
  valid: Float32Array
  rgbValid: Float32Array
  ndviValid: Float32Array
  ndsiValid: Float32Array
  /** Contributing granules; per-channel `*AcqIndex[i]` indexes here (`255` = none). */
  acquisitions: AcquisitionMeta[]
  /** RGB contributor index into `acquisitions` (`255` = none). */
  acqIndex: Uint8Array
  ndviAcqIndex: Uint8Array
  ndsiAcqIndex: Uint8Array
  snowAcqIndex: Uint8Array
}

/** One sampled cell from a `NearLandGrid`, with independent per-measurement validity and dates. */
export interface NearCell {
  rgb: [number, number, number] | null
  ndvi: number | null
  ndsi: number | null
  snow: number | null
  valid: number
  rgbValid: number
  ndviValid: number
  ndsiValid: number
  date: string
  source: `s2:${string}`
  rgbDate: string | null
  rgbSource: `s2:${string}` | null
  ndviDate: string | null
  ndviSource: `s2:${string}` | null
  ndsiDate: string | null
  ndsiSource: `s2:${string}` | null
  snowDate: string | null
  snowSource: `s2:${string}` | null
}
