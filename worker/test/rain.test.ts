import { beforeEach, describe, expect, it, vi } from 'vitest'
import { rainAt, type RainDeps } from '../src/rain'
import { clearMemory } from '../src/store'

const NOW = Date.parse('2026-12-12T21:00:00Z')
const stations = { data: { Rain: {
  's-5': { name: 'אילון', lat: '33.065', lon: '35.217' },
  's-2': { name: 'אבני איתן', lat: '32.817', lon: '35.762' },
} } }
const frames = {
  '2026-12-12 22:30:00': { '5': { R24: '6.6', R72: '12.7', R01: '0' } },
  '2026-12-12 22:40:00': { '5': { R24: '6.8', R72: '13.0', R01: '0.2' } },
  '2026-12-12 22:50:00': { '2': { R24: '0', R72: '-999', R01: '' }, '5': { R24: null } },
}
const sites = [{ id: 1, name: 'כברי', lat: 33.02, lng: 35.15, slug: 'Cabri', active: true }]
const summary = { date: '2026-12-11', rows: [
  { id: 1, day: 0, trace: true, monthCum: 137, seasonCum: 229.7 },
  { id: 2, day: 100, trace: false, monthCum: 300, seasonCum: 500 },
] }

function setup() {
  const cache = new Map<string, Response>()
  const calls = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    // As the Workers runtime at our compatibility date: without the fetch_redirect_error flag, `redirect: 'error'` throws
    // (it failed every משקעים read in production, 2026-12-18).
    if (init?.redirect === 'error') throw new TypeError('Invalid redirect value. Use "follow" or "manual".')
    if (url.endsWith('/all_observation_stations_data')) return Response.json(stations)
    if (url.endsWith('/hourly_observations_full')) {
      const json = JSON.stringify({ data: { hourly_observations_map: frames, hourly_observations_charts: {} } })
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          // Deliberately split the charts marker across many chunks.
          for (let i = 0; i < json.length; i += 7) controller.enqueue(new TextEncoder().encode(json.slice(i, i + 7)))
          controller.close()
        },
      }))
    }
    if (url.endsWith('/config.js')) {
      return new Response("supabaseUrl: 'https://example.supabase.co', supabaseKey: 'sb_publishable_fixture'")
    }
    if (init?.method !== 'POST' || new Headers(init.headers).get('apikey') !== 'sb_publishable_fixture') throw Error()
    if (url.endsWith('/get_summary')) return Response.json(summary)
    if (url.endsWith('/get_locations')) return Response.json(sites)
    throw Error('Unexpected request')
  })
  const deps: RainDeps = {
    now: () => NOW, fetch: calls, origin: 'https://local.test', waitUntil: () => {},
    cache: {
      match: async k => cache.get(k)?.clone(),
      put: async (k, res) => { cache.set(k, res) },
    },
  }
  return { deps, calls, cache }
}

describe('rainfall reports', () => {
  beforeEach(clearMemory)

  it('uses each nearest gauge independently, tolerates reporting delays and preserves a trace', async () => {
    const { deps, calls, cache } = setup()
    const report = await rainAt(33.065, 35.217, deps)
    expect(report.status).toEqual({ ims: 'ok', cabri: 'ok' })
    expect(report.ims).toEqual({
      station: 'אילון', distanceKm: 0, observedAt: '2026-12-12T20:40:00.000Z', hourMm: 0.2, last24hMm: 6.8, last72hMm: 13,
    })
    expect(report.cabri).toMatchObject({
      station: 'כברי', date: '2026-12-11', dayMm: 0, trace: true, monthMm: 137, seasonMm: 229.7,
      url: 'https://rain.cabri.org.il/Cabri/Date/11/12/2026',
    })
    expect(report.cabri!.distanceKm).toBeCloseTo(8, 0)
    expect(cache.size).toBe(2)
    for (const entry of cache.values()) expect(await entry.clone().text()).not.toContain('publishable')
    clearMemory()
    const elsewhere = await rainAt(32.817, 35.762, deps)
    expect(elsewhere.ims).toMatchObject({ station: 'אבני איתן', last24hMm: 0, hourMm: null, last72hMm: null })
    expect(elsewhere.status.cabri).toBe('no-coverage')
    expect(calls).toHaveBeenCalledTimes(5)
  })

  it('coalesces concurrent requests, and only re-fetches expired sources', async () => {
    const { deps, calls } = setup()
    await Promise.all([rainAt(33.02, 35.15, deps), rainAt(33.06, 35.22, deps)])
    expect(calls).toHaveBeenCalledTimes(5)
    await rainAt(33.02, 35.15, { ...deps, now: () => NOW + 601000 })
    expect(calls).toHaveBeenCalledTimes(7)
  })

  it('distinguishes coverage from an outage and avoids upstream calls outside the region', async () => {
    const { deps, calls } = setup()
    const abroad = await rainAt(40, 30, deps)
    expect(abroad.status).toEqual({ ims: 'no-coverage', cabri: 'no-coverage' })
    expect(calls).not.toHaveBeenCalled()
    const report = await rainAt(33.02, 35.15, {
      ...deps, fetch: async (url, init) => String(url).includes('ims.gov.il') ? new Response('', { status: 503 }) : calls(url, init),
    })
    expect(report.status).toEqual({ ims: 'unavailable', cabri: 'ok' })
    expect(report.ims).toBeNull()
    expect(report.cabri?.monthMm).toBe(137)
  })

  it('rejects stale and future data from both sources', async () => {
    const { deps } = setup()
    for (const days of [-3, 3]) {
      clearMemory()
      const report = await rainAt(33.065, 35.217, { ...deps, now: () => NOW + days * 86400000 })
      expect(report).toEqual({ ims: null, cabri: null, status: { ims: 'unavailable', cabri: 'unavailable' } })
    }
  })

  it('never sends API calls to an arbitrary domain provided by a changed configuration', async () => {
    const { deps, calls } = setup()
    const report = await rainAt(33.065, 35.217, {
      ...deps, fetch: async (url, init) => String(url).endsWith('/config.js')
        ? new Response("supabaseUrl: 'https://unrelated.example', supabaseKey: 'sb_publishable_fixture'")
        : calls(url, init),
    })
    expect(calls).toHaveBeenCalledTimes(2)
    expect(report.status).toEqual({ ims: 'ok', cabri: 'unavailable' })
  })
})
