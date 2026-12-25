import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SHADMOT_MEHOLA } from '../config/place'
import { FRESH_MS } from './cache'
import { EARLY_KEY, earlyFetch, type EarlyRequest } from './earlyRequests'
import { openMeteoIcon } from './openMeteo/provider'

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('__early'))!

/** Runs the page's inline script over `stored`, as built for the Worker (`base`), and tells what it asked. */
function open(stored: Record<string, string>, base = '/', now = 1e12, address = '/') {
  const asked: string[] = []
  const win: Pick<Window, '__early'> = {}
  new Function('window', 'localStorage', 'navigator', 'fetch', 'Date', 'location', script.replace('%VITE_WEATHER_API_BASE%', base))(
    win, { getItem: (k: string) => stored[k] ?? null }, { onLine: true },
    (url: string) => { asked.push(url); return Promise.resolve(new Response('{}')) }, { now: () => now },
    new URL(address, 'https://app.test'))
  return { asked, early: win.__early }
}

beforeEach(() => { vi.stubEnv('VITE_WEATHER_API_BASE', '/') })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('the requests the page sends before the app', () => {
  it('asks on a first visit exactly what the app will ask for the default place', async () => {
    const app: string[] = []
    vi.stubGlobal('fetch', async (url: string) => { app.push(url); return new Response('{}', { status: 429 }) })
    await openMeteoIcon.getForecast(SHADMOT_MEHOLA).catch(() => {})
    expect(open({}).asked.sort()).toEqual(app.sort())
  })

  it('asks nothing without the Worker, for another place, or while the last forecast is fresh', () => {
    const plan = JSON.stringify({ place: 'a', after: 1e12, urls: ['/v1/x'] })
    expect(open({}, '').asked).toEqual([])
    expect(open({ 'shamayim:boot-bg': '#000000' }).asked).toEqual([])
    expect(open({ [EARLY_KEY]: plan, 'shamayim:place:v1': '{"id":"b"}' }).asked).toEqual([])
    expect(open({ [EARLY_KEY]: plan, 'shamayim:place:v1': '{"id":"a"}' }, '/', 1e12 - FRESH_MS).asked).toEqual([])
    expect(open({ [EARLY_KEY]: plan, 'shamayim:place:v1': '{"id":"a"}' }).asked).toEqual(['/v1/x'])
  })

  it('leaves a display link to ask for its own place', () => {
    expect(open({}, '/', 1e12, '/display?name=x&lat=32.8184&lon=34.9885').asked).toEqual([])
    expect(open({}, '/', 1e12, '/display').asked).toHaveLength(5)
  })

  it('gives each answer once, asks again when it failed, and passes the abort on', async () => {
    const own = vi.fn(async () => new Response('own'))
    vi.stubGlobal('fetch', own)
    const entry = (reply: Promise<Response>): EarlyRequest => ({ reply, abort: new AbortController() })
    const failed = Promise.reject(new TypeError('network')); failed.catch(() => {})
    const c = entry(new Promise(() => {})), cAbort = c.abort
    vi.stubGlobal('window', { __early: { a: entry(Promise.resolve(new Response('early'))), b: entry(failed), c } })
    const signal = new AbortController()
    expect(await (await earlyFetch('a', signal)).text()).toBe('early')
    expect(await (await earlyFetch('a', signal)).text()).toBe('own')
    expect(await (await earlyFetch('b', signal)).text()).toBe('own')
    void earlyFetch('c', signal)
    signal.abort()
    expect(cAbort.signal.aborted).toBe(true)
    expect(own).toHaveBeenCalledTimes(2)
  })
})
