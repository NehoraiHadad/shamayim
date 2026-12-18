import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { Place } from '../../config/place'
import { makeNearBuffers } from './nearGrid'
import { fetchNearLandShared, nearSavedAt, savesData } from './nearRemote'
import type { NearLandGrid } from './nearTypes'
import { decodeNearGrid, encodeNearGrid } from './nearWire'

const PLACE: Place = { id: 'shadmot-mehola', nameHe: 'שדמות מחולה', regionHe: '', lat: 32.3465, lon: 35.5325, timezone: 'Asia/Jerusalem' }

function grid(): NearLandGrid {
  const size = 4
  const b = makeNearBuffers(size)
  b.rgb.set([10, 20, 30], 3)
  b.ndvi[1] = 0.4123456; b.ndvi[2] = -0
  b.valid[1] = 0.75; b.rgbValid[1] = 1; b.ndviValid[1] = 1 / 3
  b.acqIndex[1] = 0; b.ndviAcqIndex[2] = 1
  // A NaN with a payload of its own must survive too.
  new Uint32Array(b.snow.buffer)[3] = 0x7fc00abc
  return {
    date: '2026-12-12', source: 's2:2026-12-12', fetchedAt: 1797552000000, lat: 32.3465, lon: 35.5325,
    utmZone: 36, utmSouth: false, originE: 731234.5678901, originN: 3586789.1234567, reachM: 200, stepM: 100,
    ...b, acquisitions: [{ date: '2026-12-12' }, { date: '2026-12-07' }],
  }
}

const bytesOf = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)

describe('near grid wire form', () => {
  it('round-trips every value bit for bit', () => {
    const g = grid()
    const back = decodeNearGrid(encodeNearGrid(g))!
    for (const key of Object.keys(g) as (keyof NearLandGrid)[]) {
      const x = g[key], y = back[key]
      if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) expect(bytesOf(y), key).toEqual(bytesOf(x))
      else expect(y, key).toEqual(x)
    }
  })

  it('refuses what is not a grid', () => {
    expect(decodeNearGrid(new Uint8Array([1, 2, 3]))).toBeNull()
    const bytes = encodeNearGrid(grid())
    expect(decodeNearGrid(bytes.subarray(0, bytes.length - 4))).toBeNull()
    const other = bytes.slice(); other[4] = 99
    expect(decodeNearGrid(other)).toBeNull()
  })
})

describe('near grid from the Worker, else from Sentinel-2', () => {
  const served = (res: () => Response) => {
    const urls: string[] = []
    const fetchImpl = (async (u: RequestInfo | URL) => { urls.push(String(u)); return res() }) as typeof fetch
    return { urls, fetchImpl }
  }
  const direct = () => {
    const calls: { lat: number; lon: number }[] = []
    return { calls, fn: async (p: { lat: number; lon: number }) => { calls.push(p); return grid() } }
  }
  const signal = new AbortController().signal

  it('takes the Worker\'s grid, and asks at the place\'s point (a GPS place\'s snapped to 0.01°)', async () => {
    const { urls, fetchImpl } = served(() => new Response(gzipSync(encodeNearGrid(grid()))))
    const d = direct()
    const got = await fetchNearLandShared(PLACE, signal, { fetchImpl, direct: d.fn, url: undefined, saveData: false })
    // Without a Worker base (tests, local dev) there is no route: straight to the direct read.
    expect(urls).toEqual([])
    expect(d.calls).toHaveLength(1)
    expect(got).not.toBeNull()

    const viaWorker = await fetchNearLandShared(PLACE, signal, { fetchImpl, direct: d.fn, url: 'https://w.test/v1/land-near?x', saveData: false })
    expect(urls).toEqual(['https://w.test/v1/land-near?x'])
    expect(d.calls).toHaveLength(1)
    expect(bytesOf(viaWorker!.ndvi)).toEqual(bytesOf(grid().ndvi))
  })

  it('204 is "no imagery": null, without reading Sentinel-2', async () => {
    const d = direct()
    const { fetchImpl } = served(() => new Response(null, { status: 204 }))
    expect(await fetchNearLandShared(PLACE, signal, { fetchImpl, direct: d.fn, url: 'https://w.test/x', saveData: false })).toBeNull()
    expect(d.calls).toHaveLength(0)
  })

  it('falls back to the direct read on a failure or a body that is not a grid; never on Save-Data', async () => {
    for (const res of [() => new Response('busy', { status: 503 }), () => new Response('nope', { status: 404 }), () => new Response(gzipSync(new Uint8Array([1, 2])))]) {
      const d = direct()
      const got = await fetchNearLandShared(PLACE, signal, { fetchImpl: served(res).fetchImpl, direct: d.fn, url: 'https://w.test/x', saveData: false })
      expect(d.calls).toEqual([{ lat: PLACE.lat, lon: PLACE.lon }])
      expect(got).not.toBeNull()
    }
    const d = direct()
    const failing = (async () => { throw new TypeError('offline') }) as typeof fetch
    expect(await fetchNearLandShared(PLACE, signal, { fetchImpl: failing, direct: d.fn, url: 'https://w.test/x', saveData: true })).toBeNull()
    expect(d.calls).toHaveLength(0)
  })

  it('reads Save-Data and 2G from the connection', () => {
    expect(savesData({ connection: { saveData: true } })).toBe(true)
    expect(savesData({ connection: { effectiveType: '2g' } })).toBe(true)
    expect(savesData({ connection: { effectiveType: '4g' } })).toBe(false)
    expect(savesData({})).toBe(false)
  })

  it('a Worker grid is fresh from its epoch, never from the future', () => {
    expect(nearSavedAt(grid(), 1797600000000)).toBe(1797552000000)
    expect(nearSavedAt(grid(), 1797500000000)).toBe(1797500000000)
  })
})
