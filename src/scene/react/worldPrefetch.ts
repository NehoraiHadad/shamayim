import { addMinutes, minutesBetweenLocal } from '../../domain/minutes'
import type { LocalTime } from '../../domain/types'
import type { WorldInput, WorldState } from '../../world/types'

/*
 * Idle prefetch of the minutes the scene is about to ask for (docs/design/qa/canvas/perf.md, "Idle prefetch of the
 * cloud sheets"). A scrub frame builds the minute's world and its model, and the cloud sheets are some 40 % of that
 * model. While the main thread is idle the scene builds the worlds of the scrub positions it expects next and runs their
 * clouds (`warm`), so the sheets' own caches (`cloudLayersForSky`, `cloudSheetOf`, keyed on the world object) already
 * hold them when the frame asks. Nothing drawn changes: a prefetched world is used only for an input equal to the one it
 * was built from, and the world and the model are pure functions of their inputs (no clock, no random).
 */

/** What `requestIdleCallback` hands its callback. */
export interface IdleDeadline { timeRemaining(): number; readonly didTimeout: boolean }
/** The idle scheduler (`requestIdleCallback`, or a timer where the browser has none, as Safari). */
export interface Idle { request(run: (deadline: IdleDeadline) => void): number; cancel(id: number): void }

/** Without `requestIdleCallback`: wait this long after the last frame's ask, then work within a budget of this many ms. */
const FALLBACK_DELAY_MS = 60, FALLBACK_BUDGET_MS = 40

export function browserIdle(): Idle {
  const w = globalThis as typeof globalThis & {
    requestIdleCallback?: (run: (deadline: IdleDeadline) => void) => number; cancelIdleCallback?: (id: number) => void
  }
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const request = w.requestIdleCallback.bind(w), cancel = w.cancelIdleCallback.bind(w)
    return { request: (run) => request(run), cancel: (id) => cancel(id) }
  }
  return {
    request: (run) => Number(setTimeout(() => {
      const end = performance.now() + FALLBACK_BUDGET_MS
      run({ timeRemaining: () => Math.max(0, end - performance.now()), didTimeout: false })
    }, FALLBACK_DELAY_MS)),
    cancel: (id) => clearTimeout(id),
  }
}

/** Fields compared by value, not identity: App makes them anew with every minute shown (small arrays and records). */
const BY_VALUE = new Set<string>(['seenClouds', 'forced', 'forcedLayers'])
/** Fields a scrub changes; every other one names the forecast, the place and the data, the "base" of a minute's input. */
const PER_MINUTE = new Set<string>(['selected', 'lifeOffsetMinutes'])

function sameField(key: string, a: unknown, b: unknown) {
  if (Object.is(a, b)) return true
  return BY_VALUE.has(key) && JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

function sameFields(a: WorldInput, b: WorldInput, skip: ReadonlySet<string> | null) {
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (skip?.has(key)) continue
    if (!sameField(key, x[key], y[key])) return false
  }
  return true
}

/** Two inputs a world builder turns into the same world: every field the same object (or the same value, `BY_VALUE`). */
export const sameInput = (a: WorldInput, b: WorldInput) => sameFields(a, b, null)
/** The same forecast, place and data, whatever minute is shown. */
export const sameBase = (a: WorldInput, b: WorldInput) => sameFields(a, b, PER_MINUTE)

/** How many scrub positions ahead are built. */
const AHEAD = 3
/** The keyboard's and the hour strip's step (min). */
const HOUR = 60

/**
 * The scrub positions the scene expects next: from the last step (`previous` → `at`), the next `AHEAD` steps of the same
 * size in its direction (a drag keeps its pace; the keyboard steps an hour); after a pick (no step), the hours either
 * side. Within `first`–`last` (the drag's bounds) and never `now` (shown as now, with its own input).
 */
export function scrubNeighbours(previous: LocalTime | null, at: LocalTime | null, now: LocalTime, first: LocalTime,
  last: LocalTime): LocalTime[] {
  if (at === null) return []
  const step = previous === null ? 0 : minutesBetweenLocal(previous, at)
  const steps = step ? Array.from({ length: AHEAD }, (_, k) => (k + 1) * step) : [HOUR, -HOUR]
  const out: LocalTime[] = []
  for (const minutes of steps) {
    const time = addMinutes(at, minutes)
    if (time < first || time > last) break
    if (time !== now && !out.includes(time)) out.push(time)
  }
  return out
}

interface Entry {
  input: WorldInput
  world: WorldState
  /** The warm its clouds were run with (a shown world's frame ran them with the warm of its time). */
  warmedBy: ((world: WorldState) => void) | null
  /** Built ahead, and when (the order the prediction asked for them). */
  ahead: number
}

export interface WorldPrefetchOptions {
  /** Worlds kept (the shown one included; least recently used goes first). */
  cap?: number
  idle?: Idle
  now?: () => number
}

/** A unit of idle work never starts with less than its expected cost left, unless the idle period is this long (an idle
 *  page: `requestIdleCallback` gives at most 50 ms). */
const WHOLE_IDLE_MS = 40
/** Starting guesses of a unit's cost (ms), until one is measured. */
const FIRST_GUESS = { build: 10, warm: 10 }

/**
 * The shown minute's world, built or taken from the prefetched ones, and the idle work that builds the ones predicted next.
 * Every world it keeps is for the current forecast, place and data (`sameBase`): a new one drops the rest and the queue.
 */
export class WorldPrefetch {
  private entries: Entry[] = []
  private queue: WorldInput[] = []
  private current: Entry | null = null
  private pending: number | null = null
  private warmFn: ((world: WorldState) => void) | null = null
  private pausedFlag = false
  private seq = 0
  private readonly cap: number
  private readonly idle: Idle
  private readonly now: () => number
  /** The cost of a unit of each kind (ms), a running mean. */
  readonly cost = { ...FIRST_GUESS }
  readonly stats = { hits: 0, misses: 0, built: 0, warmed: 0, evicted: 0, dropped: 0 }

  private readonly build: (input: WorldInput) => WorldState

  constructor(build: (input: WorldInput) => WorldState, options: WorldPrefetchOptions = {}) {
    this.build = build
    this.cap = Math.max(1, options.cap ?? 6)
    this.idle = options.idle ?? browserIdle()
    this.now = options.now ?? (() => performance.now())
  }

  /** The world for this input: a kept one built from an equal input, else built now. */
  world(input: WorldInput): WorldState {
    this.rebase(input)
    let entry = this.entries.find((e) => sameInput(e.input, input))
    if (entry) {
      this.stats.hits++
      this.entries.splice(this.entries.indexOf(entry), 1)
    } else {
      this.stats.misses++
      entry = { input, world: this.build(input), warmedBy: null, ahead: 0 }
    }
    // Its frame runs the scene's model, clouds included.
    entry.warmedBy = this.warmFn
    // Most recently used last; the shown one is never evicted.
    this.entries.push(entry)
    this.current = entry
    this.queue = this.queue.filter((q) => !sameInput(q, input))
    this.trim()
    this.schedule()
    return entry.world
  }

  /** The inputs to build next, most likely first (replaces the last prediction). */
  predict(inputs: readonly WorldInput[]) {
    const base = this.current?.input
    this.queue = inputs.filter((input) => (!base || sameBase(input, base)) && !this.entries.some((e) => sameInput(e.input, input)))
      .slice(0, this.cap - 1)
    this.schedule()
  }

  /** Runs the scene's clouds for a world (its sheets then wait in their caches); null: build the worlds only. */
  set warm(fn: ((world: WorldState) => void) | null) {
    this.warmFn = fn
    this.schedule()
  }

  /** While paused (the page hidden, the scene off screen) no idle work is done. */
  set paused(paused: boolean) {
    this.pausedFlag = paused
    if (paused) this.unschedule()
    else this.schedule()
  }

  get size() { return this.entries.length }
  get queued() { return this.queue.length }

  dispose() {
    this.unschedule()
    this.entries = []
    this.queue = []
    this.current = null
  }

  /** A new forecast, place or data: the kept worlds and the queue are for another base, and go. */
  private rebase(input: WorldInput) {
    const base = this.current?.input ?? this.entries.at(-1)?.input
    if (!base || sameBase(base, input)) return
    this.stats.dropped += this.entries.length
    this.entries = []
    this.queue = []
    this.current = null
  }

  /** Down to `cap`, least recently used first; never the shown world, nor the live one (time released goes back to it). */
  private trim() {
    const live = this.entries.findLast((e) => e.input.selected === null)
    while (this.entries.length > this.cap) {
      const at = this.entries.findIndex((e) => e !== this.current && e !== live)
      this.entries.splice(at, 1)
      this.stats.evicted++
    }
  }

  /**
   * The next unit: the clouds of a world built ahead (in the order asked), then the next predicted world, then the clouds
   * of a kept world shown before a change of box or hand.
   */
  private next(): { kind: 'build'; input: WorldInput } | { kind: 'warm'; entry: Entry } | null {
    const cold = this.warmFn ? this.entries.filter((e) => e !== this.current && e.warmedBy !== this.warmFn) : []
    const ahead = cold.filter((e) => e.ahead).sort((a, b) => a.ahead - b.ahead)[0]
    if (ahead) return { kind: 'warm', entry: ahead }
    const input = this.queue[0]
    if (input) return { kind: 'build', input }
    return cold[0] ? { kind: 'warm', entry: cold[0] } : null
  }

  private schedule() {
    if (this.pausedFlag) return
    this.unschedule()
    if (!this.next()) return
    this.pending = this.idle.request((deadline) => this.run(deadline))
  }

  private unschedule() {
    if (this.pending !== null) this.idle.cancel(this.pending)
    this.pending = null
  }

  /** Idle work, one unit at a time while the deadline leaves room for its expected cost. */
  private run(deadline: IdleDeadline) {
    this.pending = null
    if (this.pausedFlag) return
    for (let unit = this.next(); unit; unit = this.next()) {
      const left = deadline.timeRemaining()
      if (left < Math.min(this.cost[unit.kind], WHOLE_IDLE_MS)) break
      const start = this.now()
      if (unit.kind === 'build') {
        this.queue.shift()
        if (!this.entries.some((e) => sameInput(e.input, unit.input))) {
          // Put before the shown one's newer neighbours: the shown one stays most recent.
          const entry = { input: unit.input, world: this.build(unit.input), warmedBy: null, ahead: ++this.seq }
          this.entries.splice(Math.max(0, this.entries.length - 1), 0, entry)
          this.stats.built++
          this.trim()
        }
      } else {
        unit.entry.warmedBy = this.warmFn
        this.warmFn!(unit.entry.world)
        this.stats.warmed++
      }
      const ms = this.now() - start
      this.cost[unit.kind] += 0.5 * (ms - this.cost[unit.kind])
    }
    this.schedule()
  }
}
