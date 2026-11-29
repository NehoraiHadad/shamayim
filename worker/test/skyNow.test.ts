import { beforeEach, describe, expect, it, vi } from 'vitest'
import { skyNow, type SkyNow } from '../src/skyNow'
import { candidateSlots, clearSkySource, servedTime, slotUrl, type SkySourceDeps } from '../src/skySource'
import { clearMemory, type SharedCache } from '../src/store'
import { fixture } from './fixtures'

const SHADMOT = { lat: 32.348, lon: 35.53 }
const MIN = 60_000
const at = (hhmm: string) => Date.parse(`2026-11-29T${hhmm}:00Z`)
/** Slots recorded in test/fixtures, by product and UTC time. */
const RECORDED = ['14:00', '14:15', '14:30']

function fakeCache(): SharedCache & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>()
  return { entries, match: async (k) => entries.get(k)?.clone(), put: async (k, res) => { entries.set(k, res) } }
}

const xml = () => new Response('<?xml version="1.0"?><ServiceExceptionReport/>', { headers: { 'Content-Type': 'text/xml;charset=UTF-8' } })

/** EUMETView as recorded: the fixture image for a recorded slot, an XML exception for any other time. */
function eumetview(url: string, served?: (time: string) => string): Response {
  const q = new URL(url).searchParams
  const product = q.get('layers')!.replace('msg_fes:', '')
  const time = q.get('time')!
  const hhmm = time.slice(11, 16)
  if (!RECORDED.includes(hhmm)) return xml()
  return new Response(fixture(`${product}-20261129T${hhmm.replace(':', '')}.png`), {
    headers: { 'Content-Type': 'image/png', Warning: `99 Nearest value used: time=${(served?.(time) ?? time).replace('Z', '.000Z')} ISO8601 (msg_fes:${product})` },
  })
}

function setup(now: number, upstream: (url: string) => Response | Promise<Response> = eumetview) {
  const cache = fakeCache()
  const pending: Promise<unknown>[] = []
  let clock = now
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => upstream(String(input)))
  const deps: SkySourceDeps = {
    cache, fetch: fetchMock as unknown as typeof fetch, now: () => clock, waitUntil: (p) => { pending.push(p) },
    timeoutMs: 1000, origin: 'https://w.test', pause: async () => undefined,
  }
  const asked = () => fetchMock.mock.calls.map(([u]) => {
    const q = new URL(String(u)).searchParams
    return `${q.get('layers')!.replace('msg_fes:', '')} ${q.get('time')!.slice(11, 16)}`
  })
  return {
    cache, deps, fetchMock, asked,
    advance: (ms: number) => { clock += ms },
    settle: () => Promise.all(pending),
    call: async (lat = SHADMOT.lat, lon = SHADMOT.lon) => skyNow(lat, lon, deps),
  }
}

beforeEach(() => {
  clearMemory()
  clearSkySource()
})

describe('skySource', () => {
  it('tries the newest slot that may be out, then older ones', () => {
    expect(candidateSlots(at('14:46'))).toEqual([at('14:30'), at('14:15'), at('14:00'), at('13:45')])
    expect(candidateSlots(at('14:43'))[0]).toBe(at('14:15'))
  })

  it('asks for the whole area in one plain PNG', () => {
    const q = new URL(slotUrl('cth', at('14:30'))).searchParams
    expect(Object.fromEntries(q)).toMatchObject({
      layers: 'msg_fes:cth', format: 'image/png', crs: 'EPSG:3857', width: '184', height: '292',
      bbox: '3650000,3320000,4110000,4050000', time: '2026-11-29T14:30:00Z',
    })
  })

  it("reads the time GeoServer served from its warning", () => {
    expect(servedTime('99 Nearest value used: time=2026-11-29T14:45:00.000Z  (msg_fes:clm)')).toBe(at('14:45'))
    expect(servedTime('99 Nearest value used: time=2026-11-29T14:00:00.000Z ISO8601 (msg_fes:cth)')).toBe(at('14:00'))
    expect(servedTime(null)).toBeNull()
  })
})

describe('skyNow', () => {
  it('answers the box of three slots, with layers and motion, from one image per product and slot', async () => {
    const t = setup(at('15:01'))
    const res = await t.call()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300')
    expect(Number(res.headers.get('X-Fetched-At'))).toBe(at('15:01'))
    const body = await res.json() as SkyNow
    expect(body).toMatchObject({ slot: '2026-11-29T14:30:00Z', size: 64, kmPerCell: 2.5 })
    expect(body.slots.map((s) => [s.time, s.tops, s.cells?.length])).toEqual([
      ['2026-11-29T14:30:00Z', true, 4096], ['2026-11-29T14:15:00Z', true, 4096], ['2026-11-29T14:00:00Z', true, 4096],
    ])
    expect(body.slots[0].cells).toMatch(/l/)
    expect(body.slots[0].cells).toMatch(/m/)
    expect(body.slots[0].cells).toMatch(/h/)
    expect(body.motion).toEqual({ vx: 5, vy: 0, cells: 1352, minutes: 30 })
    expect(Math.abs(body.offsetKm.east)).toBeLessThan(1.1)
    // 14:45 was not out yet (an XML exception); then each product of each slot once.
    expect(t.asked().sort()).toEqual(['clm 14:00', 'clm 14:15', 'clm 14:30', 'clm 14:45', 'cth 14:00', 'cth 14:15', 'cth 14:30'])
    expect(JSON.stringify(body).length).toBeLessThan(13_000)
  })

  it('serves every later request, and other isolates, without asking EUMETView again', async () => {
    const t = setup(at('15:01'))
    await t.call()
    await t.settle()
    const asked = t.fetchMock.mock.calls.length
    await t.call(31.77, 35.21)
    clearMemory() // as if another isolate answered: only the shared cache is left
    clearSkySource()
    t.advance(MIN)
    expect((await t.call(29.56, 34.95)).status).toBe(200)
    expect(t.fetchMock).toHaveBeenCalledTimes(asked)
  })

  it('asks for a slot that was not out again only after two minutes', async () => {
    const t = setup(at('15:01'))
    await t.call()
    await t.settle()
    t.advance(MIN)
    await t.call()
    expect(t.asked().filter((a) => a === 'clm 14:45')).toHaveLength(1)
    t.advance(MIN + 1000)
    await t.call()
    expect(t.asked().filter((a) => a === 'clm 14:45')).toHaveLength(2)
  })

  it('takes another time served in place of the slot for a slot not out', async () => {
    // GeoServer's nearest value: asked for 14:30, served 14:15's image.
    const t = setup(at('14:46'), (url) => eumetview(url, (time) => (time.includes('14:30') ? '2026-11-29T14:15:00Z' : time)))
    const body = await (await t.call()).json() as SkyNow
    expect(body.slot).toBe('2026-11-29T14:15:00Z')
    expect(body.slots[2].cells).toBeNull() // 13:45 was not recorded
    expect(body.motion?.minutes).toBe(15)
  })

  it('falls back to the slot before when EUMETView fails, and marks the answer stale', async () => {
    const t = setup(at('14:46'), (url) => (url.includes('clm') && url.includes('14%3A30') ? new Response('busy', { status: 503 }) : eumetview(url)))
    const res = await t.call()
    expect(res.headers.get('X-Cache')).toBe('STALE')
    const body = await res.json() as SkyNow
    expect(body.slot).toBe('2026-11-29T14:15:00Z')
    // Asked twice (one retry), then left alone for a while.
    expect(t.asked().filter((a) => a === 'clm 14:30')).toHaveLength(2)
    await t.call()
    expect(t.asked().filter((a) => a === 'clm 14:30')).toHaveLength(2)
  })

  it('keeps cloud without its heights as unknown layer, and an unreadable slot as unknown', async () => {
    const t = setup(at('15:01'), (url) => {
      if (url.includes('cth')) return new Response('busy', { status: 503 })
      if (url.includes('14%3A15')) return new Response(new Uint8Array([137, 80, 78, 71, 1, 2]), { headers: { 'Content-Type': 'image/png' } })
      return eumetview(url)
    })
    const body = await (await t.call()).json() as SkyNow
    expect(body.slots.map((s) => s.tops)).toEqual([false, false, false])
    expect(body.slots[0].cells).toMatch(/^[.c]+$/)
    expect(body.slots[1].cells).toBeNull()
    // The slot in between is unknown: the motion spans the 30 minutes from the oldest to the newest.
    expect(body.motion?.minutes).toBe(30)
  })

  it('shares one request among concurrent callers', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const t = setup(at('14:46'), async (url) => { await gate; return eumetview(url) })
    const calls = Promise.all([t.call(), t.call(31.77, 35.21), t.call()])
    await vi.waitFor(() => expect(t.fetchMock).toHaveBeenCalled())
    release()
    const answers = await calls
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200])
    expect(t.asked().sort()).toEqual(['clm 14:00', 'clm 14:15', 'clm 14:30', 'cth 14:00', 'cth 14:15', 'cth 14:30'])
  })

  it('refuses a place outside the area without asking EUMETView', async () => {
    const t = setup(at('15:01'))
    const res = await t.call(48.85, 2.35)
    expect(res.status).toBe(400)
    expect(t.fetchMock).not.toHaveBeenCalled()
  })

  it('answers 502 when no recent slot can be read', async () => {
    const t = setup(at('15:01'), () => new Response('busy', { status: 503 }))
    const res = await t.call()
    expect(res.status).toBe(502)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ error: true, reason: 'Satellite images unavailable' })
  })
})
