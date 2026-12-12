import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearImsMemo, clearLiveMemo, handle, type Env } from '../src/index'
import * as rainfall from '../src/rain'
import type { RainReport } from '../src/rain'
import { openApi } from '../src/openApi'

const rainAt = vi.fn<typeof rainfall.rainAt>()
beforeEach(() => { vi.spyOn(rainfall, 'rainAt').mockImplementation(rainAt) })
const ctx = { waitUntil: () => undefined } as unknown as ExecutionContext
const origin = 'https://partner.test'
const env = { PUBLIC_API_ORIGINS: origin }
const query = '?longitude=35.5325&latitude=32.34651'
const partial: RainReport = {
  status: { ims: 'ok', cabri: 'unavailable' }, cabri: null,
  ims: { observedAt: '2026-12-12T08:00:00.000Z', station: 'a', distanceKm: 2, hourMm: null, last24hMm: 0, last72hMm: 14 },
}
const get = (path: string, extra?: Env, method = 'GET', from = origin) =>
  handle(new Request('https://weather.test/v1/' + path, {
    method, headers: { Origin: from, 'CF-Connecting-IP': '192.0.2.2' },
  }), { ...env, ...extra }, ctx, {} as Cache)

afterEach(() => {
  clearLiveMemo()
  clearImsMemo()
  vi.restoreAllMocks()
  rainAt.mockReset()
})

it('provides a machine-readable, versioned contract and restricts additional origins to the new reads', async () => {
  const spec = await get('openapi.json')
  expect(await spec.json()).toEqual(openApi)
  for (const path of Object.keys(openApi.paths)) {
    const response = await get(path.slice(4), {}, 'OPTIONS')
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS')
  }
  expect((await get('feedback', {}, 'POST')).status).toBe(403)
  expect((await get('ground' + query)).status).toBe(403)
  expect((await get('weather' + query, {}, 'GET', 'https://other.test')).status).toBe(403)
  expect((await get('rainfall' + query, {}, 'POST')).status).toBe(405)
  expect(rainAt).not.toHaveBeenCalled()
})

it.each(['', '?latitude=91&longitude=1', '?latitude=1&longitude=NaN', '?latitude=%20&longitude=1',
  '?latitude=1&longitude=0xff', query + '&other=2', query + '&latitude=0'])('rejects bad coordinates %s', async suffix => {
  expect((await get('rainfall' + suffix)).status).toBe(400)
  expect(rainAt).not.toHaveBeenCalled()
})

it('limits reads before calling providers and exposes the retry delay', async () => {
  const limit = vi.fn(async () => ({ success: false }))
  const res = await get('weather' + query, { PUBLIC_API_LIMIT: { limit } as unknown as RateLimit })
  expect(res.status).toBe(429)
  expect(res.headers.get('Retry-After')).toBe('60')
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect(rainAt).not.toHaveBeenCalled()
})

it('passes along a partial report, rounds the request, and avoids KV for rainfall', async () => {
  vi.mocked(rainAt).mockResolvedValue(partial)
  const read = vi.fn()
  const res = await get('rainfall' + query, { LIVE: { get: read } as unknown as KVNamespace })
  expect(read).not.toHaveBeenCalled()
  expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
  expect(await res.json()).toMatchObject({ version: '1', location: { latitude: 32.3465, longitude: 35.5325 }, rainfall: partial })
  expect(res.headers.get('Cache-Control')).toContain('max-age=60')
})

it('maps only the next 24h of forecast and keeps the anomaly separate when the rain feeds fail', async () => {
  const now = Date.now()
  const time = now + 3600_000
  const run = { at: now, points: [{ id: 'abc', source: 'city', lat: 32.3465, lon: 35.5325, height: 45,
    steps: [[now - 1000, 0, 0, 0], [time, 10, null, 22], [now + 90000_000, 0, 0, 0]] }] }
  const kv = { get: async (k: string) => JSON.stringify(k === 'live'
    ? { at: now, stations: [[1, 32.3465, 35.5325, -1, now]] } : run) }
  vi.mocked(rainAt).mockRejectedValue(new Error('internal detail'))
  const res = await get('weather' + query, { LIVE: kv as unknown as KVNamespace })
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({
    rainfall: { status: { ims: 'unavailable', cabri: 'unavailable' } },
    forecast: { points: [{ steps: [{ at: new Date(time).toISOString(), temperatureC: 10, humidityPct: null, windKmh: 22 }] }] },
    anomaly: { anomalyC: -1, stationCount: 1 },
  })
  const down = await get('rainfall' + query)
  expect(down.status).toBe(503)
  expect(await down.text()).not.toContain('internal detail')
})
