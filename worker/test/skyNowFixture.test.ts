import { readFileSync, writeFileSync } from 'node:fs'
import { beforeEach, expect, it } from 'vitest'
import { skyNow, type SkyNow } from '../src/skyNow'
import { clearSkySource, type SkySourceDeps } from '../src/skySource'
import { clearMemory, type SharedCache } from '../src/store'
import { fixture } from './fixtures'

/*
 * The app's tests and the scene's still of 29 Nov 2026 stand on this answer (`src/test/fixtures/sky-now-…json`), built
 * here by the Worker's own code from the recorded images. `UPDATE_SKY_FIXTURE=1 npx vitest run test/skyNowFixture.test.ts`
 * writes it again.
 */

const FILE = new URL('../../src/test/fixtures/sky-now-shadmot-mehola-2026-11-29.json', import.meta.url)
const RECORDED = ['14:00', '14:15', '14:30']

function recorded(url: string): Response {
  const q = new URL(url).searchParams
  const product = q.get('layers')!.replace('msg_fes:', '')
  const time = q.get('time')!
  const hhmm = time.slice(11, 16)
  if (!RECORDED.includes(hhmm)) return new Response('<?xml version="1.0"?><ServiceExceptionReport/>', { headers: { 'Content-Type': 'text/xml' } })
  return new Response(fixture(`${product}-20261129T${hhmm.replace(':', '')}.png`), {
    headers: { 'Content-Type': 'image/png', Warning: `99 Nearest value used: time=${time.replace('Z', '.000Z')} ISO8601 (msg_fes:${product})` },
  })
}

beforeEach(() => {
  clearMemory()
  clearSkySource()
})

it('is the answer for Shadmot Mehola at 15:01 UTC, 29 Nov 2026', async () => {
  const entries = new Map<string, Response>()
  const cache: SharedCache = { match: async (k) => entries.get(k)?.clone(), put: async (k, res) => { entries.set(k, res) } }
  const deps: SkySourceDeps = { cache, fetch: (async (input: RequestInfo | URL) => recorded(String(input))) as typeof fetch,
    now: () => Date.parse('2026-11-29T15:01:00Z'), waitUntil: () => undefined, timeoutMs: 1000, origin: 'https://w.test',
    pause: async () => undefined }
  const body = await (await skyNow(32.3465, 35.5325, deps)).json() as SkyNow
  expect(body.slot).toBe('2026-11-29T14:30:00Z')
  expect(body.motion).toMatchObject({ vx: 5, vy: 0, minutes: 30 })
  const text = JSON.stringify(body) + '\n'
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
  if (env.UPDATE_SKY_FIXTURE) writeFileSync(FILE, text)
  expect(new TextDecoder().decode(readFileSync(FILE))).toBe(text)
})
