/**
 * The same public data as https://ims.gov.il/he/Realtimeandaccumulatedobservations.
 * The observation map already has rolling sums in mm. Do not sum them again, impute
 * missing intervals, or join on Envista station IDs (these are the website's IDs).
 */
import { GROUND_MAX_AGE_MS } from './ground'
import { IMS_UA, inIsraelBox } from './imsCityPortal'
import { utcOf } from './localTime'
import type { Gauge, ImsRain, RainDeps } from './rain'
import { mm } from './rainValue'

type Reading = { R01?: unknown; R24?: unknown; R72?: unknown }
type Frames = Record<string, Record<string, Reading>>
type Station = { name: string; lat: string; lon: string }

/**
 * The endpoint sends ~5 MB of ordered 10-minute frames followed by another ~10 MB of
 * charts. Keep a bounded tail of the map and cancel before the charts. The markers can
 * straddle any chunk. Fail closed if the site changes the shape of the feed.
 */
async function recentMap(response: Response): Promise<Frames> {
  if (!response.body) throw new Error('IMS: empty body')
  const endKey = '"hourly_observations_charts"'
  const marker = 'h'.charCodeAt(0)
  const decoder = new TextDecoder()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  const tail = () => chunks.map(bytes => decoder.decode(bytes)).join('')
  let size = 0, total = 0, candidate = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(tail()).data.hourly_observations_map
      total += value.length
      if (total > 12_000_000) throw new Error('IMS: unexpected observation map size')
      chunks.push(value)
      size += value.length
      // The lower-case h in the charts marker is absent from nearly every map chunk.
      // Scan bytes natively, decoding just a possible match (including split keys).
      const match = value.includes(marker)
      if (match) candidate = endKey.length
      if (candidate > 0) {
        const text = tail()
        const end = text.indexOf(endKey)
        if (end >= 0) {
          const map = text.slice(0, end).replace(/}\s*,\s*$/, '')
          // The oldest frame may have been split. Start on the first complete time key.
          const first = map.search(/"\d{4}-\d\d-\d\d \d\d:\d\d:00"\s*:/)
          if (first < 0) throw new Error('IMS: no frames')
          return JSON.parse('{' + map.slice(first) + '}')
        }
        if (!match) candidate -= value.length
      }
      // Keep several frames: the latest one lacks results for slower gauges.
      while (size - chunks[0].length >= 160_000) size -= chunks.shift()!.length
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

export async function imsRain(deps: RainDeps): Promise<Gauge<ImsRain>[]> {
  const init = { signal: AbortSignal.timeout(8500), headers: { 'User-Agent': IMS_UA, Accept: 'application/json' } }
  async function get(path: string) {
    const res = await deps.fetch('https://ims.gov.il/he/' + path, init)
    if (!res.ok) throw new Error('IMS: ' + res.status)
    return res
  }
  const [stations, frames] = await Promise.all([
    get('all_observation_stations_data').then(async res =>
      (await res.json<{ data: { Rain: Record<string, Station> } }>()).data.Rain),
    get('hourly_observations_full').then(recentMap),
  ])
  const found = new Map<string, Gauge<ImsRain>>()
  const now = deps.now()
  for (const stamp of Object.keys(frames).sort().reverse()) {
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:00$/.test(stamp)) continue
    const time = utcOf(stamp.replace(' ', 'T'), 'Asia/Jerusalem')
    if (time > now || now - time > GROUND_MAX_AGE_MS) continue
    const observedAt = new Date(time).toISOString()
    for (const [id, row] of Object.entries(frames[stamp])) {
      if (found.has(id)) continue
      const last24hMm = mm(row?.R24)
      const gauge = stations['s-' + id]
      if (last24hMm == null || typeof gauge?.name !== 'string' || !gauge.name.trim()) continue
      const lat = Number(gauge.lat), lon = Number(gauge.lon)
      if (!inIsraelBox(lat, lon)) continue
      found.set(id, { lat, lon, data: {
        station: gauge.name, observedAt, last24hMm, hourMm: mm(row.R01), last72hMm: mm(row.R72),
      } })
    }
  }
  return [...found.values()]
}
