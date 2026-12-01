import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFeedbackMemory, DAILY_CAP, FEEDBACK_PREFIX } from '../src/feedback'
import { handle } from '../src/index'

const ORIGIN = 'https://app.test'
const URL_ = 'https://w.test/v1/feedback'
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache
const report = { kind: 'bug', text: 'השעון קפץ', contact: null, context: { placeId: 'haifa', lat: 32.8, build: 'abc1234' } }

function memoryKv() {
  const data = new Map<string, { value: string; metadata?: unknown; expirationTtl?: number }>()
  return {
    data,
    put: vi.fn(async (key: string, value: string, o?: { metadata?: unknown; expirationTtl?: number }) => { data.set(key, { value, ...o }) }),
    list: vi.fn(async ({ prefix, limit }: { prefix: string; limit?: number }) =>
      ({ keys: [...data.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })), list_complete: true })),
  }
}

let kv: ReturnType<typeof memoryKv>
const post = (body: unknown, headers: Record<string, string> = {}, env: Record<string, unknown> = {}) =>
  handle(new Request(URL_, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) }),
  { ALLOWED_ORIGINS: ORIGIN, LIVE: kv as unknown as KVNamespace, ...env }, ctx, cache)

beforeEach(() => {
  clearFeedbackMemory()
  kv = memoryKv()
})

describe('POST /v1/feedback', () => {
  it('keeps the report under the day, with its arrival time and nothing about the address', async () => {
    const res = await post(report, { 'CF-Connecting-IP': '203.0.113.9' })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    const [[key, entry]] = [...kv.data]
    const day = new Date().toISOString().slice(0, 10)
    expect(key.startsWith(`${FEEDBACK_PREFIX}${day}:${day}T`)).toBe(true)
    expect(entry.metadata).toEqual({ kind: 'bug', place: 'haifa', named: false })
    expect(entry.expirationTtl).toBe(2 * 365 * 24 * 3600)
    const stored = JSON.parse(entry.value)
    expect(stored).toMatchObject({ ...report, country: null })
    expect(entry.value).not.toContain('203.0.113.9')
    expect(Date.parse(stored.receivedAt)).toBeGreaterThan(0)
  })

  it('refuses bad bodies without touching KV', async () => {
    for (const body of ['{', { ...report, kind: 'spam' }, { ...report, text: ' ' }, { ...report, extra: 1 }]) {
      expect((await post(body)).status).toBe(400)
    }
    expect((await post('x'.repeat(9000))).status).toBe(413)
    expect(kv.put).not.toHaveBeenCalled()
  })

  it('takes only the app’s own pages', async () => {
    const bare = await handle(new Request(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) }),
      { ALLOWED_ORIGINS: ORIGIN, LIVE: kv as unknown as KVNamespace }, ctx, cache)
    expect(bare.status).toBe(403)
    expect((await post(report, { Origin: 'https://evil.test' })).status).toBe(403)
  })

  it('answers the preflight with POST and the JSON header', async () => {
    const res = await handle(new Request(URL_, { method: 'OPTIONS', headers: { Origin: ORIGIN } }), { ALLOWED_ORIGINS: ORIGIN }, ctx, cache)
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type')
  })

  it('stops at the daily cap, then stops listing', async () => {
    for (let i = 0; i < DAILY_CAP; i++) expect((await post(report)).status).toBe(204)
    expect((await post(report)).status).toBe(429)
    const lists = kv.list.mock.calls.length
    expect((await post(report)).status).toBe(429)
    expect(kv.list.mock.calls.length).toBe(lists)
  })

  it('refuses an address over its limit before reading the body', async () => {
    const limit = vi.fn(async () => ({ success: false }))
    expect((await post(report, { 'CF-Connecting-IP': '203.0.113.9' }, { FEEDBACK_LIMIT: { limit } })).status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.9' })
    expect(kv.put).not.toHaveBeenCalled()
  })
})
