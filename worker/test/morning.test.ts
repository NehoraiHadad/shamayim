import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import config from '../wrangler.toml?raw'
import { handle } from '../src/index'
import { BATCH, MORNING_PATH, MorningPush, nextAt, type MorningState } from '../src/morning'

const ORIGIN = 'https://app.test'
const ZONE = 'Asia/Jerusalem'
const EVENING = Date.UTC(2026, 11, 25, 18, 0)
const SEVEN = Date.UTC(2026, 11, 26, 5, 0)
const fcm = (n: number | string) => `https://fcm.googleapis.com/fcm/send/${n}`
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache

/** The object's state over a real SQLite, with the alarm as a plain value. */
function memoryState() {
  const db = new DatabaseSync(':memory:')
  const state = {
    alarm: null as number | null,
    storage: {
      setAlarm: async (at: number | Date) => { state.alarm = Number(at) },
      deleteAlarm: async () => { state.alarm = null },
      sql: { exec: (sql: string, ...values: unknown[]) => { const rows = db.prepare(sql).all(...values); return { toArray: () => rows } } },
    },
    blockConcurrencyWhile: <T>(run: () => Promise<T>) => run(),
  }
  return state
}

let state: ReturnType<typeof memoryState>
let object: MorningPush
let push: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>
const make = () => new MorningPush(state as unknown as MorningState)
const devices = () => state.storage.sql.exec('SELECT * FROM devices ORDER BY endpoint').toArray()
const env = () => ({ ALLOWED_ORIGINS: ORIGIN, MORNING: { idFromName: (n: string) => n,
  get: () => ({ fetch: (url: string, init?: RequestInit) => object.fetch(new Request(url, init)) }) } as unknown as DurableObjectNamespace })
const ask = (init: RequestInit, extra: Record<string, unknown> = {}) => handle(new Request(`https://w.test${MORNING_PATH}`, init), { ...env(), ...extra }, ctx, cache)
const post = (body: unknown, headers: Record<string, string> = {}) =>
  ask({ method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const sign = (n: number | string, at: string | null = '07:00', zone = ZONE) => post({ endpoint: fcm(n), at, zone })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: EVENING })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  push = vi.fn(async () => new Response(null, { status: 201 }))
  vi.stubGlobal('fetch', push)
  state = memoryState()
  object = make()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('nextAt', () => {
  it('is today when the hour is ahead and tomorrow when it is now or past', () => {
    expect(nextAt('07:00', ZONE, EVENING)).toBe(SEVEN)
    expect(nextAt('07:00', ZONE, SEVEN - 1)).toBe(SEVEN)
    expect(nextAt('07:00', ZONE, SEVEN)).toBe(SEVEN + 24 * 3600_000)
  })
  it('keeps the hour on the clock across a daylight-saving change', () => {
    // Israel moves to summer time on Friday 26 March 2027 at 02:00.
    const before = Date.UTC(2027, 2, 25, 5, 0)
    expect(nextAt('07:00', ZONE, before)).toBe(Date.UTC(2027, 2, 26, 4, 0))
  })
})

describe('/v1/morning', () => {
  it('gives one public key for good, an uncompressed P-256 point', async () => {
    const { key } = await (await ask({ headers: { Origin: ORIGIN } })).json() as { key: string }
    expect(key).toMatch(/^B[\w-]{86}$/)
    object = make()
    expect(await (await ask({})).json()).toEqual({ key })
  })

  it('signs up, moves and stops a device, with the alarm at the next hour due', async () => {
    expect((await sign(1)).status).toBe(204)
    expect(state.alarm).toBe(SEVEN)
    await sign(2, '06:30')
    expect(state.alarm).toBe(SEVEN - 30 * 60_000)
    await sign(2, '08:00')
    expect(devices()).toHaveLength(2)
    expect(state.alarm).toBe(SEVEN)
    await sign(1, null)
    expect(state.alarm).toBe(SEVEN + 3600_000)
    await sign(2, null)
    expect(devices()).toEqual([])
    expect(state.alarm).toBeNull()
  })

  it('keeps nothing but the address, the hour and the zone', async () => {
    await post({ endpoint: fcm(1), at: '07:00', zone: ZONE, place: 'haifa', lat: 32.8 })
    expect(Object.keys(devices()[0]).sort()).toEqual(['at', 'endpoint', 'fails', 'next', 'zone'])
  })

  it('refuses addresses that are no push service, unknown hours and zones', async () => {
    const good = { endpoint: fcm(1), at: '07:00', zone: ZONE }
    for (const bad of [{ endpoint: 'https://evil.test/x' }, { endpoint: 'http://fcm.googleapis.com/x' }, { endpoint: 'https://fcm.googleapis.com:8443/x' },
      { endpoint: 'https://evilpush.apple.com.evil.test/x' }, { endpoint: 'https://u@fcm.googleapis.com/x' }, { at: '03:00' }, { zone: 'Mars/Base' }, { zone: 5 }]) {
      expect((await post({ ...good, ...bad })).status, JSON.stringify(bad)).toBe(400)
    }
    expect((await post('{')).status).toBe(400)
    expect((await post('x'.repeat(3000))).status).toBe(413)
    expect((await post(good, { 'Content-Type': 'text/plain' })).status).toBe(415)
    expect(devices()).toEqual([])
  })

  it('takes sign-ups only from the app’s own pages, not too many at once, and says so when it is not there', async () => {
    const body = JSON.stringify({ endpoint: fcm(1), at: '07:00', zone: ZONE })
    expect((await ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status).toBe(403)
    expect((await post(body, { Origin: 'https://evil.test' })).status).toBe(403)
    expect((await ask({ method: 'DELETE' })).status).toBe(405)
    const init = { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' }, body }
    expect((await ask(init, { FEEDBACK_LIMIT: { limit: async () => ({ success: false }) } })).status).toBe(429)
    expect((await ask(init, { MORNING: undefined })).status).toBe(503)
  })
})

describe('the alarm', () => {
  it('sends an empty push signed for its service, once, and waits for tomorrow', async () => {
    await sign(1)
    const { key } = await (await ask({})).json() as { key: string }
    vi.setSystemTime(SEVEN + 500)
    await object.alarm()
    expect(push).toHaveBeenCalledTimes(1)
    const [url, init] = push.mock.calls[0]
    const headers = init.headers as Record<string, string>
    expect(url).toBe(fcm(1))
    expect(init.body).toBeUndefined()
    expect(headers).toMatchObject({ TTL: '7200', Urgency: 'high' })
    const [, token, k] = headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/)!
    expect(k).toBe(key)
    const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const [head, claims, signature] = token.split('.')
    const verify = await crypto.subtle.importKey('raw', bytes(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verify, bytes(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true)
    const { aud, exp, sub } = JSON.parse(new TextDecoder().decode(bytes(claims)))
    expect(aud).toBe('https://fcm.googleapis.com')
    expect(exp - Date.now() / 1000).toBeLessThan(24 * 3600)
    expect(sub).toMatch(/^https:/)
    expect(state.alarm).toBe(SEVEN + 24 * 3600_000)
    await object.alarm()
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('sends a batch a run and comes back at once for the rest', async () => {
    for (let i = 0; i < BATCH + 5; i++) await sign(i)
    vi.setSystemTime(SEVEN)
    await object.alarm()
    expect(push).toHaveBeenCalledTimes(BATCH)
    expect(state.alarm).toBe(SEVEN)
    await object.alarm()
    expect(new Set(push.mock.calls.map(([url]) => url)).size).toBe(BATCH + 5)
    expect(state.alarm).toBe(SEVEN + 24 * 3600_000)
  })

  it('drops an address that is gone, and one refused five mornings in a row, but not for a service that is down', async () => {
    await sign('gone')
    await sign('refused')
    await sign('down')
    push.mockImplementation(async (url) => new Response(null, { status: url.endsWith('gone') ? 410 : url.endsWith('refused') ? 403 : 503 }))
    for (let day = 0; day < 5; day++) {
      vi.setSystemTime(SEVEN + day * 24 * 3600_000)
      await object.alarm()
      expect(devices()).toHaveLength(day < 4 ? 2 : 1)
    }
    expect(devices()[0].endpoint).toBe(fcm('down'))
  })

  it('a send that fails on its way leaves the device for tomorrow', async () => {
    await sign(1)
    push.mockRejectedValue(new TypeError('network'))
    vi.setSystemTime(SEVEN)
    await object.alarm()
    expect(state.alarm).toBe(SEVEN + 24 * 3600_000)
  })

  it('sends nothing hours late', async () => {
    await sign(1)
    vi.setSystemTime(SEVEN + 3 * 3600_000)
    await object.alarm()
    expect(push).not.toHaveBeenCalled()
    expect(state.alarm).toBe(SEVEN + 24 * 3600_000)
  })
})

it('wrangler.toml binds the class and makes it with SQLite', () => {
  expect(config).toMatch(/\[\[durable_objects\.bindings\]\]\nname = "MORNING"\nclass_name = "MorningPush"/)
  expect(config).toContain('new_sqlite_classes = ["MorningPush"]')
})
