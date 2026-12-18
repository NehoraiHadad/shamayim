import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import { archiveRadar, MAX_FRAMES_PER_RUN, radarCron, radarKey, type RadarStore } from '../src/radarArchive'
import { MAX_COMPOSITE_PER_RUN, MAX_IMS_PER_RUN } from '../src/imsRadarArchive'

const HOST = 'https://tilecache.rainviewer.com'
const T0 = Date.UTC(2026, 11, 2, 8, 20) / 1000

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

function frames(n: number, from = T0) {
  return Array.from({ length: n }, (_, i) => ({ time: from + i * 600, path: `/v2/radar/${from + i * 600}` }))
}

function fakeFetch(past: Array<{ time: number; path: string }>, failTile?: (url: string) => boolean) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url === 'https://api.rainviewer.com/public/weather-maps.json') {
      return Response.json({ version: '2.0', host: HOST, radar: { past, nowcast: [] } })
    }
    if (failTile?.(url)) return new Response('nope', { status: 503 })
    if (url.startsWith(HOST)) return new Response(new TextEncoder().encode(`png:${url}`), { headers: { 'Content-Type': 'image/png' } })
    return new Response('unexpected', { status: 404 })
  })
}

const text = (b: ArrayBuffer) => new TextDecoder().decode(b)

describe('radarKey', () => {
  it('names the object by UTC day and frame time', () => {
    expect(radarKey(T0, 7, 76, 51, true)).toBe('radar/2026/12/02/20261202T0820Z_7raw_76_51.png')
  })
})

describe('archiveRadar', () => {
  it('stores the three unsmoothed zoom-7 tiles of each new frame, with host, path and fetch time', async () => {
    const bucket = memoryBucket()
    const fetch = fakeFetch(frames(2))
    const r = await archiveRadar({ bucket, fetch, now: () => 1234 })
    expect(r).toEqual({ frames: 2, stored: 6, skipped: 0, failed: 0 })
    expect(radarKey(T0, 7, 76, 52, true)).toBe('radar/2026/12/02/20261202T0820Z_7raw_76_52.png')
    const obj = bucket.data.get(radarKey(T0, 7, 76, 52, true))!
    const path = `/v2/radar/${T0}/256/7/76/52/2/0_0.png`
    expect(text(obj.bytes)).toBe(`png:${HOST}${path}`)
    expect(obj.meta).toEqual({ host: HOST, path, fetchedAt: '1234' })
    expect(obj.type).toBe('image/png')
    // No smoothed zoom-6 tile any more (dropped for the IMS radar's fetches).
    expect([...bucket.data.keys()].some((k) => k.includes('_6_'))).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1 + 6)
  })

  it('lists each day once instead of asking for every object, and falls back to asking when listing fails', async () => {
    const bucket = memoryBucket()
    await archiveRadar({ bucket, fetch: fakeFetch(frames(2)), now: () => 1 })
    const pages: string[] = []
    const listing = Object.assign(bucket, {
      list: async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
        pages.push(`${prefix}${cursor ?? ''}`)
        const keys = [...bucket.data.keys()].filter((k) => k.startsWith(prefix)).sort()
        // Two pages, to follow the cursor.
        return cursor ? { objects: keys.slice(3).map((key) => ({ key })), truncated: false }
          : { objects: keys.slice(0, 3).map((key) => ({ key })), truncated: true, cursor: 'c' }
      },
    })
    const head = vi.spyOn(bucket, 'head')
    const r = await archiveRadar({ bucket: listing, fetch: fakeFetch(frames(3)), now: () => 2 })
    expect(r).toEqual({ frames: 3, stored: 3, skipped: 6, failed: 0 })
    expect(head).not.toHaveBeenCalled()
    expect(pages).toEqual(['radar/2026/12/02/', 'radar/2026/12/02/c'])
    listing.list = async () => { throw new Error('down') }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const again = await archiveRadar({ bucket: listing, fetch: fakeFetch(frames(3)), now: () => 3 })
    expect(again).toEqual({ frames: 3, stored: 0, skipped: 9, failed: 0 })
    expect(head).toHaveBeenCalledTimes(9)
    warn.mockRestore()
  })

  it('skips what is already archived, so each frame is stored once', async () => {
    const bucket = memoryBucket()
    await archiveRadar({ bucket, fetch: fakeFetch(frames(2)), now: () => 1 })
    const fetch = fakeFetch(frames(3))
    const put = vi.spyOn(bucket, 'put')
    const r = await archiveRadar({ bucket, fetch, now: () => 2 })
    expect(r).toEqual({ frames: 3, stored: 3, skipped: 6, failed: 0 })
    expect(put).toHaveBeenCalledTimes(3)
    expect(fetch).toHaveBeenCalledTimes(1 + 3)
    expect(bucket.data.get(radarKey(T0, 7, 76, 51, true))!.meta.fetchedAt).toBe('1')
  })

  it('keeps to the subrequest budget, oldest frames first, and catches up on the next run', async () => {
    const bucket = memoryBucket()
    const fetch = fakeFetch(frames(13))
    const r = await archiveRadar({ bucket, fetch, now: () => 1 })
    expect(r.stored).toBe(3 * MAX_FRAMES_PER_RUN)
    expect(fetch).toHaveBeenCalledTimes(1 + 3 * MAX_FRAMES_PER_RUN)
    // The whole hourly run: its other jobs (12), this archive, and the IMS radar archive.
    expect(12 + 1 + 3 * MAX_FRAMES_PER_RUN + 1 + MAX_IMS_PER_RUN + MAX_COMPOSITE_PER_RUN).toBeLessThanOrEqual(50)
    expect(bucket.data.has(radarKey(T0, 7, 76, 51, true))).toBe(true)
    expect(bucket.data.has(radarKey(T0 + 12 * 600, 7, 76, 51, true))).toBe(false)
    const again = await archiveRadar({ bucket, fetch: fakeFetch(frames(13)), now: () => 2 })
    expect(again.stored).toBe(3 * Math.min(MAX_FRAMES_PER_RUN, 13 - MAX_FRAMES_PER_RUN))
    expect(bucket.data.size).toBe(3 * 2 * MAX_FRAMES_PER_RUN)
  })

  it('leaves a failed tile for the next run and stores the rest', async () => {
    const bucket = memoryBucket()
    const r = await archiveRadar({ bucket, fetch: fakeFetch(frames(2), (u) => u.includes('/76/52/')), now: () => 1 })
    expect(r).toEqual({ frames: 2, stored: 4, skipped: 0, failed: 2 })
    expect([...bucket.data.keys()].some((k) => k.endsWith('_7raw_76_52.png'))).toBe(false)
  })
})

describe('radarCron', () => {
  it('never throws: a failed index or a broken bucket is only logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const down = vi.fn(async () => new Response('busy', { status: 503 }))
    await expect(radarCron(memoryBucket(), { fetch: down, now: () => 1 })).resolves.toBeUndefined()
    const broken: RadarStore = { head: async () => { throw new Error('R2 down') }, put: async () => ({}) }
    await expect(radarCron(broken, { fetch: fakeFetch(frames(1)), now: () => 1 })).resolves.toBeUndefined()
    await expect(radarCron(undefined, { fetch: down, now: () => 1 })).resolves.toBeUndefined()
    expect(warn.mock.calls.map((c) => String(c[0])).every((m) => m.startsWith('[radar-archive]'))).toBe(true)
  })
})

describe('the hourly cron', () => {
  afterEach(() => vi.unstubAllGlobals())

  function run(cron: string, env: Record<string, unknown>) {
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => { waits.push(p) }, passThroughOnException() {} } as unknown as ExecutionContext
    worker.scheduled!({ cron, scheduledTime: Date.UTC(2026, 11, 2, 9, 25), noRetry() {} } as ScheduledController, env as never, ctx)
    return Promise.allSettled(waits)
  }

  it('archives radar alongside the live jobs, and a radar failure leaves them untouched', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const imsCalls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('rainviewer')) throw new Error('RainViewer down')
      imsCalls.push(url)
      return new Response('', { status: 500 })
    }))
    const kv = { get: async () => null, put: async () => {} }
    const head = vi.fn(async () => null)
    const settled = await run('25 * * * *', { LIVE: kv, BACKUP: { head, put: async () => ({}) } })
    expect(imsCalls.some((u) => u.includes('ims.gov.il'))).toBe(true)
    // The radar job itself always resolves.
    expect(settled.length).toBeGreaterThanOrEqual(2)
    expect(settled.at(-1)).toEqual({ status: 'fulfilled', value: undefined })
  })

  it('runs even when the KV jobs cannot, and not on the 6-hourly cron', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const fetch = fakeFetch(frames(1))
    vi.stubGlobal('fetch', fetch)
    const bucket = memoryBucket()
    await run('25 * * * *', { BACKUP: bucket })
    expect([...bucket.data.keys()].filter((k) => k.startsWith("radar/")).length).toBe(3)
    fetch.mockClear()
    await run('40 */6 * * *', { BACKUP: memoryBucket() })
    expect(fetch.mock.calls.some((c) => String(c[0]).includes('rainviewer'))).toBe(false)
  })
})
