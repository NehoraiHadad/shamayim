import type { Place } from '../config/place'
import type { ImsPoint, ImsStep } from '../domain/correction/imsBlend'
import { earlyFetch } from './earlyRequests'
import { imsUrl } from './weatherApi'

const MAX_AGE_MS = 12 * 3600_000
const finiteOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function stepOf(raw: unknown): ImsStep | null {
  if (!Array.isArray(raw) || typeof raw[0] !== 'number' || !Number.isFinite(raw[0])) return null
  const t = finiteOrNull(raw[1]), rh = finiteOrNull(raw[2]), wind = finiteOrNull(raw[3])
  // Values outside what the air can do are dropped, not blended.
  return [raw[0], t !== null && Math.abs(t) < 60 ? t : null, rh !== null && rh >= 0 && rh <= 100 ? rh : null,
    wind !== null && wind >= 0 && wind < 200 ? wind : null]
}

/**
 * The IMS city forecasts and INCA near the place, from the Worker; null without a Worker, far from every IMS point,
 * or when the Worker's copy is old. Never throws: the forecast stands without them (the IMS terms' fallback).
 */
export async function fetchIms(place: Place, signal?: AbortSignal, now = Date.now()): Promise<ImsPoint[] | null> {
  const url = imsUrl(new URLSearchParams({ latitude: String(place.lat), longitude: String(place.lon) }))
  if (!url) return null
  try {
    const timeout = AbortSignal.timeout(5000)
    const res = await earlyFetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    if (!res.ok) return null
    const body = await res.json() as { at?: unknown; points?: unknown }
    if (typeof body.at !== 'number' || now - body.at > MAX_AGE_MS || !Array.isArray(body.points)) return null
    const points = body.points.flatMap((p: { source?: unknown; km?: unknown; height?: unknown; steps?: unknown }): ImsPoint[] => {
      const km = finiteOrNull(p?.km)
      if ((p?.source !== 'city' && p?.source !== 'inca') || km === null || !Array.isArray(p.steps)) return []
      const steps = p.steps.map(stepOf).filter((s): s is ImsStep => s !== null).sort((a, b) => a[0] - b[0])
      return steps.length ? [{ source: p.source, km, height: finiteOrNull(p.height), steps }] : []
    }).sort((a, b) => a.km - b.km)
    return points.length ? points : null
  } catch {
    return null
  }
}
