import { useEffect, useState } from 'react'
import type { RainReport, RainStatus } from '../domain/rainfall'
import { nowIn } from '../domain/now'
import { rainfallUrl } from './weatherApi'

const mm = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
const valid = (value: unknown) => value === null || mm(value)
const gauge = (s: { station: string; distanceKm: number }) =>
  typeof s.station === 'string' && s.station.trim() && mm(s.distanceKm) && s.distanceKm <= 15
const fallback = (status: unknown): RainStatus => status === 'no-coverage' ? status : 'unavailable'

/** Keep valid zeroes and drop stale or malformed reports independently, even from the browser cache. */
export function readRainfall(body: unknown, now: number): RainReport {
  const data = (body as { rainfall?: RainReport } | null)?.rainfall
  const i = data?.ims, c = data?.cabri
  const age = i && typeof i.observedAt === 'string' ? now - Date.parse(i.observedAt) : NaN
  const ims = i && data.status?.ims === 'ok' && gauge(i) && age >= 0 && age <= 75 * 60_000
    && mm(i.last24hMm) && valid(i.hourMm) && valid(i.last72hMm) ? i : null
  const today = nowIn('Asia/Jerusalem', new Date(now)).slice(0, 10)
  const days = c && typeof c.date === 'string' ? (Date.parse(today) - Date.parse(c.date)) / 86400_000 : NaN
  const cabri = c && data.status?.cabri === 'ok' && gauge(c) && days >= 0 && days <= 2
    && new Date(c.date).toISOString().slice(0, 10) === c.date
    && valid(c.dayMm) && valid(c.monthMm) && valid(c.seasonMm) && typeof c.trace === 'boolean'
    && typeof c.url === 'string' && c.url.startsWith('https://rain.cabri.org.il/') ? c : null
  return { ims, cabri, status: {
    ims: ims ? 'ok' : fallback(data?.status?.ims), cabri: cabri ? 'ok' : fallback(data?.status?.cabri),
  } }
}

export function useRainfall({ lat, lon }: { lat: number; lon: number }) {
  const url = rainfallUrl(new URLSearchParams({ latitude: lat.toFixed(4), longitude: lon.toFixed(4) }))
  const [result, setResult] = useState<{ url: string; report: RainReport }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!url) return
    const ctrl = new AbortController()
    let busy = false
    async function load(endpoint: string) {
      if (busy || document.hidden) return
      busy = true
      let body: unknown = null
      try {
        const res = await fetch(endpoint, { signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12_000)]) })
        if (res.ok) body = await res.json()
      } catch { /* Transport errors are reported as unavailable. */ }
      busy = false
      if (!ctrl.signal.aborted) setResult({ url: endpoint, report: readRainfall(body, Date.now()) })
    }
    const run = () => { void load(url) }
    run()
    const timer = setInterval(run, 5 * 60_000)
    document.addEventListener('visibilitychange', run)
    return () => {
      ctrl.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [url, attempt])
  return {
    enabled: !!url, report: result && result.url === url ? result.report : null,
    retry: () => { setResult(undefined); setAttempt(n => n + 1) },
  }
}
