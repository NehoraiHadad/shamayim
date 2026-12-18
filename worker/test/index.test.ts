import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handle } from '../src/index'
import { clearMemory } from '../src/store'

const env = { ALLOWED_ORIGINS: 'https://app.test, http://localhost:5173' }
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache
const URL_OK = 'https://w.test/v1/air-quality?latitude=32.3&longitude=35.5'

function call(url: string, init: RequestInit = {}) {
  return handle(new Request(url, init), env, ctx, cache)
}

beforeEach(() => {
  clearMemory()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"a":1}', { headers: { 'Content-Type': 'application/json' } })))
})

describe('handle', () => {
  it('serves an allowed origin with CORS and exposed freshness headers', async () => {
    const res = await call(URL_OK, { headers: { Origin: 'https://app.test' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test')
    expect(res.headers.get('Access-Control-Expose-Headers')).toContain('X-Fetched-At')
    expect(Number(res.headers.get('X-Fetched-At'))).toBeGreaterThan(0)
  })

  it('refuses a disallowed origin before calling upstream', async () => {
    const res = await call(URL_OK, { headers: { Origin: 'https://evil.test' } })
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('answers preflight for allowed origins only', async () => {
    const allowed = await call(URL_OK, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } })
    expect(allowed.status).toBe(204)
    expect(allowed.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS')
    const denied = await call(URL_OK, { method: 'OPTIONS', headers: { Origin: 'https://evil.test' } })
    expect(denied.status).toBe(403)
  })

  it('serves the optional comet feed without calling an upstream source per request', async () => {
    const res = await call('https://w.test/v1/comets', { headers: { Origin: 'https://app.test' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test')
    expect(await res.json()).toMatchObject({ version: 1, collectedAt: null, tracks: [] })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('routes the models\' map, with CORS, and checks its place before calling upstream', async () => {
    const res = await call('https://w.test/v1/sky-ahead?latitude=32.35&longitude=35.53', { headers: { Origin: 'https://app.test' } })
    // The stubbed upstream answers one object, not one a point: refused as invalid.
    expect(res.status).toBe(502)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test')
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('https://api.open-meteo.com/v1/forecast?latitude=32.4%2C')
    vi.mocked(fetch).mockClear()
    expect((await call('https://w.test/v1/sky-ahead?latitude=32.35')).status).toBe(400)
    expect((await call('https://w.test/v1/sky-ahead?latitude=40.7&longitude=-74')).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('routes the sky map, with CORS, and checks its place first', async () => {
    const res = await call('https://w.test/v1/sky-now?latitude=32.35&longitude=35.53', { headers: { Origin: 'https://app.test' } })
    // The stubbed upstream answers JSON, never an image: no slot is out.
    expect(res.status).toBe(502)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.test')
    vi.mocked(fetch).mockClear()
    expect((await call('https://w.test/v1/sky-now?latitude=32.35')).status).toBe(400)
    expect((await call('https://w.test/v1/sky-now?latitude=40.7&longitude=-74')).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('returns 404, 400 and 405 without calling upstream', async () => {
    expect((await call('https://w.test/v1/search?name=x')).status).toBe(404)
    expect((await call(`${URL_OK}&apikey=1`)).status).toBe(400)
    expect((await call(URL_OK, { method: 'POST', body: 'x' })).status).toBe(405)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('serves normals for the 0.1° cell at the place\'s height, and remembers a refusal for a while', async () => {
    const entries = new Map<string, Response>()
    const memoCache = { match: async (k: string) => entries.get(k)?.clone(), put: async (k: string, r: Response) => { entries.set(k, r) } } as unknown as Cache
    const waits: Promise<unknown>[] = []
    const memoCtx = { waitUntil: (p: Promise<unknown>) => { waits.push(p) }, passThroughOnException: () => undefined } as unknown as ExecutionContext
    const days = (y: number) => Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2000, 0, i + 1)).toISOString().slice(0, 10).replace('2000', String(y)))
      .filter((d) => !d.endsWith('02-29') || y % 4 === 0)
    let refuse = true
    vi.mocked(fetch).mockImplementation(async (input) => {
      const u = String(input)
      if (u.includes('/v1/elevation')) return new Response('{"elevation":[800]}')
      if (refuse) return new Response('{"error":true,"reason":"Minutely API request limit exceeded"}', { status: 429 })
      const y = Number(/start_date=(\d{4})/.exec(u)![1])
      const time = days(y)
      return new Response(JSON.stringify({ elevation: 700, daily: { time, temperature_2m_max: time.map(() => 10),
        temperature_2m_min: time.map(() => 4), wind_gusts_10m_max: time.map(() => 30) } }))
    })
    const get = (q: string) => handle(new Request(`https://w.test/v1/normals?${q}`), env, memoCtx, memoCache)
    const refused = await get('latitude=31.7804&longitude=35.2112')
    expect(refused.status).toBe(429)
    await Promise.all(waits)
    const archiveCalls = () => vi.mocked(fetch).mock.calls.filter((c) => String(c[0]).includes('archive-api')).length
    expect(archiveCalls()).toBe(4)  // the first pair and one retry each; the other years are not asked
    // Within the next minutes the refusal is answered from memory, even for another point of the same cell.
    expect((await get('latitude=31.76&longitude=35.17')).status).toBe(429)
    expect(archiveCalls()).toBe(4)
    clearMemory()
    entries.clear()
    refuse = false
    const res = await get('latitude=31.7804&longitude=35.2112')
    expect(res.status).toBe(200)
    expect(String(vi.mocked(fetch).mock.calls.find((c) => String(c[0]).includes('archive-api'))?.[0])).toContain('latitude=31.8&longitude=35.2')
    const table = await res.json() as { tempMax: number[]; tempMin: number[]; elevation: number; cellElevation: number }
    // The cell is at 700 m, the point at 800 m: 0.7 °C off the max, 0.35 off the min.
    expect(table.tempMax[0]).toBe(9.3)
    expect(table.tempMin[0]).toBe(3.7)
    expect(table).toMatchObject({ elevation: 800, cellElevation: 700 })
    // The app's own height wins over the looked-up one, and the cell's table is not fetched again.
    await Promise.all(waits)
    const before = vi.mocked(fetch).mock.calls.length
    const given = await (await get('latitude=31.75&longitude=35.24&elevation=700')).json() as { tempMax: number[] }
    expect(given.tempMax[0]).toBe(10)
    expect(vi.mocked(fetch).mock.calls.length).toBe(before)
    expect((await get('latitude=31.75&longitude=35.24&elevation=high')).status).toBe(400)
  })
})
