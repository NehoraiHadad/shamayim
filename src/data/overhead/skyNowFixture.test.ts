import { describe, expect, it } from 'vitest'
import { skyAt } from '../../domain/observedSky'
import answer from '../../test/fixtures/sky-now-shadmot-mehola-2026-11-29.json'
import { observeCloud } from './observeCloud'
import { parseSkyNow, readingsOf, skyMapOf } from './skyNow'

/*
 * The real answer of 29 Nov 2026, Shadmot Mehola (built by the Worker's code from the recorded images,
 * `worker/test/skyNowFixture.test.ts`): the owner saw clear sky to the south and overhead, a band to the north and
 * north-west. The models gave 56 % everywhere.
 */
const SHADMOT = { lat: 32.3465, lon: 35.5325 }
const MODEL = { low: 0.4, mid: 0.25, high: 0.1, total: 0.56 }
const SLOT = Date.parse('2026-11-29T14:30:00Z')

const reading = parseSkyNow(answer)!
const map = skyMapOf(reading, SHADMOT.lat, SHADMOT.lon)!

/** The mean total cover of the nodes in a compass sector (degrees from north) and ring (km). */
function sector(total: Float32Array, n: number, step: number, from: number, to: number, near: number, far: number) {
  let sum = 0, count = 0
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 - n / 2) * step, y = (n / 2 - j - 0.5) * step
    const d = Math.hypot(x, y), az = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360
    const inside = from < to ? az >= from && az < to : az >= from || az < to
    if (d >= near && d < far && inside) { sum += total[j * n + i]; count++ }
  }
  return sum / count
}

describe('the sky-now answer of 29 Nov 2026, Shadmot Mehola', () => {
  it('parses, with the motion the Worker measured', () => {
    expect(reading.slot).toBe(SLOT)
    expect(reading.motion).toMatchObject({ vx: 5, vy: 0, minutes: 30 })
    expect(map.motion).toEqual({ vx: 5, vy: 0 })
  })

  it('has the band to the north and north-west and the south clear', () => {
    // 16:30 local: the sun about to set, so the map is held still at its own time.
    const sky = skyAt(map, SLOT, MODEL)!
    expect(sky.shiftKm).toEqual([0, 0])
    expect(sky.trust).toBe(1)
    const at = (from: number, to: number) => sector(sky.total, sky.n, sky.stepKm, from, to, 10, 40)
    expect(at(337.5, 22.5)).toBeGreaterThan(0.5) // N
    expect(at(292.5, 337.5)).toBeGreaterThan(0.3) // NW
    expect(at(157.5, 202.5)).toBeLessThan(0.05) // S
    // The replay's still map in the same ring: N 100, NW 87, SW and W 29, S 0.
    expect(at(202.5, 247.5)).toBeLessThan(at(292.5, 337.5)) // SW
    // Clear overhead, so the sky as seen from the place is far below the model's 56 %.
    expect(sky.total[32 * 64 + 32]).toBeLessThan(0.25)
    // As seen from the place, 37 %: the middle cloud 5–10 km north weighs most (at 4 km it stands high in the north sky).
    expect(sky.dome.total).toBeCloseTo(0.375, 2)
    expect(sky.dome.mid).toBeGreaterThan(sky.dome.low)
  })

  it("gives the app's observation as the masks it reads itself would", async () => {
    const readings = readingsOf(reading)
    const observed = await observeCloud(async (slot) => readings.get(slot) ?? null, [SLOT], SHADMOT.lat, SHADMOT.lon)
    expect(observed?.slot).toBe(SLOT)
    expect(observed?.seen.before).toHaveLength(2)
    expect(observed?.seen.cover).toBeLessThan(40)
  })
})
