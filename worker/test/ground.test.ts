import { describe, expect, it, vi } from 'vitest'
import { groundFor, nearestGauges, parseStationData, RAIN_STATIONS } from '../src/ground'
import { jsonFixture } from './fixtures'

/** Sde Eliyahu, 7 Dec 2026, 13:50–15:00 UTC (labels 15:50–17:00, Israel standard time): dry, humidity 67–76 %. */
const SDE_ELIYAHU = jsonFixture<{ stationId: number; data: { datetime: string; channels: { name: string; value: number; valid: boolean }[] }[] }>('ims-station-366.json')
const SHADMOT_MEHOLA = { lat: 32.3465, lon: 35.5325 }

describe('ground gauges', () => {
  it('lists every station once and finds the valley gauges near Shadmot Mehola', () => {
    expect(new Set(RAIN_STATIONS.map((s) => s[0])).size).toBe(RAIN_STATIONS.length)
    const near = nearestGauges(SHADMOT_MEHOLA.lat, SHADMOT_MEHOLA.lon)
    expect(near.map((s) => s.id)).toEqual([366, 206]) // Sde Eliyahu 10.5 km, Eden Farm 14.1 km
    expect(near[0].km).toBeCloseTo(10.5, 0)
    expect(nearestGauges(29.0, 33.0)).toEqual([])
  })

  it('reads the newest record, its humidity and the last three 10-minute rain totals', () => {
    const g = parseStationData(366, 10.47, SDE_ELIYAHU)!
    expect(g.observedAt).toBe(Date.UTC(2026, 11, 7, 15, 0))
    expect(g).toMatchObject({ km: 10.5, rain: [0, 0, 0], rh: 69, td: 15.3 })
  })

  it('sums rain into its interval and leaves an interval with an invalid record unknown', () => {
    const body = structuredClone(SDE_ELIYAHU)
    body.data.at(-1)!.channels[0].value = 0.2
    body.data.at(-2)!.channels[0].valid = false
    body.data.push({ datetime: '2026-12-07T16:55:00+02:00', channels: [{ name: 'Rain', value: 0.1, valid: true }] })
    expect(parseStationData(366, 10, body)!.rain).toEqual([0.3, null, 0])
    expect(parseStationData(366, 10, { nothing: true })).toBeNull()
  })

  it('answers the fresh gauges, caches each station, and leaves out a failed or stale one', async () => {
    const cache = new Map<string, Response>()
    const fetch = vi.fn(async (url: RequestInfo | URL) => String(url).includes('/stations/366/')
      ? new Response(JSON.stringify(SDE_ELIYAHU)) : new Response('', { status: 500 }))
    const pending: Promise<unknown>[] = []
    const deps = {
      cache: { match: async (k: string) => cache.get(k)?.clone(), put: async (k: string, r: Response) => { cache.set(k, r) } },
      fetch: fetch as unknown as typeof globalThis.fetch,
      now: () => Date.UTC(2026, 11, 7, 15, 25),
      waitUntil: (p: Promise<unknown>) => { pending.push(p) },
      token: 't', origin: 'https://x.test', timeoutMs: 1000,
    }
    const a = await groundFor(SHADMOT_MEHOLA.lat, SHADMOT_MEHOLA.lon, deps)
    expect(a.stations.map((s) => s.id)).toEqual([366])
    expect(String(fetch.mock.calls[0][0])).toContain('from=2026/12/07&to=2026/12/08')
    await Promise.all(pending)
    await groundFor(SHADMOT_MEHOLA.lat, SHADMOT_MEHOLA.lon, deps)
    expect(fetch.mock.calls.filter((c) => String(c[0]).includes('/366/'))).toHaveLength(1)
    const late = await groundFor(SHADMOT_MEHOLA.lat, SHADMOT_MEHOLA.lon, { ...deps, now: () => Date.UTC(2026, 11, 7, 17, 0) })
    expect(late.stations).toEqual([])
  })
})
