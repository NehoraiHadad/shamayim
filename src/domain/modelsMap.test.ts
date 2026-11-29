import { describe, expect, it } from 'vitest'
import { departuresAt, modelsBaseAt, modelsSky, polarWeights, ringOffsets, type AheadLayer, type SkyAhead } from './modelsMap'
import { skyAt, type SkyMap } from './observedSky'

const N = 64, STEP = 2.5
const HOURS = ['2026-11-29T16:00', '2026-11-29T17:00', '2026-11-29T18:00']
const RING = { ringKm: [10, 25, 50], directions: 8 }
/** Point indices: the centre, then 8 a ring, north first and clockwise. */
const at = (ring: number, direction: number) => 1 + ring * 8 + direction

/** A ring answer from a painter: (layer, point, hour) → cover (%), the same for both models unless `ecmwf` paints. */
function aheadOf(paint: (layer: AheadLayer, point: number, hour: number) => number | null,
  extra: Partial<SkyAhead> = {}, ecmwf = paint): SkyAhead {
  const rows = (p: typeof paint) => Object.fromEntries((['total', 'low', 'mid', 'high'] as const).map((layer) =>
    [layer, Array.from({ length: 25 }, (_, point) => HOURS.map((_, hour) => p(layer, point, hour)))])) as unknown as SkyAhead['icon']
  return { centre: { lat: 32.3, lon: 35.5 }, offsetKm: { east: 0, north: 0 }, ...RING, times: HOURS,
    icon: rows(paint), ecmwf: rows(ecmwf), id: 'test', ...extra }
}

/** The node of a grid nearest a point km east and north of the place. */
const nodeAt = (x: number, y: number) => Math.floor(N / 2 - y / STEP) * N + Math.floor(x / STEP + N / 2)
const CLEAR = { low: 0, mid: 0, high: 0, total: 0 }
const weightOf = (w: [number, number][], p: number) => w.filter(([q]) => q === p).reduce((a, [, v]) => a + v, 0)

describe('polarWeights', () => {
  it('reads a point exactly at each ring point, and sums to one everywhere', () => {
    ringOffsets(RING).forEach(([x, y], p) => expect(weightOf(polarWeights(RING, x, y), p)).toBeCloseTo(1, 9))
    for (const [x, y] of [[3, -4], [-17, 9], [30, 30], [0, 49.9], [-80, 5]]) {
      expect(polarWeights(RING, x, y).reduce((a, [, v]) => a + v, 0)).toBeCloseTo(1, 9)
    }
  })

  it('goes straight between rings and round between directions, and holds the 50 km ring beyond it', () => {
    const between = polarWeights(RING, 0, 17.5)
    expect(weightOf(between, at(0, 0))).toBeCloseTo(0.5, 9)
    expect(weightOf(between, at(1, 0))).toBeCloseTo(0.5, 9)
    // At 25 km, half way round from north to north-east (22.5°).
    const round = polarWeights(RING, 25 * Math.sin(Math.PI / 8), 25 * Math.cos(Math.PI / 8))
    expect(weightOf(round, at(1, 0))).toBeCloseTo(0.5, 9)
    expect(weightOf(round, at(1, 1))).toBeCloseTo(0.5, 9)
    // 120 km west: the 50 km west point.
    expect(weightOf(polarWeights(RING, -120, 0), at(2, 6))).toBeCloseTo(1, 9)
  })
})

describe("the models' map: departures from the place", () => {
  // The worked example: the models put a band of low cloud at the 25 km points to the north (NW, N, NE) and 50 %
  // elsewhere; the app's corrected cover at the place is clear (the satellite saw it so, the fit took the cloud away).
  const band = aheadOf((layer, point) => layer === 'mid' || layer === 'high' ? 0
    : [at(1, 7), at(1, 0), at(1, 1)].includes(point) ? 100 : 50)

  it('draws the band to the north, none to the south, and keeps the place at its corrected cover', () => {
    const base = modelsBaseAt(band, HOURS[1], CLEAR, N, STEP)!
    expect(base.low[nodeAt(0, 25)]).toBeGreaterThan(0.45)
    expect(base.low[nodeAt(0, 25)]).toBeLessThanOrEqual(0.5)
    expect(base.total[nodeAt(0, 25)]).toBeGreaterThan(0.45)
    expect(base.low[nodeAt(0, -25)]).toBeCloseTo(0, 6)
    expect(base.low[nodeAt(-25, 0)]).toBeCloseTo(0, 6)
    expect(base.low[nodeAt(0, 0)]).toBeLessThan(0.01)
    // Tapering towards the 10 and the 50 km rings.
    expect(base.low[nodeAt(0, 40)]).toBeGreaterThan(0)
    expect(base.low[nodeAt(0, 40)]).toBeLessThan(base.low[nodeAt(0, 25)])
    // The dome sees the band low on the northern horizon: a little cloud, neither none nor the models' 50 %.
    expect(base.dome.low).toBeGreaterThan(0.002)
    expect(base.dome.low).toBeLessThan(0.1)
  })

  it("adds the departure to the place's own corrected cover, clamped", () => {
    const base = modelsBaseAt(band, HOURS[1], { low: 0.3, mid: 0, high: 0, total: 0.3 }, N, STEP)!
    expect(base.low[nodeAt(0, 0)]).toBeCloseTo(0.3, 2)
    expect(base.low[nodeAt(0, 25)]).toBeCloseTo(0.8, 1)
    expect(base.low[nodeAt(0, -25)]).toBeCloseTo(0.3, 6)
    const full = modelsBaseAt(band, HOURS[1], { low: 0.9, mid: 0, high: 0, total: 0.9 }, N, STEP)!
    expect(full.low[nodeAt(0, 25)]).toBe(1)
  })

  it('measures the departures from the place, not from the grid point', () => {
    // The place 5 km south of the grid point: there the ring reads no departure, and the band is 30 km north of it.
    const d = departuresAt({ ...band, offsetKm: { east: 0, north: -5 } }, HOURS[1], N, STEP)!
    const place = polarWeights(RING, 0, -5)
    expect(place.length).toBeGreaterThan(0)
    expect(Math.abs(d.low[nodeAt(0, 0)])).toBeLessThan(0.01)
    expect(d.low[nodeAt(0, 30)]).toBeGreaterThan(d.low[nodeAt(0, 20)])
  })

  it('holds the 50 km ring beyond it, and beyond the grid its mean', () => {
    const east = aheadOf((_, point) => (point >= at(2, 1) && point <= at(2, 3) ? 80 : 20))
    const d = departuresAt(east, HOURS[0], N, STEP)!
    expect(d.low[nodeAt(76, 0)]).toBeCloseTo(0.6, 5)
    expect(d.low[nodeAt(55, 0)]).toBeCloseTo(0.6, 5)
    // Three of the 50 km ring's eight at 80 %, the rest at 20 %: 22.5 points above the place's 20 %.
    expect(d.outside.low).toBeCloseTo(0.225, 9)
  })

  it('blends the two models as the app blends cloud (0.4 of the first), and the hours straight', () => {
    const ahead = aheadOf((_, point, hour) => (point >= at(0, 0) && point <= at(0, 7) ? 100 * hour / 2 : 0), {}, () => 0)
    // At 16:30, the first model's 10 km ring at 25 %; blended, 0.4 · 25 = 10 points above the place, at 10 km.
    const d = departuresAt(ahead, '2026-11-29T16:30', N, STEP)!
    // The node 8.75 km east and 1.25 km south of the place, 8.84 km out: straight from the centre's 0 to the ring's 10.
    expect(d.total[nodeAt(8.75, 0)]).toBeCloseTo(0.1 * Math.hypot(8.75, 1.25) / 10, 5)
    // A model missing at a point leaves the other's value; both missing, no departure there.
    const missing = aheadOf((_, point) => (point === at(0, 2) ? 60 : 20), {}, (_, point) => (point === at(0, 2) ? null : 20))
    expect(departuresAt(missing, HOURS[0], N, STEP)!.outside.total).toBeCloseTo(0, 9)
    const d10 = departuresAt(missing, HOURS[0], N, STEP)!.total[nodeAt(10, 0)]
    // The node at (11.25, −1.25): mostly the east point's 40 points (the first model's 60 against 20).
    expect(d10).toBeGreaterThan(0.3)
    const none = aheadOf((_, point) => (point === at(0, 2) ? null : 20))
    expect(departuresAt(none, HOURS[0], N, STEP)!.total[nodeAt(10, 0)]).toBeCloseTo(0, 6)
  })

  it("says nothing outside its hours, or without the place's own value", () => {
    expect(departuresAt(band, '2026-11-29T15:00', N, STEP)).toBeNull()
    expect(departuresAt(band, '2026-11-29T18:30', N, STEP)).toBeNull()
    expect(departuresAt(aheadOf((_, point) => (point === 0 ? null : 10)), HOURS[0], N, STEP)).toBeNull()
  })
})

describe('the hand-over from the observed map', () => {
  const SLOT = Date.parse('2026-11-29T14:00:00Z')
  const MIN = 60_000
  // The satellite saw it clear everywhere, at night (the still map: full trust until 75 min, half at 217.5).
  const clearMap: SkyMap = { slot: SLOT, size: N, kmPerCell: STEP, offsetKm: { east: 0, north: 0 }, cells: '.'.repeat(N * N),
    motion: null, sunAt: () => -20 }
  const band = aheadOf((layer, point) => layer === 'low' || layer === 'total'
    ? ([at(1, 7), at(1, 0), at(1, 1)].includes(point) ? 100 : 50) : 0)
  const model = { low: 0.2, mid: 0, high: 0, total: 0.2 }
  const base = modelsBaseAt(band, HOURS[0], model, N, STEP)!
  const north = nodeAt(0, 25), south = nodeAt(0, -25)

  it("is w · observed + (1 − w) · models' map, node by node", () => {
    const fresh = skyAt(clearMap, SLOT + 30 * MIN, model, base)!
    expect(fresh.trust).toBe(1)
    expect(fresh.low[north]).toBeCloseTo(0, 5)
    const half = skyAt(clearMap, SLOT + 217.5 * MIN, model, base)!
    expect(half.trust).toBeCloseTo(0.5, 6)
    expect(base.low[north]).toBeGreaterThan(0.6)
    expect(half.low[north]).toBeCloseTo(0.5 * base.low[north], 5)
    expect(half.low[south]).toBeCloseTo(0.5 * base.low[south], 5)
    expect(half.dome.low).toBeCloseTo(0.5 * fresh.dome.low + 0.5 * base.dome.low, 4)
  })

  it("without the models' map, fades into the one model cover as before", () => {
    const half = skyAt(clearMap, SLOT + 217.5 * MIN, model)!
    expect(half.low[north]).toBeCloseTo(0.1, 5)
    expect(half.low[south]).toBeCloseTo(0.1, 5)
    expect(skyAt(clearMap, SLOT + 400 * MIN, model)).toBeNull()
  })

  it("leaves the models' map alone once the observed one has faded out, and before its slot", () => {
    expect(skyAt(clearMap, SLOT + 400 * MIN, model, base)).toEqual(modelsSky(base))
    expect(skyAt(clearMap, SLOT - 60 * MIN, model, base)!.trust).toBe(0)
  })

  it("ignores a models' map on other nodes", () => {
    const other = modelsBaseAt(band, HOURS[0], model, 32, 5)!
    expect(skyAt(clearMap, SLOT + 217.5 * MIN, model, other)).toEqual(skyAt(clearMap, SLOT + 217.5 * MIN, model))
  })
})
