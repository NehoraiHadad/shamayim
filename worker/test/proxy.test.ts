import { beforeEach, describe, expect, it, vi } from 'vitest'
import { backupName, clearBackupMemory, type Backup } from '../src/backup'
import { cacheKey, isErrorBody, proxy, type ProxyDeps } from '../src/proxy'
import { ROUTES } from '../src/routes'
import { clearMemory, type SharedCache, type Stored } from '../src/store'

const route = ROUTES['/v1/forecast']
const query = 'latitude=32.348&longitude=35.5'
const key = cacheKey('https://w.test', '/v1/forecast', query)
const MIN = 60_000

/** A Map-backed stand-in for caches.default. */
function fakeCache(): SharedCache & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>()
  return {
    entries,
    match: async (k) => entries.get(k)?.clone(),
    put: async (k, res) => { entries.set(k, res) },
  }
}

function setup(upstream: () => Promise<Response>) {
  const cache = fakeCache()
  const pending: Promise<unknown>[] = []
  let now = 1_000_000_000_000
  const fetchMock = vi.fn(upstream)
  const deps: ProxyDeps = {
    cache,
    fetch: fetchMock as unknown as typeof fetch,
    now: () => now,
    waitUntil: (p) => { pending.push(p) },
    timeoutMs: 1000,
  }
  return {
    cache, deps, fetchMock,
    advance: (ms: number) => { now += ms },
    settle: () => Promise.all(pending),
    call: () => proxy(route, query, key, deps),
  }
}

const ok = () => Promise.resolve(new Response('{"t":1}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
const limit = () => Promise.resolve(new Response('{"error":true,"reason":"Daily API request limit exceeded"}', { status: 429 }))

beforeEach(() => clearMemory())

describe('proxy', () => {
  it('fetches once, then serves the shared copy with the original X-Fetched-At', async () => {
    const t = setup(ok)
    const first = await t.call()
    await t.settle()
    t.advance(14 * MIN)
    clearMemory() // as if another isolate answered: only the shared cache is left
    const second = await t.call()
    expect(t.fetchMock).toHaveBeenCalledTimes(1)
    expect(first.headers.get('X-Cache')).toBe('MISS')
    expect(second.headers.get('X-Cache')).toBe('HIT')
    expect(second.headers.get('X-Fetched-At')).toBe(first.headers.get('X-Fetched-At'))
    expect(await second.text()).toBe('{"t":1}')
    expect(second.headers.get('Cache-Control')).toBe('public, max-age=60')
  })

  it('asks upstream again once the copy is older than the fresh time', async () => {
    const t = setup(ok)
    await t.call()
    t.advance(15 * MIN)
    expect((await t.call()).headers.get('X-Cache')).toBe('MISS')
    expect(t.fetchMock).toHaveBeenCalledTimes(2)
  })

  it('serves a stale copy when Open-Meteo refuses, and marks it', async () => {
    const t = setup(ok)
    const first = await t.call()
    await t.settle()
    t.fetchMock.mockImplementation(limit)
    t.advance(3 * 60 * MIN)
    const res = await t.call()
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Cache')).toBe('STALE')
    expect(res.headers.get('X-Stale-Reason')).toBe('upstream 429')
    expect(res.headers.get('X-Fetched-At')).toBe(first.headers.get('X-Fetched-At'))
  })

  it('passes the refusal through once the copy is past the stale limit', async () => {
    const t = setup(ok)
    await t.call()
    await t.settle()
    t.fetchMock.mockImplementation(limit)
    t.advance(13 * 60 * MIN)
    const res = await t.call()
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: true, reason: 'Daily API request limit exceeded' })
  })

  it('passes a refusal through unchanged and does not cache it', async () => {
    const t = setup(limit)
    const res = await t.call()
    await t.settle()
    expect(res.status).toBe(429)
    expect((await res.json() as { reason: string }).reason).toBe('Daily API request limit exceeded')
    expect(t.cache.entries.size).toBe(0)
  })

  it('answers a timeout with 504 and a reason when nothing is cached', async () => {
    const t = setup(() => Promise.reject(new DOMException('timed out', 'TimeoutError')))
    const res = await t.call()
    expect(res.status).toBe(504)
    expect(await res.json()).toEqual({ error: true, reason: 'Upstream timeout' })
  })

  it('coalesces concurrent misses into one upstream request', async () => {
    let release: () => void = () => undefined
    const t = setup(() => new Promise<Response>((resolve) => { release = () => resolve(new Response('{"t":2}')) }))
    const calls = Promise.all([t.call(), t.call(), t.call()])
    await vi.waitFor(() => expect(t.fetchMock).toHaveBeenCalledTimes(1))
    release()
    const results = await calls
    await t.settle()
    expect(t.fetchMock).toHaveBeenCalledTimes(1)
    expect(await Promise.all(results.map((r) => r.text()))).toEqual(['{"t":2}', '{"t":2}', '{"t":2}'])
    expect(t.cache.entries.size).toBe(1)
  })

  it('keeps elevation stale copies at any age', async () => {
    const t = setup(ok)
    const elevation = ROUTES['/v1/elevation']
    await proxy(elevation, 'latitude=1&longitude=1', 'k', t.deps)
    await t.settle()
    t.fetchMock.mockImplementation(() => Promise.resolve(new Response('', { status: 503 })))
    t.advance(400 * 24 * 60 * MIN)
    expect((await proxy(elevation, 'latitude=1&longitude=1', 'k', t.deps)).headers.get('X-Cache')).toBe('STALE')
  })
})

describe('durable backup', () => {
  const HOUR = 60 * MIN
  const fail503 = () => Promise.resolve(new Response('{"error":true,"reason":"The service is overloaded"}', { status: 503 }))

  /** A Map-backed Backup that counts writes. */
  function fakeBackup(): Backup & { objects: Map<string, Stored>; puts: number } {
    const objects = new Map<string, Stored>()
    const b = {
      objects, puts: 0,
      get: async (n: string) => objects.get(n) ?? null,
      storedAt: async (n: string) => objects.get(n)?.fetchedAt ?? null,
      put: async (n: string, s: Stored) => { b.puts++; objects.set(n, s) },
    }
    return b
  }

  function withBackup(upstream: () => Promise<Response>) {
    const t = setup(upstream)
    const backup = fakeBackup()
    t.deps.backup = backup
    /** Another data centre: an empty Cache API and a new isolate, the same R2 bucket. */
    const elsewhere = () => {
      clearMemory()
      clearBackupMemory()
      t.deps.cache = { match: async () => undefined, put: async () => undefined }
    }
    return { ...t, backup, elsewhere }
  }

  beforeEach(() => clearBackupMemory())

  it('keeps a copy of a good answer, at most once an hour', async () => {
    const t = withBackup(ok)
    await t.call(); await t.settle()
    for (let i = 0; i < 3; i++) { t.advance(15 * MIN); await t.call(); await t.settle() }
    expect(t.backup.puts).toBe(1)
    t.advance(15 * MIN) // 60 min after the first
    clearBackupMemory() // a new isolate asks R2 when the copy was written
    await t.call(); await t.settle()
    expect(t.backup.puts).toBe(2)
  })

  it('serves the backup when upstream fails and the Cache API has nothing', async () => {
    const t = withBackup(ok)
    const first = await t.call(); await t.settle()
    t.fetchMock.mockImplementation(fail503)
    t.advance(20 * HOUR)
    t.elsewhere()
    const res = await t.call()
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Cache')).toBe('STALE')
    expect(res.headers.get('X-Stale-Reason')).toBe('upstream 503')
    expect(res.headers.get('X-Fetched-At')).toBe(first.headers.get('X-Fetched-At'))
    expect(await res.text()).toBe('{"t":1}')
  })

  it('also covers timeouts and unreachable upstreams', async () => {
    const t = withBackup(ok)
    await t.call(); await t.settle()
    t.fetchMock.mockImplementation(() => Promise.reject(new TypeError('network')))
    t.elsewhere()
    const res = await t.call()
    expect(res.headers.get('X-Cache')).toBe('STALE')
    expect(res.headers.get('X-Stale-Reason')).toBe('upstream unreachable')
  })

  it('passes the refusal through once the backup is older than the route allows', async () => {
    const t = withBackup(ok)
    await t.call(); await t.settle()
    t.fetchMock.mockImplementation(fail503)
    t.advance(48 * HOUR + 1)
    t.elsewhere()
    const res = await t.call()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: true, reason: 'The service is overloaded' })
  })

  it('does not read the backup for a refusal that a copy should not cover (400)', async () => {
    const t = withBackup(ok)
    await t.call(); await t.settle()
    t.fetchMock.mockImplementation(() => Promise.resolve(new Response('{"error":true,"reason":"bad"}', { status: 400 })))
    t.elsewhere()
    expect((await t.call()).status).toBe(400)
  })

  it('a failing backup never breaks the answer', async () => {
    const t = withBackup(ok)
    t.backup.put = async () => { throw new Error('R2 down') }
    t.backup.get = async () => { throw new Error('R2 down') }
    expect((await t.call()).status).toBe(200)
    await t.settle()
    t.fetchMock.mockImplementation(fail503)
    t.elsewhere()
    expect((await t.call()).status).toBe(503)
  })

  it('names objects by route and a hash of the query', async () => {
    const name = await backupName('forecast', query)
    expect(name).toMatch(/^forecast\/[0-9a-f]{64}$/)
    expect(await backupName('forecast', query + '&x=1')).not.toBe(name)
  })
})

describe('an overload answered with 200', () => {
  it('is read as a 503: not cached, the stale copy served instead', async () => {
    const t = setup(ok)
    await t.call(); await t.settle()
    t.fetchMock.mockImplementation(() => Promise.resolve(new Response('{"reason":"The service is overloaded","error":true}', { status: 200 })))
    t.advance(20 * MIN)
    const res = await t.call()
    expect(res.headers.get('X-Cache')).toBe('STALE')
    expect(res.headers.get('X-Stale-Reason')).toBe('upstream 503')
    expect(await res.text()).toBe('{"t":1}')
  })

  it('a forecast body is not mistaken for one', () => {
    expect(isErrorBody('{"latitude":32.1,"longitude":34.8,"hourly":{}}')).toBe(false)
    expect(isErrorBody('{"error": true, "reason":"x"}')).toBe(true)
  })
})
