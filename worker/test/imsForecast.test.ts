import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearImsMemo, handle } from '../src/index'
import { IMS_KEY, IMS_MAX_AGE_MS, buildRun, cityTime, imsFor, incaTime, refreshImsForecast, type ImsRun } from '../src/imsForecast'
import { clearMemory } from '../src/store'

const H = 3600_000
const NOW = Date.UTC(2026, 10, 29, 6, 30)

const CITIES = `<?xml version="1.0" encoding="utf-8"?><LocationForecasts><Identification><IssueDateTime>Sun Nov 29 08:04:39 IST 2026</IssueDateTime></Identification>
<Location><LocationMetaData><LocationId>1</LocationId><LocationNameEng>Jerusalem</LocationNameEng><DisplayLat>31.7780</DisplayLat><DisplayLon>35.2000</DisplayLon></LocationMetaData>
<LocationData>
<Forecast><ForecastTime>2026-11-28 02:00:00</ForecastTime><Temperature>9</Temperature><RelativeHumidity>80</RelativeHumidity><WindSpeed>5</WindSpeed><Rain>0</Rain><WeatherCode>1250</WeatherCode><MinTemp>8</MinTemp><MaxTemp>9</MaxTemp></Forecast>
<Forecast><ForecastTime>2026-11-29 08:00:00</ForecastTime><Temperature>12.5</Temperature><RelativeHumidity>60</RelativeHumidity><WindSpeed>10</WindSpeed><Rain>0</Rain><WeatherCode>1250</WeatherCode><MinTemp>12</MinTemp><MaxTemp>13</MaxTemp></Forecast>
</LocationData></Location></LocationForecasts>`
const INCA = `<HourlyLocationsForecast><Identification><IssueDateTime>Sun Nov 29 08:27:24 AM IST 2026</IssueDateTime></Identification>
<Location><LocationMetaData><LocationName>JERUSALEM CENTRE</LocationName><LocationLatitude>31.7806</LocationLatitude><LocationLongitude>35.2217</LocationLongitude></LocationMetaData>
<LocationData><Forecast><ForecastTime>29/11/2026 7:00 UTC</ForecastTime><Temperature>13.1</Temperature><RelativeHumidity>55</RelativeHumidity><WindSpeed>2</WindSpeed></Forecast></LocationData></Location>
<Location><LocationMetaData><LocationName>AVDAT</LocationName><LocationLatitude>30.7877</LocationLatitude><LocationLongitude>34.7712</LocationLongitude></LocationMetaData>
<LocationData><Forecast><ForecastTime>29/11/2026 7:00 UTC</ForecastTime><Temperature>15</Temperature><RelativeHumidity>40</RelativeHumidity><WindSpeed>3</WindSpeed></Forecast></LocationData></Location></HourlyLocationsForecast>`

function memoryKv() {
  const data = new Map<string, string>()
  return { data, get: async (k: string) => data.get(k) ?? null, put: async (k: string, v: string | ArrayBuffer) => { data.set(k, v as string) } }
}

describe('IMS forecast times', () => {
  it('reads the city file as Israel civil time and INCA as UTC', () => {
    expect(cityTime('2026-11-29 08:00:00')).toBe(Date.UTC(2026, 10, 29, 6))  // winter, UTC+2
    expect(cityTime('2026-07-01 08:00:00')).toBe(Date.UTC(2026, 6, 1, 5))  // summer, UTC+3
    expect(incaTime('29/11/2026 7:00 UTC')).toBe(Date.UTC(2026, 10, 29, 7))
    expect(cityTime('soon')).toBeNull()
  })
})

describe('the IMS forecast run', () => {
  it('keeps the steps ahead, in km/h, with the point heights', () => {
    const run = buildRun(CITIES, INCA, NOW)
    const city = run.points.find((p) => p.id === 'c1')!
    expect(city).toMatchObject({ source: 'city', height: expect.any(Number) })
    expect(city.steps).toEqual([[Date.UTC(2026, 10, 29, 6), 12.5, 60, 10]])  // yesterday's step dropped
    const inca = run.points.find((p) => p.id === 'iJERUSALEM CENTRE')!
    expect(inca.steps[0]).toEqual([Date.UTC(2026, 10, 29, 7), 13.1, 55, 7.2])  // 2 m/s
    expect(run.issued.city).toContain('Nov 29')
  })

  it('answers the points near a place, nearest first, and nothing from a stale run', () => {
    const run = buildRun(CITIES, INCA, NOW)
    const near = imsFor(run, 31.78, 35.215, NOW)
    expect(near.points.map((p) => p.id)).toEqual(['iJERUSALEM CENTRE', 'c1'])
    expect(near.points[0].km).toBeLessThan(1)
    expect(imsFor(run, 32.8, 35.0, NOW).points).toEqual([])
    expect(imsFor(run, 31.78, 35.215, NOW + IMS_MAX_AGE_MS + H).points).toEqual([])
    expect(imsFor(null, 31.78, 35.215, NOW)).toEqual({ at: null, issued: null, points: [] })
  })

  it('stores a run when one file fails, and keeps the old one when both do', async () => {
    const kv = memoryKv()
    const ok = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('IMS_001.xml') ? new Response('nope', { status: 503 }) : new Response(CITIES))
    const run = await refreshImsForecast({ kv, fetch: ok as unknown as typeof fetch, now: () => NOW })
    expect(run?.points.map((p) => p.source)).toEqual(['city'])
    expect(JSON.parse(kv.data.get(IMS_KEY)!).points).toHaveLength(1)
    const down = vi.fn(async () => new Response('nope', { status: 503 }))
    expect(await refreshImsForecast({ kv, fetch: down as unknown as typeof fetch, now: () => NOW + H })).toBeNull()
    expect((JSON.parse(kv.data.get(IMS_KEY)!) as ImsRun).at).toBe(NOW)
  })
})

describe('/v1/ims', () => {
  const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
  const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache
  beforeEach(() => { clearMemory(); clearImsMemo() })

  it('serves the points near a place from KV, with CORS', async () => {
    const now = Date.now()
    const kv = memoryKv()
    kv.data.set(IMS_KEY, JSON.stringify(buildRun(null, INCA.replaceAll('29/11/2026 7:00', new Date(now + H).toISOString()
      .replace(/^(\d+)-(\d+)-(\d+)T(\d+):.*/, (_, y, m, d, h) => `${d}/${m}/${y} ${Number(h)}:00`)), now)))
    const env = { ALLOWED_ORIGINS: 'https://app.test', LIVE: kv as unknown as KVNamespace }
    const res = await handle(new Request('https://w.test/v1/ims?latitude=31.78&longitude=35.215',
      { headers: { Origin: 'https://app.test' } }), env, ctx, cache)
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test')
    const body = await res.json() as { points: { id: string }[] }
    expect(body.points.map((p) => p.id)).toEqual(['iJERUSALEM CENTRE'])
  })

  it('answers no points without a store, and refuses a request without coordinates', async () => {
    expect(await (await handle(new Request('https://w.test/v1/ims?latitude=32&longitude=35'), {}, ctx, cache)).json())
      .toMatchObject({ points: [] })
    expect((await handle(new Request('https://w.test/v1/ims'), {}, ctx, cache)).status).toBe(400)
  })
})
