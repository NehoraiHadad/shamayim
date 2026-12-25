import { describe, expect, it } from 'vitest'
import { gridOf, hereOf } from '../data/overhead/useRainOutlook'
import shadmot from '../test/fixtures/radar-shadmot-2026-12-07.json'
import type { RadarOutlook } from './outlookNow'
import { echoNow, FRAME_LAG_MIN, NO_ECHO, rainNow, RH_WET, strongestNear, upwindNow, type Gauge, type HereEcho } from './rainNow'
import { bandOfDbz, rainOutlook } from './rainNowcast'
import { ALOFT, rainVerdict } from './rainVerdict'

const T = Date.UTC(2026, 11, 7, 14, 20)
const min = (m: number) => T + m * 60_000

/** A fine picture of `size` pixels of 1 km with echoes at (east, north) km offsets. */
function here(echoes: [east: number, north: number, dbz: number][], size = 61): HereEcho {
  const dbz = new Int8Array(size * size).fill(NO_ECHO)
  const c = (size - 1) / 2
  for (const [e, n, v] of echoes) dbz[(c - n) * size + c + e] = v
  return { size, kmPerPx: 1, dbz }
}

const base: RadarOutlook = { now: 0, arrivesIn: null, lastsFor: null, band: 0, nearest: null, approach: null, motion: null,
  at: T, covered: true }
const over = (dbz: number, more: Partial<RadarOutlook> = {}): RadarOutlook => ({ ...base, here: here([[0, 0, dbz]]), ...more })
const gauge = (g: Partial<Gauge> = {}): Gauge => ({ km: 8, observedAt: min(-20), rain: [0, 0, 0], rh: 85, ...g })

describe('radar bands from reflectivity', () => {
  it('calls nothing under 15 dBZ rain, and grades the rest light, moderate, heavy', () => {
    expect([null, -10, 0, 14, 15, 29, 30, 39, 40, 60].map(bandOfDbz)).toEqual([0, 0, 0, 0, 1, 1, 2, 2, 3, 3])
  })
})

describe('the fine picture round the place', () => {
  it('finds the strongest echo within the radius, and says when the circle leaves the picture', () => {
    const h = here([[2, 0, 22], [0, 4, 35]])
    expect(strongestNear(h, 0, 0, 3)).toBe(22)
    expect(strongestNear(h, 0, 2, 3)).toBe(35)
    expect(strongestNear(h, 0, 0, 1)).toBeNull()
    expect(strongestNear(h, 29, 0, 3)).toBeUndefined()
  })

  it('looks upwind by the rain’s motion over the frame’s age and its label’s lag', () => {
    expect(FRAME_LAG_MIN).toBe(10)
    // Moving east at 60 km/h. A frame 10 minutes old shows the rain of 20 minutes ago: what is over the place now was
    // 20 km west of it.
    const moving = { ...base, motion: { kmh: 60, heading: 90 } }
    const w = upwindNow(moving, min(10))
    expect(w.east).toBeCloseTo(-20)
    expect(w.north).toBeCloseTo(0)
    // Standing rain is where the frame has it.
    expect(upwindNow({ ...moving, motion: { kmh: 2, heading: 90 } }, min(10))).toEqual({ east: 0, north: 0 })
    // A shower drawn over the place has already left it, even in a frame just published.
    const passing = { ...moving, here: here([[0, 0, 25]]) }
    expect(echoNow(passing, min(0))).toBeNull()
    expect(echoNow({ ...passing, motion: null }, min(0))).toBe(25)
    // One 10 km upwind is over it as the frame is published, and gone 10 minutes later; one 20 km upwind is then over it.
    const upwind = { ...moving, here: here([[-10, 0, 25]]) }
    expect([echoNow(upwind, min(0)), echoNow(upwind, min(10))]).toEqual([25, null])
    expect(echoNow({ ...moving, here: here([[-20, 0, 25]]) }, min(10))).toBe(25)
  })

  it('falls back to the coarse grid without the fine picture', () => {
    expect(echoNow({ ...base, now: 2 }, T)).toBe(30)
    expect(echoNow(base, T)).toBeNull()
  })
})

describe('rainNow', () => {
  it('says nothing from a stale or uncovered picture', () => {
    expect(rainNow(over(40), null, 90, min(21))).toEqual({ kind: 'unknown' })
    expect(rainNow(over(40, { covered: false }), null, 90, T)).toEqual({ kind: 'unknown' })
    expect(rainNow(null, null, 90, T)).toEqual({ kind: 'unknown' })
  })

  it('a weak echo is no rain', () => {
    expect(rainNow(over(14), null, 95, T)).toEqual({ kind: 'dry' })
    expect(rainNow(over(-1), [gauge()], 95, T)).toEqual({ kind: 'dry' })
  })

  it('light rain needs humid air near the ground, or a gauge that caught it', () => {
    expect(rainNow(over(20), [gauge({ rh: RH_WET })], 40, T)).toEqual({ kind: 'rain', band: 1, by: 'radar' })
    expect(rainNow(over(20), [gauge({ rh: RH_WET - 1 })], 95, T)).toEqual({ kind: 'aloft', band: 1, rh: 74 })
    expect(rainNow(over(20), [gauge({ rh: 50, rain: [0, 0.1, 0] })], 50, T)).toEqual({ kind: 'rain', band: 1, by: 'gauge' })
    // No gauge near: the forecast's humidity.
    expect(rainNow(over(20), null, 60, T)).toEqual({ kind: 'aloft', band: 1, rh: 60 })
    expect(rainNow(over(20), [gauge({ km: 20 })], 80, T)).toEqual({ kind: 'rain', band: 1, by: 'radar' })
    expect(rainNow(over(20), [gauge({ observedAt: min(-80), rh: 40 })], 80, T).kind).toBe('rain')
  })

  it('light rain on its way into dry air is not timed (19–25 Dec 2026: 173 such arrivals, none reached a gauge)', () => {
    const coming = (band: 1 | 2 | 3) => ({ ...base, arrivesIn: 25, band })
    expect(rainNow(coming(1), [gauge({ rh: 42 })], 90, min(0))).toEqual({ kind: 'dry', dryAir: 42 })
    expect(rainNow(coming(1), null, 59, min(0))).toEqual({ kind: 'dry', dryAir: 59 })
    expect(rainNow(coming(1), [gauge({ rh: 60 })], 40, min(0))).toEqual({ kind: 'dry' })
    expect(rainNow(coming(1), null, null, min(0))).toEqual({ kind: 'dry' })
    // Moderate and heavy rain reached the gauges in dry air as well; and nothing on its way needs no word.
    expect(rainNow(coming(2), [gauge({ rh: 42 })], 90, min(0))).toEqual({ kind: 'dry' })
    expect(rainNow(base, [gauge({ rh: 42 })], 90, min(0))).toEqual({ kind: 'dry' })
  })

  it('an echo standing near in dry air is marked so (19–25 Dec 2026: none of them was rain at a gauge)', () => {
    const near = { ...base, nearest: { km: 12, bearing: 0, band: 1 as const } }
    expect(rainNow(near, [gauge({ rh: 31 })], 90, min(0))).toEqual({ kind: 'dry', dryNear: 31 })
    expect(rainNow(near, [gauge({ rh: 50 })], 20, min(0))).toEqual({ kind: 'dry' })
    expect(rainNow(near, null, null, min(0))).toEqual({ kind: 'dry' })
  })

  it('takes the humidity of the next gauge when the nearest measures only rain (Nabi Musa, Haifa Port)', () => {
    const rainOnly = gauge({ km: 2, rh: null })
    expect(rainNow(over(25), [rainOnly, gauge({ km: 9, rh: 50 })], 90, min(0))).toMatchObject({ kind: 'aloft', rh: 50 })
    expect(rainNow(over(25), [rainOnly], 90, min(0))).toMatchObject({ kind: 'rain', by: 'radar' })
  })

  it('moderate and heavy rain need the same humid air (dry air took most of them, 2–7 Dec 2026)', () => {
    expect(rainNow(over(32), null, RH_WET, T)).toEqual({ kind: 'rain', band: 2, by: 'radar' })
    expect(rainNow(over(32), null, 60, T)).toEqual({ kind: 'aloft', band: 2, rh: 60 })
    expect(rainNow(over(45), null, 20, T)).toEqual({ kind: 'aloft', band: 3, rh: 20 })
    expect(rainNow(over(45), [gauge({ rh: 40, rain: [0.2, 0, 0] })], 20, T)).toEqual({ kind: 'rain', band: 3, by: 'gauge' })
    // With no humidity at all, moderate and heavy rain are still believed.
    expect(rainNow(over(45), null, null, T)).toEqual({ kind: 'rain', band: 3, by: 'radar' })
  })

  it('the tail of a band that the motion carries off within ENDING_MIN is passing, not raining now', () => {
    // Moving east at 60 km/h: what is over the place now stands 10 km west of it in the frame (FRAME_LAG_MIN), and what is
    // over it 10 minutes on, 20 km west.
    const moving = { ...base, motion: { kmh: 60, heading: 90 } }
    const tail = { ...moving, here: here([[-10, 0, 25]]) }
    expect(rainNow(tail, null, 90, T)).toEqual({ kind: 'ending', band: 1 })
    expect(rainNow(tail, [gauge({ rain: [0.2, 0, 0] })], 90, T)).toEqual({ kind: 'ending', band: 1 })
    // More rain upwind: still raining.
    const band = { ...moving, here: here([[-10, 0, 25], [-20, 0, 25]]) }
    expect(rainNow(band, null, 90, T)).toEqual({ kind: 'rain', band: 1, by: 'radar' })
    // The rain just ended: the frame still draws it over the place, and a gauge that caught it does not bring it back.
    const ended = { ...moving, here: here([[0, 0, 25]]) }
    expect(rainNow(ended, [gauge({ rain: [0.2, 0, 0] })], 90, T)).toEqual({ kind: 'dry' })
    // Standing rain never ends by motion; dry air stays "aloft".
    expect(rainNow(over(25), null, 90, T)).toEqual({ kind: 'rain', band: 1, by: 'radar' })
    expect(rainNow(tail, null, 50, T)).toEqual({ kind: 'aloft', band: 1, rh: 50 })
  })

  it('with no humidity at all, light rain needs the frame before to have had it too', () => {
    expect(rainNow(over(20), null, null, T)).toEqual({ kind: 'unknown' })
    expect(rainNow(over(20, { before: 1 }), null, null, T)).toEqual({ kind: 'rain', band: 1, by: 'radar' })
  })
})

/*
 * Shadmot Mehola, 7 Dec 2026, 16:20–16:30 local (14:20 UTC frame): the app said "יורד עכשיו גשם קל" while it was dry.
 * A light band had crossed between about 15:20 and 16:00 (0.1–0.2 mm at Sede Eliyyahu, Eden Farm, Ma'ale Gilboa); at
 * 14:20 UTC only scattered echoes stayed, under air of 70–76 % at Sede Eliyyahu, whose gauge stayed dry.
 */
describe('replay: Shadmot Mehola, 7 Dec 2026, 16:20 local', () => {
  const decode = (pairs: number[][]) => {
    const dbz = new Int8Array(256 * 256).fill(NO_ECHO)
    for (const [i, v] of pairs) dbz[i] = v
    return dbz
  }
  const older = gridOf(decode(shadmot.frames['13:50'].z6), shadmot.lat)
  const newer = gridOf(decode(shadmot.frames['14:20'].z6), shadmot.lat)
  const radar: RadarOutlook = { ...rainOutlook(older, newer, 30), at: T, grid: newer, covered: true,
    here: hereOf(decode(shadmot.frames['14:20'].z7), shadmot.lat) }
  const nowMs = min(10)
  const sedeEliyyahu: Gauge = { km: 10.5, observedAt: Date.UTC(2026, 11, 7, 14, 10), rain: [0, 0, 0], rh: 74 }

  it('does not say it is raining', () => {
    const now = rainNow(radar, [sedeEliyyahu], 80, nowMs)
    // A light echo (23 dBZ within 5 km; the old reading called any tint "light rain"), in air of 74 % with a dry gauge.
    expect(echoNow(radar, nowMs)).toBe(23)
    expect(now).toEqual({ kind: 'aloft', band: 1, rh: 74 })
    const verdict = rainVerdict({ kind: 'ok' }, radar, (m) => `+${m}`, null, now)
    expect(verdict.headline).toBe(ALOFT)
  })
})
