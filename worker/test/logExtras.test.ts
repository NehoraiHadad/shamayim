import { describe, expect, it, vi } from 'vitest'
import { writeForecastLog } from '../src/forecastLog'
import { extrasAt, imsCityRows, LOG_CITY_IDS, metColumns } from '../src/logExtras'
import { fixture } from './fixtures'

async function gunzip(data: ArrayBuffer): Promise<string> {
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

const json = (name: string) => JSON.parse(new TextDecoder().decode(fixture(name)))
const MET = json('metno-shadmot-mehola.json')
const PORTAL = json('ims-city-portal-75.json')

describe('log extras', () => {
  it('logs the IMS cities on the 06/18 UTC issues and MET on 00/12', () => {
    expect([0, 6, 12, 18].map(extrasAt)).toEqual([
      { ims: false, met: true }, { ims: true, met: false }, { ims: false, met: true }, { ims: true, met: false }])
  })

  it('keeps 39 cities, so an issue stays within 50 subrequests (3 + 39)', () => {
    expect(new Set(LOG_CITY_IDS).size).toBe(39)
  })

  it('reads an IMS city as hourly rows from now, with chance and gusts', () => {
    const rows = imsCityRows({ data: PORTAL.data.forecast_data }, '2026-12-02 00:00')
    expect(rows).toHaveLength(72)
    expect(rows[0][0]).toBe('2026-12-02 00:00')
    const noon = rows.find((r) => r[0] === '2026-12-02 12:00')!
    expect(noon[1]).toBe(90) // chance %, as on the IMS page that day
    expect(typeof noon[2]).toBe('number') // gust
    expect(noon).toHaveLength(9) // ends with the row's created stamp (trimmed out of this fixture)
    expect(imsCityRows(PORTAL, '2026-12-02 00:00')).toEqual(rows) // city_portal's wrapper reads the same
  })

  it('reads MET as hourly columns, wind in km/h', () => {
    const c = metColumns(MET) as Record<string, (number | null)[]> & { time0: string }
    expect(c.time0).toMatch(/^2026-12-01T\d\d:00:00Z$/)
    expect(c.temperature.length).toBeGreaterThan(60)
    for (const k of ['precipitation', 'cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'humidity', 'wind']) {
      expect(c[k]).toHaveLength(c.temperature.length)
    }
    const step0 = MET.properties.timeseries[0].data.instant.details
    expect(c.wind[0]).toBeCloseTo(step0.wind_speed * 3.6, 1)
  })

  it('writes them into the entry, and a failed city is an error, not a lost entry', async () => {
    const data = new Map<string, ArrayBuffer>()
    const kv = { get: async () => null, put: async (k: string, v: string | ArrayBuffer) => { data.set(k, v as ArrayBuffer) } }
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('full_forecast_data/84')) return new Response('down', { status: 503 })
      if (url.includes('full_forecast_data/')) return Response.json({ data: PORTAL.data.forecast_data })
      if (url.includes('api.met.no')) return Response.json(MET)
      return new Response('nope', { status: 503 })
    })
    const run = async (hour: number) => {
      const key = await writeForecastLog({ kv, fetch: fetch as unknown as typeof globalThis.fetch, now: () => Date.UTC(2026, 11, 1, hour, 40) })
      return JSON.parse(await gunzip(data.get(key)!))
    }
    const at06 = await run(6)
    expect(Object.keys(at06.imsCity)).toHaveLength(38)
    expect(at06.errors.some((e: string) => e.startsWith('imsCity c84'))).toBe(true)
    expect(at06.metno).toBeUndefined()
    const at12 = await run(12)
    expect(Object.keys(at12.metno)).toHaveLength(39)
    expect(at12.imsCity).toBeUndefined()
    expect(fetch.mock.calls.filter(([u]) => String(u).includes('api.met.no'))).toHaveLength(39)
  })
})
