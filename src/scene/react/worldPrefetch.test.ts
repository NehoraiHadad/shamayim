import { describe, expect, it } from 'vitest'
import type { WorldInput, WorldState } from '../../world/types'
import { scrubNeighbours, sameBase, sameInput, WorldPrefetch, type Idle, type IdleDeadline } from './worldPrefetch'

/** An idle scheduler the test runs by hand, with a deadline of its choosing. */
function manualIdle() {
  let next = 1
  const waiting = new Map<number, (deadline: IdleDeadline) => void>()
  const idle: Idle = {
    request: (run) => { waiting.set(next, run); return next++ },
    cancel: (id) => { waiting.delete(id) },
  }
  /** Runs what is waiting with `ms` of idle time, the clock advancing by each unit's `cost`. */
  const flush = (ms: number, clock: { t: number }) => {
    const runs = [...waiting.values()]
    waiting.clear()
    const end = clock.t + ms
    for (const run of runs) run({ timeRemaining: () => Math.max(0, end - clock.t), didTimeout: false })
  }
  return { idle, flush, get waiting() { return waiting.size } }
}

const forecast = { hours: [] }
const place = { id: 'haifa' }
const base = { place, forecast, now: '2026-11-17T12:00', terrain: {}, landmarks: [], seenClouds: [] } as unknown as WorldInput
const at = (selected: string | null, over: Partial<WorldInput> = {}): WorldInput =>
  ({ ...base, selected, seenClouds: [], ...over }) as WorldInput

/** A builder that counts its builds, each costing `cost` ms on the test's clock. */
function setup(options: { cap?: number; cost?: number } = {}) {
  const clock = { t: 0 }
  const built: (string | null)[] = []
  const build = (input: WorldInput) => {
    built.push(input.selected)
    clock.t += options.cost ?? 5
    return { at: input.selected } as unknown as WorldState
  }
  const sched = manualIdle()
  const prefetch = new WorldPrefetch(build, { cap: options.cap, idle: sched.idle, now: () => clock.t })
  return { prefetch, built, clock, sched, flush: (ms: number) => sched.flush(ms, clock) }
}

describe('sameInput / sameBase', () => {
  it('compares fields by identity, and the per-minute records App makes anew by value', () => {
    expect(sameInput(at('2026-11-17T13:00'), at('2026-11-17T13:00'))).toBe(true)
    expect(sameInput(at('2026-11-17T13:00', { seenClouds: [{ a: 1 }] as never }), at('2026-11-17T13:00'))).toBe(false)
    expect(sameInput(at('2026-11-17T13:00'), at('2026-11-17T13:00', { forecast: { hours: [] } as never }))).toBe(false)
    expect(sameInput(at('2026-11-17T13:00'), at('2026-11-17T13:00', { lifeOffsetMinutes: 1 }))).toBe(false)
    expect(sameBase(at('2026-11-17T13:00'), at('2026-11-17T15:00', { lifeOffsetMinutes: 1 }))).toBe(true)
    expect(sameBase(at('2026-11-17T13:00'), at('2026-11-17T13:00', { now: '2026-11-17T12:01' }))).toBe(false)
  })
})

describe('scrubNeighbours', () => {
  const now = '2026-11-17T12:00', first = '2026-11-17T12:00', last = '2026-11-18T11:00'
  it('continues the last step in its direction', () => {
    expect(scrubNeighbours('2026-11-17T14:00', '2026-11-17T14:08', now, first, last))
      .toEqual(['2026-11-17T14:16', '2026-11-17T14:24', '2026-11-17T14:32'])
    expect(scrubNeighbours('2026-11-17T14:00', '2026-11-17T13:00', now, first, last)).toEqual([])
  })
  it('after a pick, the hours either side; nothing past the bounds, nothing at now', () => {
    expect(scrubNeighbours(null, '2026-11-17T15:00', now, first, last)).toEqual(['2026-11-17T16:00', '2026-11-17T14:00'])
    expect(scrubNeighbours('2026-11-18T09:00', '2026-11-18T10:00', now, first, last)).toEqual(['2026-11-18T11:00'])
    expect(scrubNeighbours(null, null, now, first, last)).toEqual([])
  })
})

describe('WorldPrefetch', () => {
  it('builds the predicted minutes while idle, and a frame then takes the built world (an equal input, not the same object)', () => {
    const { prefetch, built, flush } = setup()
    const shown = prefetch.world(at('2026-11-17T13:00'))
    expect(built).toEqual(['2026-11-17T13:00'])
    prefetch.predict([at('2026-11-17T13:06'), at('2026-11-17T13:12')])
    flush(50)
    expect(built).toEqual(['2026-11-17T13:00', '2026-11-17T13:06', '2026-11-17T13:12'])
    const next = prefetch.world(at('2026-11-17T13:06'))
    expect(built).toHaveLength(3)
    expect((next as unknown as { at: string }).at).toBe('2026-11-17T13:06')
    expect(prefetch.stats).toMatchObject({ hits: 1, misses: 1, built: 2 })
    // Back to a minute shown before: still kept.
    expect(prefetch.world(at('2026-11-17T13:00'))).toBe(shown)
  })

  it('runs the clouds of a world built ahead, and again when the warm changes (a new box or hand)', () => {
    const { prefetch, flush } = setup()
    const warmed: string[] = []
    prefetch.warm = (world) => { warmed.push(`a:${(world as unknown as { at: string }).at}`) }
    prefetch.world(at('2026-11-17T13:00'))
    prefetch.predict([at('2026-11-17T13:06'), at('2026-11-17T13:12')])
    flush(50)
    // Built then run in the order predicted; the shown world's own frame ran its clouds.
    expect(warmed).toEqual(['a:2026-11-17T13:06', 'a:2026-11-17T13:12'])
    prefetch.warm = (world) => { warmed.push(`b:${(world as unknown as { at: string }).at}`) }
    flush(50)
    expect(warmed.slice(2).sort()).toEqual(['b:2026-11-17T13:06', 'b:2026-11-17T13:12'])
  })

  it('drops what it kept and what it queued when the forecast, place or data change', () => {
    const { prefetch, built, flush, sched } = setup()
    prefetch.world(at('2026-11-17T13:00'))
    prefetch.predict([at('2026-11-17T13:06'), at('2026-11-17T13:12')])
    flush(12)
    expect(built).toEqual(['2026-11-17T13:00', '2026-11-17T13:06'])
    // A new forecast object (the minute ticked): the kept world for 13:06 is not the new forecast's.
    const fresh = { hours: [] }
    prefetch.world(at('2026-11-17T13:00', { forecast: fresh as never }))
    expect(prefetch.size).toBe(1)
    expect(prefetch.queued).toBe(0)
    expect(sched.waiting).toBe(0)
    prefetch.world(at('2026-11-17T13:06', { forecast: fresh as never }))
    expect(built).toEqual(['2026-11-17T13:00', '2026-11-17T13:06', '2026-11-17T13:00', '2026-11-17T13:06'])
    // A prediction for another base is not taken up.
    prefetch.predict([at('2026-11-17T13:12')])
    expect(prefetch.queued).toBe(0)
  })

  it('keeps at most `cap` worlds, the shown one always among them', () => {
    const { prefetch, flush } = setup({ cap: 3 })
    const shown = prefetch.world(at('2026-11-17T13:00'))
    prefetch.predict(Array.from({ length: 8 }, (_, i) => at(`2026-11-17T14:0${i}`)))
    expect(prefetch.queued).toBe(2)
    flush(50)
    expect(prefetch.size).toBe(3)
    for (let i = 0; i < 6; i++) prefetch.world(at(`2026-11-17T15:0${i}`))
    expect(prefetch.size).toBe(3)
    expect(prefetch.stats.evicted).toBeGreaterThan(0)
    expect(prefetch.world(at('2026-11-17T15:05'))).not.toBe(shown)
  })

  it('keeps the live minute\'s world through a scrub (time released goes back to it)', () => {
    const { prefetch, built } = setup({ cap: 3 })
    const live = prefetch.world(at(null))
    for (let i = 0; i < 6; i++) prefetch.world(at(`2026-11-17T15:0${i}`))
    expect(prefetch.size).toBe(3)
    expect(prefetch.world(at(null))).toBe(live)
    expect(built).toHaveLength(7)
  })

  it('yields: a unit starts only with its expected cost left in the idle period, and the rest waits for the next one', () => {
    const { prefetch, built, flush, sched } = setup({ cost: 12 })
    prefetch.world(at('2026-11-17T13:00'))
    prefetch.predict([at('2026-11-17T13:06'), at('2026-11-17T13:12')])
    // The first guess of a build is 10 ms: 5 ms of idle runs nothing.
    flush(5)
    expect(built).toHaveLength(1)
    expect(sched.waiting).toBe(1)
    // 12 ms: one build (12 ms, now the cost learnt is 11), then nothing is left for the next.
    flush(12)
    expect(built).toHaveLength(2)
    expect(sched.waiting).toBe(1)
    flush(30)
    expect(built).toHaveLength(3)
    expect(sched.waiting).toBe(0)
  })

  it('does no idle work while paused, and takes it up again', () => {
    const { prefetch, built, flush, sched } = setup()
    prefetch.paused = true
    prefetch.world(at('2026-11-17T13:00'))
    prefetch.predict([at('2026-11-17T13:06')])
    expect(sched.waiting).toBe(0)
    flush(50)
    expect(built).toHaveLength(1)
    prefetch.paused = false
    flush(50)
    expect(built).toHaveLength(2)
  })
})
