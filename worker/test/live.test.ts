import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handle, clearLiveMemo } from '../src/index'
import { forecastAt, heightFactor, imsTime, liveFor, parseRegionLatest, refreshLive, usualError, type KV, type LiveRun } from '../src/live'
import { STATIONS } from '../src/stations'
import { clearMemory } from '../src/store'

const HOUR = 3600_000

function memoryKv(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, String(v)) } }
}

describe('IMS readings', () => {
  it('reads labels as Israel standard time all year, whatever offset IMS appends', () => {
    expect(imsTime('2026-07-15T12:00:00+03:00')).toBe(Date.UTC(2026, 6, 15, 10))
    expect(imsTime('2026-01-15T12:00:00+02:00')).toBe(Date.UTC(2026, 0, 15, 10))
    expect(imsTime('garbage')).toBeNull()
  })

  it('keeps only valid TD readings from a region answer', () => {
    const body = [
      { stationId: 2, regionData: { datetime: '2026-11-23T06:40:00+02:00', channels: [
        { name: 'Rain', value: 0, valid: true }, { name: 'TD', value: 14.3, valid: true }] } },
      { stationId: 3, regionData: { datetime: '2026-11-23T06:40:00+02:00', channels: [{ name: 'TD', value: 9, valid: false }] } },
      { stationId: 4, regionData: null },
    ]
    const out = parseRegionLatest(body)
    expect([...out.keys()]).toEqual([2])
    expect(out.get(2)).toEqual({ t: Date.UTC(2026, 10, 23, 4, 40), td: 14.3 })
    expect(parseRegionLatest({ not: 'a list' }).size).toBe(0)
  })
})

describe('forecast and usual error', () => {
  it('interpolates the station forecast between hours', () => {
    const fc = { fetchedAt: 0, start: 0, temps: [[10, 12, 14]] }
    expect(forecastAt(fc, 0, 0.5 * HOUR)).toBeCloseTo(11)
    expect(forecastAt(fc, 0, 2 * HOUR)).toBe(14)
    expect(forecastAt(fc, 0, 2.5 * HOUR)).toBeNull()
    expect(forecastAt(fc, 0, -HOUR)).toBeNull()
  })

  it("reads a station's usual error at the season centre and standard-time hour", () => {
    const s = STATIONS[0]
    // 15 July (summer centre), 10:00 UTC = 12:00 standard time.
    expect(usualError(s, Date.UTC(2026, 6, 15, 10))).toBeCloseTo(s.bias[2][12], 6)
  })
})

describe('refreshLive', () => {
  const now = Date.UTC(2026, 10, 23, 5, 25)
  const s0 = STATIONS[0]
  const obsTime = Date.UTC(2026, 10, 23, 5, 10)

  function fakeFetch(td: number, forecast: number) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.open-meteo.com')) {
        const hours = Array.from({ length: 72 }, (_, i) => new Date(Date.UTC(2026, 10, 22) + i * HOUR).toISOString().slice(0, 16))
        return Response.json(STATIONS.map(() => ({ hourly: { time: hours,
          temperature_2m_icon_seamless: hours.map(() => forecast), temperature_2m_ecmwf_ifs025: hours.map(() => forecast) } })))
      }
      const region = Number(/regions\/(\d+)/.exec(url)?.[1])
      return Response.json(STATIONS.filter((s) => s.region === region).map((s) => ({ stationId: s.id,
        regionData: { datetime: '2026-11-23T07:10:00+02:00', channels: [{ name: 'TD', value: td, valid: true }] } })))
    })
  }

  it('stores each station’s anomaly: forecast minus observed minus its usual error', async () => {
    const kv = memoryKv()
    const fetch = fakeFetch(15, 17)
    const run = await refreshLive({ kv, fetch: fetch as unknown as typeof globalThis.fetch, now: () => now, token: 't' })
    expect(run.stations).toHaveLength(STATIONS.length)
    const first = run.stations.find(([id]) => id === s0.id)!
    expect(first[3]).toBeCloseTo(2 - usualError(s0, obsTime), 2)
    expect(first[4]).toBe(obsTime)
    expect(JSON.parse(kv.data.get('live')!).stations).toHaveLength(STATIONS.length)
    // 1 Open-Meteo request for all stations + one per IMS region: within the free plan's 50 subrequests.
    expect(fetch.mock.calls.length).toBeLessThan(15)
    // The IMS token goes in the header, never in a URL.
    expect(fetch.mock.calls.every(([u]) => !String(u).includes('t='))).toBe(true)
  })

  it('reuses fresh station forecasts instead of asking Open-Meteo every hour', async () => {
    const kv = memoryKv()
    const fetch = fakeFetch(15, 17)
    const deps = { kv, fetch: fetch as unknown as typeof globalThis.fetch, now: () => now, token: 't' }
    await refreshLive(deps)
    await refreshLive({ ...deps, now: () => now + HOUR })
    const om = fetch.mock.calls.filter(([u]) => String(u).startsWith('https://api.open-meteo.com'))
    expect(om).toHaveLength(1)
  })

  it('drops readings that are stale or wildly off (sensor faults)', async () => {
    const kv = memoryKv()
    const run = await refreshLive({ kv, fetch: fakeFetch(-20, 17) as unknown as typeof globalThis.fetch, now: () => now, token: 't' })
    expect(run.stations).toHaveLength(0)
    const late = await refreshLive({ kv, fetch: fakeFetch(15, 17) as unknown as typeof globalThis.fetch, now: () => now + 3 * HOUR, token: 't' })
    expect(late.stations).toHaveLength(0)
  })
})

describe('refreshLive when IMS does not answer', () => {
  const now = Date.UTC(2026, 11, 24, 2, 25)
  const label = (ms: number) => new Date(ms + 2 * HOUR).toISOString().slice(0, 16) + ':00+02:00'
  /** `down`: the regions that fail; `quiet`: a station missing from its region's answer. */
  const deps = (kv: KV, at: number, down: (region: number) => boolean, quiet = -1) => ({
    kv, now: () => at, token: 't',
    fetch: (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://api.open-meteo.com')) {
        const hours = Array.from({ length: 72 }, (_, i) => new Date(Date.UTC(2026, 11, 23) + i * HOUR).toISOString().slice(0, 16))
        return Response.json(STATIONS.map(() => ({ hourly: { time: hours,
          temperature_2m_icon_seamless: hours.map(() => 12), temperature_2m_ecmwf_ifs025: hours.map(() => 12) } })))
      }
      const region = Number(/regions\/(\d+)/.exec(url)?.[1])
      if (down(region)) throw new Error('timed out')
      return Response.json(STATIONS.filter((s) => s.region === region && s.id !== quiet).map((s) => ({ stationId: s.id,
        regionData: { datetime: label(at - 35 * 60_000), channels: [{ name: 'TD', value: 10, valid: true }] } })))
    }) as unknown as typeof globalThis.fetch,
  })

  it('keeps the last run’s anomalies of the regions that failed (24 Dec 2026: all nine, and the run was emptied)', async () => {
    const kv = memoryKv()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const before = await refreshLive(deps(kv, now - HOUR, () => false))
    const outage = await refreshLive(deps(kv, now, () => true))
    expect(outage.stations).toEqual(before.stations)
    // The readings keep their own time, so the app fades them as what they are.
    expect(liveFor(outage, STATIONS[0].lat, STATIONS[0].lon, now).observedAt).toBe(now - HOUR - 35 * 60_000)
    expect(warn).toHaveBeenCalledWith(`[live] region ${STATIONS[0].region} failed: timed out`)

    const partly = await refreshLive(deps(kv, now, (r) => r === STATIONS[0].region))
    expect(partly.stations).toHaveLength(STATIONS.length)
    expect(new Set(partly.stations.map(([id]) => id)).size).toBe(STATIONS.length)
    expect(partly.stations.find(([id]) => id === STATIONS[0].id)![4]).toBe(now - HOUR - 35 * 60_000)

    // Three hours after they were measured they are no longer passed on.
    expect((await refreshLive(deps(kv, now + 3 * HOUR, () => true))).stations).toHaveLength(0)
    warn.mockRestore()
  })

  it('names the stations that answer nothing in the log, so a renumbered one is noticed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    await refreshLive(deps(memoryKv(), now, () => false, 512))
    expect(log).toHaveBeenCalledWith('[live] silent: 512 JERUSALEM GIVAT RAM')
    log.mockRestore()
  })
})

describe('liveFor', () => {
  const run: LiveRun = { at: 1000, stations: [[1, 32.0, 35.0, 1.0, 900], [2, 32.0, 36.0, -1.0, 900]] }

  it('weights stations by distance (σ 20 km)', () => {
    const near = liveFor(run, 32.0, 35.0, 1000)
    expect(near.anomaly).toBeCloseTo(1, 1)
    expect(near.observedAt).toBe(900)
  })

  it('lets the station at the place and stations at its height outweigh the lowlands (Jerusalem, 18 Dec 2026)', () => {
    // The 10:25 UTC run's anomalies within 75 km of Jerusalem Givat Ram (id 22, 763 m; its own +0.32).
    const near: [number, number, number, number][] = [[20, 32.1752, 35.0959, -0.65], [21, 32.1056, 35.2114, 0.48], [22, 31.7704, 35.1973, 0.32], [23, 31.7806, 35.2217, 0.19], [24, 31.9449, 35.1499, 0.59], [25, 31.6898, 34.9744, -1.46], [28, 31.3568, 35.0662, -0.72], [29, 31.25, 35.1855, -0.68], [30, 31.9973, 35.4509, -2.27], [54, 32.0073, 34.8138, -1.11], [74, 31.8166, 34.7244, -1.67], [75, 31.7248, 34.9762, -1.87], [77, 31.6644, 35.1233, -0.36], [79, 31.5036, 34.648, -1.78], [82, 31.6585, 34.6798, -0.49], [90, 32.1598, 35.3513, -0.81], [107, 32.3877, 34.9376, -0.5], [121, 31.791, 34.805, -0.53], [124, 31.8342, 34.6377, -1.86], [178, 32.058, 34.7588, -0.75], [188, 31.7878, 35.1258, -0.32], [210, 31.5881, 35.3916, -1.36], [218, 31.774, 35.2961, -1.12], [228, 31.8052, 35.501, -2.16], [236, 31.6303, 34.7913, -0.41], [259, 31.8341, 34.9616, -1.15], [274, 31.7319, 34.6348, 0.07], [275, 32.13, 34.8324, -1.13], [349, 31.205, 34.9227, -0.37], [350, 31.3812, 34.8729, -1.08], [411, 31.2642, 34.8045, -1.05]]
    const jerusalem: LiveRun = { at: 1000, stations: near.map(([id, lat, lon, a]) => [id, lat, lon, a, 900]) }
    // Before: the plain Gaussian mean was −0.63 (the app warmed a place the forecast already had too warm).
    const onSpot = liveFor(jerusalem, 31.7704, 35.1973, 1000)
    expect(onSpot.anomaly!).toBeGreaterThan(-0.15)
    const withHeight = liveFor(jerusalem, 31.7704, 35.1973, 1000, 763)
    expect(withHeight.anomaly!).toBeGreaterThan(0)
    expect(withHeight.anomaly!).toBeLessThan(0.32)
    // A place between stations at the same height leans on the mountain ones too, not on the coastal plain.
    const between = liveFor(jerusalem, 31.86, 35.17, 1000)
    expect(liveFor(jerusalem, 31.86, 35.17, 1000, 800).anomaly!).toBeGreaterThan(between.anomaly!)
  })

  it('tapers weight with height difference, never below a tenth, and ignores an unusable height', () => {
    expect(heightFactor(80)).toBe(1)
    expect(heightFactor(-200)).toBeCloseTo(0.55, 5)
    expect(heightFactor(900)).toBe(0.1)
    // Only one station, far below: its anomaly is still used, with its weight cut.
    const one: LiveRun = { at: 1000, stations: [[22, 32.0, 35.0, 1.0, 900]] }
    expect(liveFor(one, 32.0, 35.05, 1000, 3000).anomaly).toBe(1)
    expect(liveFor(one, 32.0, 35.05, 1000, Number.NaN).anomaly).toBe(1)
  })

  it('answers nothing far from every station or from an old run', () => {
    expect(liveFor(run, 30.0, 35.0, 1000).anomaly).toBeNull()
    expect(liveFor(run, 32.0, 35.0, 1000 + 4 * HOUR).anomaly).toBeNull()
    expect(liveFor(null, 32.0, 35.0, 1000).anomaly).toBeNull()
  })
})

describe('/v1/live', () => {
  const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
  const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache
  beforeEach(() => { clearMemory(); clearLiveMemo() })

  it('serves the anomaly around a place from KV, with CORS', async () => {
    const now = Date.now()
    const kv = memoryKv()
    kv.data.set('live', JSON.stringify({ at: now, stations: [[1, 32.44, 35.51, 0.8, now - 15 * 60_000]] }))
    const env = { ALLOWED_ORIGINS: 'https://app.test', LIVE: kv as unknown as KVNamespace }
    const res = await handle(new Request('https://w.test/v1/live?latitude=32.43&longitude=35.55',
      { headers: { Origin: 'https://app.test' } }), env, ctx, cache)
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test')
    const body = await res.json() as { anomaly: number }
    expect(body.anomaly).toBeCloseTo(0.8)
  })

  it('answers no anomaly when the Worker has no live store yet', async () => {
    const res = await handle(new Request('https://w.test/v1/live?latitude=32&longitude=35'), {}, ctx, cache)
    expect(await res.json()).toMatchObject({ anomaly: null })
  })

  it('refuses a request without coordinates', async () => {
    const res = await handle(new Request('https://w.test/v1/live'), {}, ctx, cache)
    expect(res.status).toBe(400)
  })
})
