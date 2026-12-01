import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handle } from '../src/index'
import { metnoForecast, metUrl, type MetDeps } from '../src/metno'
import { clearMemory, type SharedCache } from '../src/store'
import { fixture } from './fixtures'
import { RECORDED_AT } from './metnoCases'

const QUERY = 'latitude=32.3465&longitude=35.5325&timezone=Asia%2FJerusalem&models=icon_seamless%2Cecmwf_ifs025&forecast_days=7&past_days=1&wind_speed_unit=kmh'
const MET_BODY = new TextDecoder().decode(fixture('metno-shadmot-mehola.json'))
const IMS_BODY = new TextDecoder().decode(fixture('ims-city-portal-75.json'))
const EXPIRES = 'Tue, 01 Dec 2026 13:53:56 GMT'
const LAST_MODIFIED = 'Tue, 01 Dec 2026 13:23:08 GMT'

function fakeCache(): SharedCache & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>()
  return { entries, match: async (k) => entries.get(k)?.clone(), put: async (k, res) => { entries.set(k, res) } }
}

type Answer = () => Response | Promise<Response>

function setup({ met = () => new Response(MET_BODY, { headers: { Expires: EXPIRES, 'Last-Modified': LAST_MODIFIED } }),
  ims = () => new Response(IMS_BODY) }: { met?: Answer; ims?: Answer } = {}) {
  let now = RECORDED_AT
  const pending: Promise<unknown>[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('api.met.no') ? met() : ims())
  const deps: MetDeps = {
    cache: fakeCache(), fetch: fetchMock as unknown as typeof fetch, now: () => now,
    waitUntil: (p) => { pending.push(p) }, timeoutMs: 1000, origin: 'https://w.test',
  }
  const metCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('api.met.no'))
  const imsCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('ims.gov.il'))
  return {
    deps, fetchMock, metCalls, imsCalls,
    advance: (ms: number) => { now += ms },
    call: async (query = QUERY) => { const res = await metnoForecast(query, deps); await Promise.all(pending); return res },
  }
}

describe('MET Norway fallback', () => {
  it('asks MET with an identifying User-Agent and 4 decimals, and answers marked in Open-Meteo\'s shape', async () => {
    const t = setup()
    const res = (await t.call('latitude=32.346512&longitude=35.53249&timezone=Asia%2FJerusalem&forecast_days=7'))!
    const [url, init] = t.metCalls()[0]
    expect(url).toBe('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=32.3465&lon=35.5325')
    expect((init as RequestInit).headers).toMatchObject({ 'User-Agent': 'shamayim-weather/1.0 github.com/NehoraiHadad/shamayim' })
    expect(String(t.imsCalls()[0][0])).toBe('https://ims.gov.il/he/full_forecast_data/75')
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Source')).toBe('met-norway')
    expect(res.headers.get('X-Cache')).toBe('FALLBACK')
    expect(res.headers.get('X-Fetched-At')).toBe(String(Date.parse('2026-12-01T13:19:27Z')))
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300')
    const body = await res.json() as Record<string, unknown>
    expect(body.source).toBe('met-norway')
    expect(body.sourceIms).toEqual({ id: '75', name: 'בית שאן', km: 17.1 })
  })

  it('metUrl rounds to 4 decimals (MET refuses more)', () => {
    expect(metUrl(32.123456, -0.000049)).toBe('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=32.1235&lon=0')
  })

  it('keeps MET\'s answer until its Expires, then revalidates with If-Modified-Since', async () => {
    const t = setup()
    await t.call()
    t.advance(4 * 60_000) // 13:52:30, before Expires 13:53:56; the 10-minute floor keeps it to 13:58:30
    await t.call()
    expect(t.metCalls()).toHaveLength(1)
    t.advance(7 * 60_000) // 13:59:30
    const fresh = vi.fn(() => new Response(null, { status: 304, headers: { Expires: 'Tue, 01 Dec 2026 14:30:00 GMT' } }))
    t.fetchMock.mockImplementation(async (input) => String(input).includes('api.met.no') ? fresh() : new Response(IMS_BODY))
    const res = await t.call()
    expect(t.metCalls()).toHaveLength(2)
    expect((t.metCalls()[1][1] as RequestInit).headers).toMatchObject({ 'If-Modified-Since': LAST_MODIFIED })
    expect((await res!.json() as { source: string }).source).toBe('met-norway')
  })

  it('keeps each IMS city an hour', async () => {
    const t = setup()
    await t.call()
    t.advance(59 * 60_000)
    await t.call()
    expect(t.imsCalls()).toHaveLength(1)
    t.advance(2 * 60_000)
    await t.call()
    expect(t.imsCalls()).toHaveLength(2)
  })

  it('without IMS, still answers, with no rain chance or gusts', async () => {
    const t = setup({ ims: () => new Response('<html>', { status: 503 }) })
    const body = await (await t.call())!.json() as { sourceIms?: unknown; hourly: Record<string, unknown> }
    expect(body.sourceIms).toBeUndefined()
    expect(body.hourly).not.toHaveProperty('precipitation_probability_ecmwf_ifs025')
  })

  it('answers null when MET fails and nothing is kept, and serves the kept answer when MET fails later', async () => {
    expect(await setup({ met: () => new Response('', { status: 500 }) }).call()).toBeNull()
    expect(await setup({ met: () => { throw new TypeError('network') } }).call()).toBeNull()
    expect(await setup({ met: () => new Response('{"oops":1}') }).call()).toBeNull()
    const t = setup()
    await t.call()
    t.advance(30 * 60_000)
    t.fetchMock.mockImplementation(async (input) => String(input).includes('api.met.no') ? new Response('', { status: 502 }) : new Response(IMS_BODY))
    expect((await t.call())?.status).toBe(200)
  })

  it('asks the IMS city alongside MET, not after it', async () => {
    let releaseMet!: () => void
    const metHeld = new Promise<void>((r) => { releaseMet = r })
    const t = setup({ met: async () => { await metHeld; return new Response(MET_BODY, { headers: { Expires: EXPIRES } }) } })
    const answer = t.call()
    await vi.waitFor(() => expect(t.imsCalls()).toHaveLength(1))
    expect(t.metCalls()).toHaveLength(1)
    releaseMet()
    const body = await (await answer)!.json() as { sourceIms?: { id: string } }
    expect(body.sourceIms?.id).toBe('75')
    expect(t.imsCalls()).toHaveLength(1)
  })

  it('a place outside Israel asks no IMS city', async () => {
    const t = setup()
    await t.call('latitude=59.91&longitude=10.75&timezone=Europe%2FOslo&forecast_days=3')
    expect(t.imsCalls()).toHaveLength(0)
  })
})

describe('FORCE_FALLBACK', () => {
  const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
  const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache
  const env = { ALLOWED_ORIGINS: 'http://localhost:5173', FORCE_FALLBACK: '1' }

  beforeEach(() => {
    clearMemory()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('api.met.no')) return new Response(MET_BODY, { headers: { Expires: EXPIRES } })
      if (url.includes('ims.gov.il')) return new Response(IMS_BODY)
      return new Response('{"latitude":1}', { headers: { 'Content-Type': 'application/json' } })
    }))
  })

  it('on localhost, skips Open-Meteo and answers from MET', async () => {
    const res = await handle(new Request(`http://localhost:8787/v1/forecast?${QUERY}`), env, ctx, cache)
    expect(res.headers.get('X-Cache')).toBe('FALLBACK')
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('open-meteo'))).toBe(false)
  })

  it('is ignored on any other host, whatever the request says', async () => {
    const res = await handle(new Request(`https://shamayim.nehoraihadad.com/v1/forecast?${QUERY}`), env, ctx, cache)
    expect(res.headers.get('X-Cache')).toBe('MISS')
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('api.open-meteo.com')
    // No request parameter can ask for it: unknown parameters are refused.
    const asked = await handle(new Request(`https://shamayim.nehoraihadad.com/v1/forecast?${QUERY}&forceFallback=1`), env, ctx, cache)
    expect(asked.status).toBe(400)
  })
})
