import type { ForecastFallback } from '../../domain/types'

const IMS_NAME_MAX = 40

/** Any finite number in the answer's hourly column `key` (absent, empty or all null: false). */
function hasValues(raw: Record<string, unknown>, key: string): boolean {
  const hourly = raw.hourly
  if (!hourly || typeof hourly !== 'object') return false
  const values = (hourly as Record<string, unknown>)[key]
  return Array.isArray(values) && values.some((v) => typeof v === 'number' && Number.isFinite(v))
}

/**
 * The Worker's backup answer (docs/plans/forecast-fallback.md): top-level `source: "met-norway"`, and `sourceIms` when an
 * IMS city forecast gave the rain chance and gusts. Null for an ordinary Open-Meteo answer or anything unrecognised.
 */
export function mapFallback(input: unknown): ForecastFallback | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const raw = input as Record<string, unknown>
  if (raw.source !== 'met-norway') return null
  const fallback: ForecastFallback = { kind: 'met-norway' }
  const ims = raw.sourceIms
  if (ims && typeof ims === 'object' && !Array.isArray(ims)) {
    const { name, km } = ims as Record<string, unknown>
    if (typeof name === 'string' && name.trim() && name.length <= IMS_NAME_MAX && typeof km === 'number' && Number.isFinite(km) && km >= 0) {
      fallback.ims = { name: name.trim(), km }
    }
  }
  if (!hasValues(raw, 'precipitation_probability_ecmwf_ifs025') && !hasValues(raw, 'precipitation_probability_icon_seamless')) {
    fallback.noRainChance = true
  }
  if (!hasValues(raw, 'wind_gusts_10m_ecmwf_ifs025') && !hasValues(raw, 'wind_gusts_10m_icon_seamless')) fallback.noGusts = true
  return fallback
}
