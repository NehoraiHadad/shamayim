import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { createOpenTiff } from '../../src/data/land/cogReader'
import { decodeNearGrid } from '../../src/data/land/nearWire'
import type { NearLandGrid } from '../../src/data/land/nearTypes'
import { fetchNearLand, STAC_SEARCH, type StacItem } from '../../src/data/land/satellite'
import { toUtm } from '../../src/data/land/utm'
import { countedFetch, EPOCH_MS, epochStart, landNear, MAX_UPSTREAM_REQUESTS, type LandNearDeps } from '../src/landNear'
import { fileServer, writeCog } from './syntheticCog'

const NOW = Date.UTC(2026, 11, 18, 10)
const EPOCH = epochStart(NOW)
const ZONE = 36

/** A deterministic pixel hash, so every band has texture and aggregation has real work to do. */
const hash = (x: number, y: number, k: number) => {
  let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return (h ^ (h >>> 16)) >>> 0
}

/**
 * Two acquisitions around a place: the newer with its eastern 40 % under cloud (so the grid must fill from the older),
 * scattered water and snow, the bands on different lattices from the SCL's (as Sentinel-2's 10/20 m bands are).
 */
function scene(lat: number, lon: number, tag: string) {
  const c = toUtm(lat, lon, ZONE, false)
  const files = new Map<string, Uint8Array>()
  const items: StacItem[] = []
  for (const [d, date] of ['2026-12-12', '2026-12-07'].entries()) {
    const cog = (name: string, res: number, shift: number, samples: 1 | 3, bits: 8 | 16, value: (x: number, y: number, e: number, s: number) => number) => {
      const west = Math.floor((c.e - 7000) / res) * res + shift, north = Math.ceil((c.n + 7000) / res) * res + shift
      const width = Math.round(14000 / res), height = width
      const values = new Uint16Array(width * height * samples)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const e = west + (x + 0.5) * res
        for (let s = 0; s < samples; s++) values[(y * width + x) * samples + s] = value(x, y, e, s)
      }
      const href = `https://cogs.test/${tag}/${date}/${name}.tif`
      files.set(href, writeCog({ width, height, samples, bits, west, north, res, zone: ZONE, values }))
      return href
    }
    const scl = cog('SCL', 40, 0, 1, 8, (x, y, e) => {
      if (d === 0 && e > c.e + 1000) return 9
      const h = hash(x, y, d) % 97
      return h < 3 ? 6 : h < 5 ? 11 : h < 9 ? 8 : 4
    })
    const band = (k: number) => (x: number, y: number) => 300 + (hash(x, y, k + d * 10) % 4000)
    items.push({
      properties: { datetime: `${date}T08:30:00Z`, 's2:processing_baseline': '05.13', 'earthsearch:boa_offset_applied': true },
      assets: {
        scl: { href: scl },
        visual: { href: cog('TCI', 40, 10, 3, 8, (x, y, _e, s) => hash(x, y, 50 + s + d) % 256) },
        red: { href: cog('B04', 30, 0, 1, 16, band(1)), 'raster:bands': [{ scale: 0.0001, offset: -0.1, nodata: 0 }] },
        nir: { href: cog('B08', 30, 0, 1, 16, band(2)), 'raster:bands': [{ scale: 0.0001, offset: -0.1, nodata: 0 }] },
        green: { href: cog('B03', 40, 20, 1, 16, band(3)), 'raster:bands': [{ scale: 0.0001, offset: -0.1, nodata: 0 }] },
        swir16: { href: cog('B11', 40, 0, 1, 16, band(4)), 'raster:bands': [{ scale: 0.0001, offset: -0.1, nodata: 0 }] },
      },
    })
  }
  return fileServer(files, (url) => (url.startsWith(STAC_SEARCH) ? { features: items } : undefined))
}

function memoryDeps(fetchImpl: typeof fetch, now = NOW): LandNearDeps & { pending: Promise<unknown>[]; objects: Map<string, { body: ArrayBuffer; epoch: string }> } {
  const entries = new Map<string, Response>()
  const objects = new Map<string, { body: ArrayBuffer; epoch: string }>()
  const pending: Promise<unknown>[] = []
  return {
    pending, objects,
    cache: { match: async (k) => entries.get(k)?.clone(), put: async (k, r) => { entries.set(k, r) } },
    bucket: {
      get: async (name: string) => {
        const o = objects.get(name)
        return o ? { customMetadata: { epoch: o.epoch }, arrayBuffer: async () => o.body.slice(0) } : null
      },
      put: async (name: string, body: ArrayBuffer, opts?: { customMetadata?: Record<string, string> }) => {
        objects.set(name, { body, epoch: opts?.customMetadata?.epoch ?? '' })
      },
    } as unknown as LandNearDeps['bucket'],
    fetch: fetchImpl, now: () => now, waitUntil: (p) => { pending.push(p) }, origin: 'https://w.test',
  }
}

const url = (lat: number, lon: number) => new URL(`https://w.test/v1/land-near?latitude=${lat}&longitude=${lon}`)

async function gridOf(res: Response): Promise<NearLandGrid> {
  const grid = decodeNearGrid(new Uint8Array(gunzipSync(new Uint8Array(await res.arrayBuffer()))))
  if (!grid) throw new Error('not a grid')
  return grid
}

/** Bit for bit: every scalar, and every array's bytes (NaN payloads included). */
function expectIdentical(a: NearLandGrid, b: NearLandGrid) {
  for (const key of Object.keys(a) as (keyof NearLandGrid)[]) {
    const x = a[key], y = b[key]
    if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) {
      expect(new Uint8Array(y.buffer, y.byteOffset, y.byteLength), key).toEqual(new Uint8Array(x.buffer, x.byteOffset, x.byteLength))
    } else {
      expect(y, key).toEqual(x)
    }
  }
}

const PLACES: [number, number][] = [[32.3465, 35.5325], [31.7683, 35.2137], [30.6097, 34.8011]]

describe('/v1/land-near makes the grid the app would have made', () => {
  const app = new Map<string, NearLandGrid>()
  beforeAll(async () => {
    // The app's own path first: geotiff's own (pako) inflate. The Worker's runs on the runtime's DecompressionStream.
    for (const [lat, lon] of PLACES) {
      const { fetchImpl } = scene(lat, lon, `${lat}`)
      const grid = await fetchNearLand({ lat, lon }, undefined, new Date(EPOCH), { fetchImpl, openTiff: createOpenTiff(fetchImpl) })
      if (!grid) throw new Error('no app grid')
      app.set(`${lat}`, grid)
    }
  }, 60_000)

  it.each(PLACES)('identical at %s, %s', async (lat, lon) => {
    const expected = app.get(`${lat}`)!
    // The synthetic scene fills from the older date, so both acquisitions and every channel are exercised.
    expect(new Set(expected.acquisitions.map((a) => a.date))).toEqual(new Set(['2026-12-12', '2026-12-07']))
    expect(expected.ndsi.some(Number.isFinite) && expected.snow.some((v) => v > 0)).toBe(true)
    const deps = memoryDeps(scene(lat, lon, `${lat}`).fetchImpl)
    const res = await landNear(url(lat, lon), deps)
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Cache')).toBe('MISS')
    expectIdentical(expected, await gridOf(res))
  }, 60_000)
})

describe('/v1/land-near caching', () => {
  const [lat, lon] = PLACES[0]

  it('answers a second request from the cache and R2, without upstream', async () => {
    const server = scene(lat, lon, 'cache')
    const deps = memoryDeps(server.fetchImpl)
    const first = await gridOf(await landNear(url(lat, lon), deps))
    await Promise.all(deps.pending)
    const used = server.requests()
    expect(used).toBeLessThanOrEqual(MAX_UPSTREAM_REQUESTS)
    const again = await landNear(url(lat, lon), deps)
    expect(again.headers.get('X-Cache')).toBe('HIT')
    expectIdentical(first, await gridOf(again))
    expect(server.requests()).toBe(used)
    expect([...deps.objects.values()][0].epoch).toBe(String(EPOCH))

    // Another data centre (empty Cache API), same epoch: the R2 copy.
    const elsewhere = { ...memoryDeps(server.fetchImpl), bucket: deps.bucket, objects: deps.objects }
    const fromR2 = await landNear(url(lat, lon), elsewhere)
    expect(fromR2.headers.get('X-Cache')).toBe('HIT')
    expect(server.requests()).toBe(used)
  }, 60_000)

  it('computes as of the epoch start, so the imagery date does not depend on the hour', async () => {
    const asked: Date[] = []
    const deps = memoryDeps(fetch, EPOCH + EPOCH_MS - 1)
    deps.makeGrid = async (_lat, _lon, asOf) => { asked.push(asOf); return null }
    const res = await landNear(url(lat, lon), deps)
    expect(res.status).toBe(204)
    expect(asked.map((d) => d.getTime())).toEqual([EPOCH])
    // Remembered: no second computation.
    await Promise.all(deps.pending)
    expect((await landNear(url(lat, lon), deps)).status).toBe(204)
    expect(asked).toHaveLength(1)
  })

  it('a new epoch recomputes; if that fails, the last epoch\'s grid is served, else 503', async () => {
    const server = scene(lat, lon, 'stale')
    const deps = memoryDeps(server.fetchImpl)
    const old = await gridOf(await landNear(url(lat, lon), deps))
    await Promise.all(deps.pending)
    const next = { ...memoryDeps(() => Promise.reject(new Error('down')), NOW + EPOCH_MS), bucket: deps.bucket, objects: deps.objects }
    const res = await landNear(url(lat, lon), next)
    expect(res.headers.get('X-Cache')).toBe('STALE')
    expect(res.headers.get('X-Epoch')).toBe(String(EPOCH))
    expectIdentical(old, await gridOf(res))

    const none = memoryDeps(() => Promise.reject(new Error('down')))
    expect((await landNear(url(lat, lon), none)).status).toBe(503)
  }, 60_000)

  it('never keeps a grid thinner than the app\'s: a failed band read or a spent request budget is a 503', async () => {
    const server = scene(lat, lon, 'thin')
    const failing = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('B08.tif') ? new Response('busy', { status: 503 }) : server.fetchImpl(input, init)) as typeof fetch
    expect((await landNear(url(lat, lon), memoryDeps(failing))).status).toBe(503)

    const deps = memoryDeps(server.fetchImpl)
    deps.makeGrid = async (_lat, _lon, _asOf, fetchImpl) => {
      for (let i = 0; i <= MAX_UPSTREAM_REQUESTS; i++) await fetchImpl('https://cogs.test/x').catch(() => null)
      return null
    }
    expect((await landNear(url(lat, lon), deps)).status).toBe(503)
  }, 60_000)

  it('refuses anything but a point', async () => {
    const deps = memoryDeps(fetch)
    for (const q of ['latitude=32', 'latitude=95&longitude=35', 'latitude=32&longitude=35&x=1', 'latitude=abc&longitude=35']) {
      expect((await landNear(new URL(`https://w.test/v1/land-near?${q}`), deps)).status).toBe(400)
    }
  })

  it('counts requests', async () => {
    const f = countedFetch(async () => new Response('ok'), 2)
    await f('a'); await f('b')
    await expect(f('c')).rejects.toThrow(/more than 2/)
  })
})
