import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProxyDeps } from '../src/proxy'
import { compact, DAILY_BUDGET, gridCentre, REFRESH_CALLS, ringPoints, skyAhead, skyAheadQuery, upstreamQuery, type SkyAhead } from '../src/skyAhead'
import { clearMemory, type SharedCache } from '../src/store'

const MIN = 60_000
const HOURS = Array.from({ length: 48 }, (_, h) => `2026-11-${h < 24 ? 29 : 30}T${String(h % 24).padStart(2, '0')}:00`)

function fakeCache(): SharedCache & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>()
  return { entries, match: async (k) => entries.get(k)?.clone(), put: async (k, res) => { entries.set(k, res) } }
}

/** Open-Meteo's multi-location answer, synthetic: each point's cover from its index and the hour. */
function openMeteo(url: string, cover: (point: number, hour: number) => number | null = (p, h) => (p + h) % 101): Response {
  const q = new URL(url).searchParams
  const lats = q.get('latitude')!.split(',')
  const body = lats.map((_, p) => {
    const hourly: Record<string, unknown> = { time: HOURS }
    for (const column of ['cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high']) {
      hourly[`${column}_icon_seamless`] = HOURS.map((_, h) => cover(p, h))
      hourly[`${column}_ecmwf_ifs025`] = HOURS.map((_, h) => { const v = cover(p, h); return v === null ? null : v / 2 })
    }
    return { latitude: Number(lats[p]), hourly }
  })
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function setup(upstream: (url: string) => Response = (u) => openMeteo(u)) {
  const cache = fakeCache()
  const pending: Promise<unknown>[] = []
  let clock = Date.parse('2026-11-29T12:00:00Z')
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => upstream(String(input)))
  const deps: ProxyDeps = { cache, fetch: fetchMock as unknown as typeof fetch, now: () => clock,
    waitUntil: (p) => { pending.push(p) }, timeoutMs: 1000 }
  return {
    cache, fetchMock,
    advance: (ms: number) => { clock += ms },
    settle: () => Promise.all(pending),
    call: (query: string) => skyAhead(new URL(`https://w.test/v1/sky-ahead?${query}`), deps),
  }
}

beforeEach(() => clearMemory())

describe('the shared grid', () => {
  it('snaps places to 0.2°, so nearby users share one answer', () => {
    expect(gridCentre(32.348, 35.53)).toEqual({ lat: 32.4, lon: 35.6 })
    expect(gridCentre(32.29, 35.49)).toEqual({ lat: 32.2, lon: 35.4 })
    const a = skyAheadQuery(new URLSearchParams('latitude=32.348&longitude=35.53&timezone=Asia/Jerusalem'))
    const b = skyAheadQuery(new URLSearchParams('timezone=Asia/Jerusalem&longitude=35.62&latitude=32.43'))
    expect(a).toEqual(b)
    expect(a.ok && a.query).toBe('latitude=32.4&longitude=35.6&timezone=Asia%2FJerusalem')
  })

  it('refuses a missing, bad or outside place, and parameters it does not know', () => {
    expect(skyAheadQuery(new URLSearchParams('latitude=32.3')).ok).toBe(false)
    expect(skyAheadQuery(new URLSearchParams('latitude=32.3&longitude=x')).ok).toBe(false)
    expect(skyAheadQuery(new URLSearchParams('latitude=40.7&longitude=-74')).ok).toBe(false)
    expect(skyAheadQuery(new URLSearchParams('latitude=32.3&longitude=35.5&hourly=temperature_2m')).ok).toBe(false)
    expect(skyAheadQuery(new URLSearchParams('latitude=32.3&longitude=35.5&timezone=;drop')).ok).toBe(false)
  })
})

describe('the ring', () => {
  it('is the grid point and 8 directions at 15 and 40 km, north first and clockwise', () => {
    const points = ringPoints({ lat: 32.3, lon: 35.5 })
    expect(points).toHaveLength(17)
    expect(REFRESH_CALLS).toBe(17)
    expect(points[0]).toEqual({ lat: 32.3, lon: 35.5, east: 0, north: 0 })
    // North at 15 km, east at 15 km, south-west at 40 km.
    expect(points[1]).toMatchObject({ east: 0, north: 15 })
    expect(points[1].lat).toBeCloseTo(32.3 + 15 / 111.195, 4)
    expect(points[3]).toMatchObject({ east: 15, north: 0 })
    expect(points[3].lon).toBeCloseTo(35.5 + 15 / (111.195 * Math.cos(32.3 * Math.PI / 180)), 4)
    expect(points[9 + 5].east).toBeCloseTo(-40 / Math.SQRT2, 3)
    expect(points[9 + 5].north).toBeCloseTo(-40 / Math.SQRT2, 3)
  })

  it('asks Open-Meteo once for all 17 points, the four covers of both models, for 2 days', () => {
    const q = new URLSearchParams(upstreamQuery('latitude=32.3&longitude=35.5&timezone=Asia%2FJerusalem'))
    expect(q.get('latitude')!.split(',')).toHaveLength(17)
    expect(q.get('longitude')!.split(',')).toHaveLength(17)
    expect(q.get('hourly')).toBe('cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high')
    expect(q.get('models')).toBe('icon_seamless,ecmwf_ifs025')
    expect(q.get('forecast_days')).toBe('2')
    expect(q.get('timezone')).toBe('Asia/Jerusalem')
  })
})

describe('compact', () => {
  it('keeps the hours and, per model and layer, a row a point of whole percents', async () => {
    const body = await openMeteo(`https://x.test/?latitude=${Array(17).fill(1).join(',')}`, (p, h) => (p === 3 && h === 2 ? null : p + h + 0.4)).text()
    const answer = JSON.parse(compact(body, { lat: 32.3, lon: 35.5 })) as SkyAhead
    expect(answer.centre).toEqual({ lat: 32.3, lon: 35.5 })
    expect(answer.ringKm).toEqual([15, 40])
    expect(answer.directions).toBe(8)
    expect(answer.times).toEqual(HOURS)
    expect(answer.icon.low).toHaveLength(17)
    expect(answer.icon.low[4][5]).toBe(9)
    expect(answer.ecmwf.high[4][5]).toBe(5) // 9.4 / 2 = 4.7
    expect(answer.icon.total[3][2]).toBeNull()
  })

  it('refuses an answer that is not one location a point, or whose hours differ', async () => {
    expect(() => compact('{"hourly":{}}', { lat: 0, lon: 0 })).toThrow()
    const body = JSON.parse(await openMeteo(`https://x.test/?latitude=${Array(17).fill(1).join(',')}`).text())
    body[7].hourly.time = HOURS.slice(1)
    expect(() => compact(JSON.stringify(body), { lat: 0, lon: 0 })).toThrow()
  })
})

describe('/v1/sky-ahead', () => {
  it('answers from one upstream call, and nearby places from the shared copy', async () => {
    const t = setup()
    const first = await t.call('latitude=32.348&longitude=35.53&timezone=Asia/Jerusalem')
    await t.settle()
    expect(first.status).toBe(200)
    expect(first.headers.get('X-Cache')).toBe('MISS')
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=10800')
    const answer = await first.json() as SkyAhead
    expect(answer.centre).toEqual({ lat: 32.4, lon: 35.6 })
    expect(answer.icon.mid[16]).toHaveLength(48)
    const near = await t.call('latitude=32.43&longitude=35.62&timezone=Asia/Jerusalem')
    expect(near.headers.get('X-Cache')).toBe('HIT')
    expect(t.fetchMock).toHaveBeenCalledTimes(1)
    const url = new URL(String(t.fetchMock.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast')
  })

  it('stays fresh for 3 hours, then asks again; on a 429 it serves the stale copy', async () => {
    const t = setup()
    await t.call('latitude=32.34&longitude=35.53')
    await t.settle()
    t.advance(179 * MIN)
    expect((await t.call('latitude=32.34&longitude=35.53')).headers.get('X-Cache')).toBe('HIT')
    t.advance(2 * MIN)
    t.fetchMock.mockImplementation(async () => new Response('{"error":true,"reason":"Daily API request limit exceeded"}', { status: 429 }))
    const stale = await t.call('latitude=32.34&longitude=35.53')
    expect(stale.status).toBe(200)
    expect(stale.headers.get('X-Cache')).toBe('STALE')
    expect(stale.headers.get('X-Stale-Reason')).toBe('upstream 429')
    expect(t.fetchMock).toHaveBeenCalledTimes(2)
    // Without a copy, the refusal is passed on as Open-Meteo gave it.
    const fresh = await t.call('latitude=31.8&longitude=35.2')
    expect(fresh.status).toBe(429)
  })

  it('coalesces concurrent misses into one upstream call', async () => {
    const t = setup()
    const answers = await Promise.all([t.call('latitude=32.34&longitude=35.53'), t.call('latitude=32.43&longitude=35.62')])
    expect(answers.map((r) => r.status)).toEqual([200, 200])
    expect(t.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('gives a 502 for an answer of the wrong shape, and a 400 outside the area', async () => {
    const t = setup(() => new Response('{"latitude":1}', { headers: { 'Content-Type': 'application/json' } }))
    expect((await t.call('latitude=32.34&longitude=35.53')).status).toBe(502)
    expect((await t.call('latitude=51.5&longitude=0')).status).toBe(400)
    expect(t.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps to the daily budget: past it nothing goes upstream, a stale copy is served, and the next day starts anew', async () => {
    const t = setup()
    const budget = `https://budget.shamayim/sky-ahead/2026-11-29`
    const spent = async () => Number(await (await t.cache.match(budget))?.text())
    await t.call('latitude=32.34&longitude=35.53')
    await t.settle()
    expect(await spent()).toBe(REFRESH_CALLS)
    // Nearly spent: the next refresh would pass the budget.
    await t.cache.put(budget, new Response(String(DAILY_BUDGET - REFRESH_CALLS + 1)))
    t.advance(181 * MIN)
    const stale = await t.call('latitude=32.34&longitude=35.53')
    expect(stale.status).toBe(200)
    expect(stale.headers.get('X-Cache')).toBe('STALE')
    expect(stale.headers.get('X-Stale-Reason')).toBe('upstream 429')
    // A cell with no copy gets the refusal, and the app falls back to its own cover.
    expect((await t.call('latitude=31.8&longitude=35.2')).status).toBe(429)
    expect(t.fetchMock).toHaveBeenCalledTimes(1)
    // A new UTC day has a budget of its own.
    t.advance(12 * 60 * MIN)
    expect((await t.call('latitude=31.8&longitude=35.2')).status).toBe(200)
    expect(t.fetchMock).toHaveBeenCalledTimes(2)
  })
})
