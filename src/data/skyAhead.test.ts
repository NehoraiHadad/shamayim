import { describe, expect, it } from 'vitest'
import { ASK_SKY_AHEAD } from './openMeteo/request'
import { asksSkyAhead, fetchSkyAhead, parseSkyAhead } from './skyAhead'

const TIMES = ['2026-11-29T00:00', '2026-11-29T01:00']
const rows = (v: number | null) => Array.from({ length: 25 }, () => TIMES.map(() => v))
const layers = (v: number | null) => ({ total: rows(v), low: rows(v), mid: rows(v), high: rows(v) })
/** The Worker's answer, as `worker/src/skyAhead.ts` compacts it. */
const answer = { centre: { lat: 32.3, lon: 35.5 }, ringKm: [10, 25, 50], directions: 8, times: TIMES, icon: layers(40), ecmwf: layers(null) }
const PLACE = { lat: 32.348, lon: 35.53 }

describe('parseSkyAhead', () => {
  it("reads the Worker's answer, and where the place lies from the ring's centre", () => {
    const ahead = parseSkyAhead(answer, PLACE)!
    expect(ahead.times).toEqual(TIMES)
    expect(ahead.icon.low).toHaveLength(25)
    expect(ahead.ecmwf.mid[3][1]).toBeNull()
    expect(ahead.offsetKm.north).toBeCloseTo(0.048 * 111.195, 6)
    expect(ahead.offsetKm.east).toBeCloseTo(0.03 * 111.195 * Math.cos(32.3 * Math.PI / 180), 6)
    // The same answer is the same map; another is another.
    expect(parseSkyAhead(answer, PLACE)!.id).toBe(ahead.id)
    expect(parseSkyAhead({ ...answer, icon: layers(41) }, PLACE)!.id).not.toBe(ahead.id)
  })

  it('refuses any other shape', () => {
    expect(parseSkyAhead(null, PLACE)).toBeNull()
    expect(parseSkyAhead({ ...answer, centre: null }, PLACE)).toBeNull()
    expect(parseSkyAhead({ ...answer, ringKm: [25, 10] }, PLACE)).toBeNull()
    expect(parseSkyAhead({ ...answer, times: ['yesterday'] }, PLACE)).toBeNull()
    expect(parseSkyAhead({ ...answer, icon: { ...layers(1), low: rows(1).slice(1) } }, PLACE)).toBeNull()
    expect(parseSkyAhead({ ...answer, ecmwf: { ...layers(1), high: rows(1).map((r) => [...r, 1]) } }, PLACE)).toBeNull()
    expect(parseSkyAhead({ ...answer, icon: { ...layers(1), total: rows(1).map(() => ['x', 1]) } }, PLACE)).toBeNull()
  })
})

describe('the flag', () => {
  it('is off: the forecast does not ask for the models\' map', () => {
    expect(ASK_SKY_AHEAD).toBe(false)
    expect(asksSkyAhead()).toBe(false)
  })

  it('asks nothing without a Worker', async () => {
    expect(await fetchSkyAhead({ id: 'x', name: 'x', lat: 32.3, lon: 35.5, timezone: 'Asia/Jerusalem' } as never)).toBeNull()
  })
})
