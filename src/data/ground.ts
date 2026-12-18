import { useEffect, useState } from 'react'
import type { Gauge } from '../domain/rainNow'
import { groundUrl } from './weatherApi'

interface Site { lat: number; lon: number }

/** The Worker caches each gauge 10 minutes; asking every five keeps "now" within one IMS record. */
const REFRESH_MS = 5 * 60_000

/** The Worker's `/v1/ground` answer → gauges; anything malformed is dropped. */
export function parseGround(body: unknown): Gauge[] {
  const list = (body as { stations?: unknown })?.stations
  if (!Array.isArray(list)) return []
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return list.flatMap((s): Gauge[] => {
    const km = num(s?.km), observedAt = num(s?.observedAt)
    if (km === null || observedAt === null || !Array.isArray(s?.rain)) return []
    return [{ km, observedAt, rain: (s.rain as unknown[]).slice(0, 3).map(num), rh: num(s?.rh) }]
  })
}

/** The nearest IMS rain gauges round a place; null without a Worker, while unknown, or when IMS cannot be read. */
export async function fetchGround(site: Site, signal?: AbortSignal): Promise<Gauge[] | null> {
  const url = groundUrl(new URLSearchParams({ latitude: site.lat.toFixed(4), longitude: site.lon.toFixed(4) }))
  if (!url) return null
  try {
    const timeout = AbortSignal.timeout(8000)
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    return res.ok ? parseGround(await res.json()) : null
  } catch {
    return null
  }
}

/** The gauges round the place, read now and every five minutes while the page is shown (the radar's own pace); null while unknown. */
export function useGround(site: Site): Gauge[] | null {
  const { lat, lon } = site
  const [seen, setSeen] = useState<{ key: string; gauges: Gauge[] | null } | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    const key = `${lat},${lon}`
    // One read at a time, and none while the page is hidden: a background tab asks again when it is shown.
    let busy = false
    const run = async () => {
      if (busy || document.hidden) return
      busy = true
      try {
        const gauges = await fetchGround({ lat, lon }, ctrl.signal)
        // A failed read keeps the last answer: the gauges' own times say when it is too old (domain/rainNow.ts).
        if (!ctrl.signal.aborted && gauges) setSeen({ key, gauges })
      } finally { busy = false }
    }
    void run()
    const id = setInterval(run, REFRESH_MS)
    const onVisible = () => { if (!document.hidden) void run() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { ctrl.abort(); clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [lat, lon])
  return seen?.key === `${lat},${lon}` ? seen.gauges : null
}
