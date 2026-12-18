import type { LandCover } from './landData'
import type { NearLandGrid } from './nearTypes'

/** Provenance tag carried on every land measurement or fallback value. */
export type LandSource =
  | `s2:${string}` | `s2-mean:${string}` | `gibs:${string}` | `open-meteo:${string}` | 'climatology'

/** Physical climate regime derived from coordinate-indexed Köppen–Geiger + elevation, never place names. */
export type ClimateZone =
  | 'arid' | 'semiarid' | 'mediterranean' | 'humid-subtropical' | 'temperate' | 'continental' | 'tropical' | 'alpine'

export type { AcquisitionMeta, NearCell, NearLandGrid } from './nearTypes'

/** Far-field NASA GIBS grid (±60 km at 2 km steps) for panorama land tens of km out. */
export interface FarLandGrid {
  /** Rolling 8-day NDVI composite date (YYYY-MM-DD), or null if RGB-only. */
  date: string | null
  source: `gibs:${string}` | null
  /** Optional 8-day surface reflectance true-colour composite date (YYYY-MM-DD). */
  rgbDate?: string
  rgbSource?: `gibs:${string}`
  fetchedAt: number
  lat: number
  lon: number
  reachKm: number
  stepKm: number
  size: number
  ndvi: Float32Array
  rgb?: Uint8Array
}

/** Recent liquid precipitation, snowfall and soil moisture summary from Open-Meteo (`/v1/land-weather`). */
export interface RecentLandWeather {
  date: string
  source: `open-meteo:${string}`
  fetchedAt: number
  /** Total liquid rain (mm) over the past 14, 30 and 60 completed local days, or null when missing. */
  precip14dMm: number | null
  precip30dMm: number | null
  precip60dMm: number | null
  /** Fraction `[0, 1]` of completed days with valid precipitation observations in each window. */
  precipCoverage14d: number
  precipCoverage30d: number
  precipCoverage60d: number
  /** Total snowfall (cm) over the past 14 completed local days, or null if absent. */
  snowfall14dCm: number | null
  /** Whole days since the last completed day with ≥ 1 mm liquid rain, or null if dry/unavailable. */
  daysSinceRain: number | null
  soilMoistureTop: number | null
  soilMoistureRoot: number | null
}

/** Combined living-land data bundle held per place (fields stay null until loaded). */
export interface LandData {
  cover: LandCover | null
  near: NearLandGrid | null
  far: FarLandGrid | null
  weather: RecentLandWeather | null
}
