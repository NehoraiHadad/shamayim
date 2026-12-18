export interface Place {
  id: string
  nameHe: string
  regionHe: string
  lat: number
  lon: number
  timezone: string
  elevation?: number
  usesOsm?: boolean
  /** Found through Open-Meteo's geocoding, whose data is GeoNames' (the footer credits it, `ui/credits.ts`). */
  usesGeoNames?: boolean
  population?: number
  featureCode?: string
  settlementType?: string
}

export const SHADMOT_MEHOLA: Place = {
  id: 'shadmot-mehola',
  nameHe: 'שדמות מחולה',
  regionHe: 'בקעת הירדן',
  // The village's centre (by its synagogue, in the middle of its built-up area): the dot and its portrait stand here.
  lat: 32.3465,
  lon: 35.5325,
  // Ground height (Open-Meteo elevation API): lets /v1/live and /v1/normals weigh stations at the village's height.
  elevation: -175,
  timezone: 'Asia/Jerusalem',
  featureCode: 'PPL',
  settlementType: 'village',
  population: 700,
}
