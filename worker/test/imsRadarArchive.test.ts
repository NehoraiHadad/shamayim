import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  archiveImsRadar, IMS_LIST_URL, imsFrames, imsRadarCron, imsRadarKey, israelToUtc, MAX_IMS_PER_RUN,
} from '../src/imsRadarArchive'
import type { RadarStore } from '../src/radarArchive'

import fixture from './fixtures/ims-radar-list.json'

const LIST = fixture as any
const ORIGIN = 'https://ims.gov.il'
// 2026-12-07 21:00 UTC: 23:00 in Israel, ten minutes after the newest IMS frame (22:50 local).
const NOW = Date.UTC(2026, 11, 7, 21, 0)

function memoryBucket(): RadarStore & { data: Map<string, { bytes: ArrayBuffer; meta: Record<string, string>; type: string }> } {
  const data = new Map<string, { bytes: ArrayBuffer; meta: Record<string, string>; type: string }>()
  return {
    data,
    head: async (key) => (data.has(key) ? { key } : null),
    put: async (key, value, options) => {
      data.set(key, { bytes: value, meta: options.customMetadata, type: options.httpMetadata.contentType })
      return { key }
    },
  }
}

function fakeFetch(list: unknown = LIST, fail?: (url: string) => boolean) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url === IMS_LIST_URL) return Response.json(list)
    if (fail?.(url)) return new Response('nope', { status: 503 })
    if (url.startsWith(`${ORIGIN}/sites/default/files/ims_data/map_images/`)) {
      return new Response(new TextEncoder().encode(`img:${url}`), { headers: { 'Content-Type': url.endsWith('.gif') ? 'image/gif' : 'image/png' } })
    }
    return new Response('unexpected', { status: 404 })
  })
}

const frameKeys = (b: ReturnType<typeof memoryBucket>) => [...b.data.keys()].filter((k) => !k.includes('/index/')).sort()

afterEach(() => vi.restoreAllMocks())

describe('israelToUtc', () => {
  it('reads winter (+2) and summer (+3) local times', () => {
    expect(israelToUtc('2026-12-07 22:50:00')).toBe(Date.UTC(2026, 11, 7, 20, 50))
    expect(israelToUtc('2026-07-01 12:00:00')).toBe(Date.UTC(2026, 6, 1, 9, 0))
    expect(israelToUtc('2026-12-07 22:50')).toBe(Date.UTC(2026, 11, 7, 20, 50))
  })
  it('gives NaN for what is not a local time', () => {
    expect(israelToUtc('2026-12-07T22:50:00Z')).toBeNaN()
    expect(israelToUtc('')).toBeNaN()
  })
})

describe('imsFrames', () => {
  it('reads both products of the real list, oldest first, with the status in the file name', () => {
    const { frames, radarOn } = imsFrames(LIST)
    expect(radarOn).toBe(true)
    expect(frames.filter((f) => f.product === 'ims')).toHaveLength(4)
    expect(frames.filter((f) => f.product === 'composite')).toHaveLength(3)
    expect(frames.map((f) => f.time)).toEqual([...frames.map((f) => f.time)].sort((a, b) => a - b))
    const last = frames.filter((f) => f.product === 'ims').at(-1)!
    expect(last).toMatchObject({ time: Date.UTC(2026, 11, 7, 20, 50), status: '0', created: '2026-12-07 20:55:00' })
  })
  it('throws on a list it does not know, and skips entries outside the image folder', () => {
    expect(() => imsFrames({ data: {} })).toThrow()
    const odd = structuredClone(LIST)
    odd.data.types.IMSRadar[0].file_name = '/sites/default/files/../../etc/passwd.png'
    odd.data.types.IMSRadar[1].file_name = 'https://elsewhere.example/x.png'
    odd.data.types.IMSRadar[2].forecast_time = 'soon'
    expect(imsFrames(odd).frames.filter((f) => f.product === 'ims')).toHaveLength(1)
  })
})

describe('archiveImsRadar', () => {
  it('stores every IMS frame and the composites at minute 0 and 30, keyed by UTC time, with the list itself', async () => {
    const bucket = memoryBucket()
    const fetch = fakeFetch()
    const r = await archiveImsRadar({ bucket, fetch, now: () => NOW })
    // 22:20 and 22:40 local are not on the half hour; 22:30 is.
    expect(r).toEqual({ frames: 7, stored: 5, skipped: 0, failed: 0, gapMin: 10 })
    expect(frameKeys(bucket)).toEqual([
      'imsradar/2026/12/07/20261207T2030Z_composite.gif',
      'imsradar/2026/12/07/20261207T2035Z_ims.png',
      'imsradar/2026/12/07/20261207T2040Z_ims.png',
      'imsradar/2026/12/07/20261207T2045Z_ims.png',
      'imsradar/2026/12/07/20261207T2050Z_ims.png',
    ])
    const obj = bucket.data.get('imsradar/2026/12/07/20261207T2050Z_ims.png')!
    const path = '/sites/default/files/ims_data/map_images/IMSRadar4GIS/IMSRadar4GIS_202612072250_0.png'
    expect(new TextDecoder().decode(obj.bytes)).toBe(`img:${ORIGIN}${path}`)
    expect(obj.meta).toEqual({ source: path, created: '2026-12-07 20:55:00', status: '0', fetchedAt: String(NOW) })
    expect(obj.type).toBe('image/png')
    expect(bucket.data.get('imsradar/index/20261207T2100Z.json')!.type).toBe('application/json')
    expect(fetch).toHaveBeenCalledTimes(1 + 5)
  })

  it('fetches nothing it already holds', async () => {
    const bucket = memoryBucket()
    await archiveImsRadar({ bucket, fetch: fakeFetch(), now: () => NOW })
    const fetch = fakeFetch()
    const r = await archiveImsRadar({ bucket, fetch, now: () => NOW + 60_000 })
    expect(r).toMatchObject({ stored: 0, skipped: 5, failed: 0 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('takes at most an hour of IMS frames a run, newest first, within the subrequest budget', async () => {
    const big = structuredClone(LIST)
    const t0 = Date.UTC(2026, 11, 7, 19, 0)
    big.data.types.IMSRadar = Array.from({ length: 24 }, (_, i) => {
      const local = new Date(t0 + 2 * 3_600_000 + i * 300_000).toISOString().replace('T', ' ').slice(0, 19)
      const stamp = local.replace(/[-: ]/g, '').slice(0, 12)
      return { forecast_time: local, created: '', file_name: `/sites/default/files/ims_data/map_images/IMSRadar4GIS/IMSRadar4GIS_${stamp}_0.png` }
    })
    const bucket = memoryBucket()
    const fetch = fakeFetch(big)
    const r = await archiveImsRadar({ bucket, fetch, now: () => t0 + 2 * 3_600_000 })
    const ims = frameKeys(bucket).filter((k) => k.endsWith('_ims.png'))
    expect(ims).toHaveLength(MAX_IMS_PER_RUN)
    expect(ims[0]).toBe('imsradar/2026/12/07/20261207T2000Z_ims.png')
    expect(ims.at(-1)).toBe('imsradar/2026/12/07/20261207T2055Z_ims.png')
    expect(r.stored).toBe(MAX_IMS_PER_RUN + 1)
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(15)
  })

  it('counts a failed image and goes on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const bucket = memoryBucket()
    const r = await archiveImsRadar({ bucket, fetch: fakeFetch(LIST, (u) => u.includes('202612072240')), now: () => NOW })
    expect(r).toMatchObject({ stored: 4, failed: 1 })
    expect(bucket.data.has('imsradar/2026/12/07/20261207T2040Z_ims.png')).toBe(false)
  })

  it('reports no gap when the radar is off', async () => {
    const off = structuredClone(LIST)
    off.data.rain_radar_is_active = '0'
    const r = await archiveImsRadar({ bucket: memoryBucket(), fetch: fakeFetch(off), now: () => NOW })
    expect(r.gapMin).toBeNull()
  })
})

describe('imsRadarCron', () => {
  it('warns when the radar is on but the newest frame is old', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await imsRadarCron(memoryBucket(), { fetch: fakeFetch(), now: () => NOW + 3_600_000 })
    expect(warn.mock.calls.flat().join(' ')).toMatch(/no frame for 70 min/)
  })

  it('never throws: not on a failed list, a changed list, or a missing bucket', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const down = vi.fn(async () => new Response('down', { status: 502 }))
    await expect(imsRadarCron(memoryBucket(), { fetch: down, now: () => NOW })).resolves.toBeUndefined()
    await expect(imsRadarCron(memoryBucket(), { fetch: fakeFetch({ data: 1 }), now: () => NOW })).resolves.toBeUndefined()
    const thrown = vi.fn(async () => { throw new Error('offline') })
    await expect(imsRadarCron(memoryBucket(), { fetch: thrown, now: () => NOW })).resolves.toBeUndefined()
    await expect(imsRadarCron(undefined, { fetch: fakeFetch(), now: () => NOW })).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(4)
  })
})

it('keys a frame by its UTC time and product', () => {
  expect(imsRadarKey({ product: 'composite', time: Date.UTC(2026, 0, 2, 3, 30), path: '/x/radarComposite_1.GIF' }))
    .toBe('imsradar/2026/01/02/20260102T0330Z_composite.gif')
})
