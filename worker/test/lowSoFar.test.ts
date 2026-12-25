import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLiveMemo, handle } from '../src/index'
import { groundFor, type GroundDeps } from '../src/ground'
import { dayStart, lowFor, lowOfDay } from '../src/lowSoFar'
import { clearMemory } from '../src/store'

const MIN = 60_000, HOUR = 60 * MIN
/** IMS prints its standard-time clock (UTC+2) all year. */
const label = (t: number) => `${new Date(t + 2 * HOUR).toISOString().slice(0, 19)}+02:00`
const record = (t: number, tdMin: number | null, td = 20) => ({ datetime: label(t), channels: [
  { name: 'TD', value: td, valid: true }, { name: 'TDmin', value: tdMin ?? -9999, valid: tdMin !== null }] })
/** Ten-minute records ending after `from` up to `to`; the low is `low(t)`, a little different each time. */
const series = (from: number, to: number, low: (t: number) => number | null) => {
  const out = []
  for (let t = from + 10 * MIN; t <= to; t += 10 * MIN) out.push(record(t, low(t)))
  return out
}
// 25 Dec 2026, winter time: local midnight is 22:00 UTC the day before.
const midnight = Date.UTC(2026, 11, 24, 22)
/** 12° at midnight, 6° at 06:00, rising after. */
const night = (t: number) => 6 + Math.abs(t - (midnight + 6 * HOUR)) / HOUR

describe('the day\'s low so far', () => {
  it('starts the day at local midnight, winter and summer', () => {
    expect(dayStart(Date.UTC(2026, 11, 25, 8))).toBe(midnight)
    expect(dayStart(Date.UTC(2026, 11, 24, 21, 59))).toBe(midnight - 24 * HOUR)
    // Summer time: midnight is 21:00 UTC, 23:00 on IMS's clock.
    expect(dayStart(Date.UTC(2026, 6, 15, 8))).toBe(Date.UTC(2026, 6, 14, 21))
    // The day the clocks go forward (27 Mar 2026) still starts at 22:00 UTC.
    expect(dayStart(Date.UTC(2026, 2, 27, 12))).toBe(Date.UTC(2026, 2, 26, 22))
  })

  it('is the lowest 10-minute minimum since midnight, and says until when', () => {
    const now = midnight + 10 * HOUR + 25 * MIN
    expect(lowOfDay(series(midnight, midnight + 10 * HOUR, night), midnight, now))
      .toEqual({ date: '2026-12-25', temperature: 6, until: midnight + 10 * HOUR })
  })

  it('leaves out yesterday evening, the record that ends at midnight included', () => {
    const rows = [record(midnight - 20 * MIN, 2), record(midnight, 3), ...series(midnight, midnight + 2 * HOUR, night)]
    expect(lowOfDay(rows, midnight, midnight + 3 * HOUR)?.temperature).toBe(10)
  })

  it('stops at a hole of over an hour, and answers nothing when the night is missing', () => {
    const early = series(midnight, midnight + 3 * HOUR, night), late = series(midnight + 5 * HOUR, midnight + 9 * HOUR, night)
    expect(lowOfDay([...early, ...late], midnight, midnight + 9 * HOUR)).toMatchObject({ temperature: 9, until: midnight + 3 * HOUR })
    expect(lowOfDay(late, midnight, midnight + 9 * HOUR)).toBeNull()
    // Fifty minutes without a valid value is no hole.
    const patchy = series(midnight, midnight + 9 * HOUR, (t) => (t > midnight + 3 * HOUR && t < midnight + 4 * HOUR ? null : night(t)))
      .map((r, i) => (r.channels[1].valid || i === 0 ? r : { ...r, channels: [] }))
    expect(lowOfDay(patchy, midnight, midnight + 9 * HOUR)).toMatchObject({ temperature: 6, until: midnight + 9 * HOUR })
  })

  it('reads TD where TDmin is not valid, and drops a sensor stuck for over six hours', () => {
    expect(lowOfDay([record(midnight + 10 * MIN, null, 11.4)], midnight, midnight + HOUR)?.temperature).toBe(11.4)
    expect(lowOfDay(series(midnight, midnight + 6 * HOUR, () => 7), midnight, midnight + 7 * HOUR)?.temperature).toBe(7)
    expect(lowOfDay(series(midnight, midnight + 6 * HOUR + 10 * MIN, () => 7), midnight, midnight + 7 * HOUR)).toBeNull()
  })
})

describe('the low at a place', () => {
  const now = midnight + 10 * HOUR + 25 * MIN
  const setup = (rows: (id: number) => unknown[] | null, at = now) => {
    const cache = new Map<string, Response>()
    const pending: Promise<unknown>[] = []
    const fetch = vi.fn(async (url: RequestInfo | URL) => {
      const data = rows(Number(/stations\/(\d+)/.exec(String(url))![1]))
      return data ? Response.json({ data }) : new Response('', { status: 500 })
    })
    const deps: GroundDeps = {
      cache: { match: async (k) => cache.get(k)?.clone(), put: async (k, r) => { cache.set(k, r) } },
      fetch: fetch as unknown as typeof globalThis.fetch, now: () => at, waitUntil: (p) => { pending.push(p) },
      token: 't', origin: 'https://x.test', timeoutMs: 1000,
    }
    return { deps, fetch, settle: () => Promise.all(pending) }
  }
  const day = () => series(midnight, midnight + 10 * HOUR, night)
  const SEDE_BOQER = [30.8702, 34.795] as const

  it('answers from the station the place stands on, with its height and kind', async () => {
    const { deps } = setup(day)
    expect(await lowFor(...SEDE_BOQER, deps)).toMatchObject({ station: 98, km: 0, town: false, temperature: 6, date: '2026-12-25' })
    expect(await lowFor(31.2642, 34.8045, deps)).toMatchObject({ station: 411, town: true }) // Beer Sheva
  })

  it('answers nothing off the stations, nor from a harbour mast for its town', async () => {
    const { deps, fetch } = setup(day)
    expect(await lowFor(32.3465, 35.5325, deps)).toBeNull() // Shadmot Mehola, 10.5 km from the nearest
    expect(await lowFor(32.058, 34.7588, deps)).toBeNull() // Jaffa, beside the Tel Aviv coast mast
    expect(await lowFor(31.8342, 34.6377, deps)).toBeNull() // Ashdod port
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shares one IMS request with the rain gauges, in either order', async () => {
    const { deps, fetch, settle } = setup(day)
    await lowFor(...SEDE_BOQER, deps)
    await settle()
    await groundFor(...SEDE_BOQER, deps)
    await settle()
    expect((await lowFor(...SEDE_BOQER, deps))?.temperature).toBe(6)
    expect(fetch.mock.calls.filter(([u]) => String(u).includes('/stations/98/'))).toHaveLength(1)
  })

  it('does not pass yesterday\'s cached low on after midnight, and survives a failed station', async () => {
    const first = setup(day)
    await lowFor(...SEDE_BOQER, first.deps)
    await first.settle()
    expect(await lowFor(...SEDE_BOQER, { ...first.deps, now: () => midnight + 24 * HOUR + 5 * MIN })).toBeNull()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await lowFor(...SEDE_BOQER, setup(() => null).deps)).toBeNull()
    expect(warn).toHaveBeenCalledWith('[low] station 98 failed: IMS station 98: 500')
    warn.mockRestore()
  })

  it('in summer time asks IMS from the day before, where the first hour after midnight is', async () => {
    const at = Date.UTC(2026, 6, 15, 8)
    const { deps, fetch } = setup(() => [], at)
    await lowFor(...SEDE_BOQER, deps)
    expect(String(fetch.mock.calls[0][0])).toContain('from=2026/07/14&to=2026/07/16')
  })
})

describe('/v1/live with the low', () => {
  const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
  const cache = { match: async () => undefined, put: async () => undefined } as unknown as Cache
  const ask = (kept: Cache = cache) => handle(new Request('https://w.test/v1/live?latitude=30.8702&longitude=34.795'), { IMS_TOKEN: 't' }, ctx, kept)
  beforeEach(() => {
    clearMemory()
    clearLiveMemo()
    vi.useFakeTimers({ now: midnight + 10 * HOUR + 25 * MIN })
    return () => { vi.useRealTimers(); vi.unstubAllGlobals() }
  })

  it('adds the low to the anomaly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: series(midnight, midnight + 10 * HOUR, night) })))
    expect(await (await ask()).json()).toMatchObject({ anomaly: null, low: { date: '2026-12-25', temperature: 6, town: false } })
  })

  it('does not keep the app waiting for a slow station', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
    const pending = ask()
    await vi.advanceTimersByTimeAsync(300)
    expect(await (await pending).json()).toMatchObject({ anomaly: null, low: null })
  })

  it('gives the last low answered today while the station is slow, and says until when it was measured', async () => {
    const kept = new Map<string, Response>()
    const shared = { match: async (k: string) => kept.get(k)?.clone(),
      put: async (k: string, r: Response) => { if (k.includes('/live/low/')) kept.set(k, r) } } as unknown as Cache
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: series(midnight, midnight + 10 * HOUR, night) })))
    await ask(shared)
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
    vi.setSystemTime(midnight + 11 * HOUR)
    const later = ask(shared)
    await vi.advanceTimersByTimeAsync(300)
    expect((await (await later).json() as { low: unknown }).low).toMatchObject({ temperature: 6, until: midnight + 10 * HOUR })
    vi.setSystemTime(midnight + 25 * HOUR)
    const tomorrow = ask(shared)
    await vi.advanceTimersByTimeAsync(300)
    expect((await (await tomorrow).json() as { low: unknown }).low).toBeNull()
  })
})
