import { describe, expect, it } from 'vitest'
import { blurMap, domeCover, mapTrust, rectangleSolidAngle, ringSolidAngle, skyAt, unknownSplit, type SkyMap } from './observedSky'

const N = 64
const SLOT = Date.parse('2026-11-29T10:00:00Z')
const MIN = 60_000
const CLEAR = { low: 0, mid: 0, high: 0, total: 0 }

/** A box of cells from a painter: (i, j) → the cell's character, i east, j south from the north-west corner. */
function mapOf(paint: (i: number, j: number) => string, extra: Partial<SkyMap> = {}): SkyMap {
  let cells = ''
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cells += paint(i, j)
  return { slot: SLOT, size: N, kmPerCell: 2.5, offsetKm: { east: 0, north: 0 }, cells, motion: null, sunAt: () => 40, ...extra }
}

/** The node of a grid nearest a point km east and north of the place. */
const nodeAt = (x: number, y: number) => Math.floor(N / 2 - y / 2.5) * N + Math.floor(x / 2.5 + N / 2)

describe('blurMap', () => {
  it('spreads a single cell over about 2 cells each side, keeping its cloud', () => {
    const map = mapOf((i, j) => (i === 20 && j === 30 ? 'l' : '.'))
    const b = blurMap(map)
    expect(b.low[30 * N + 20]).toBeCloseTo((6 / 16) ** 2, 6)
    expect(b.low[30 * N + 22]).toBeCloseTo((6 / 16) * (1 / 16), 6)
    expect(b.low[30 * N + 23]).toBe(0)
    expect(b.low.reduce((a, v) => a + v, 0)).toBeCloseTo(1, 5)
    expect(b.total[30 * N + 20]).toBeCloseTo((6 / 16) ** 2, 6)
  })

  it('weighs cells without data at nothing: next to them, the share of the cells read', () => {
    const map = mapOf((i) => (i < 32 ? '?' : 'm'))
    const b = blurMap(map)
    expect(b.mid[10 * N + 33]).toBeCloseTo(1, 6)
    expect(b.known[10 * N + 10]).toBe(0)
    expect(b.known[10 * N + 32]).toBeCloseTo(11 / 16, 6)
  })
})

describe('unknownSplit', () => {
  it("splits a cloud of unknown top by the model's layers, all of them together nearly overcast", () => {
    const only = unknownSplit({ low: 0.6, mid: 0, high: 0 })
    expect(only.low).toBeCloseTo(0.98, 6)
    expect(only.mid).toBe(0)
    const split = unknownSplit({ low: 0.5, mid: 0.5, high: 0.2 })
    expect(split.low).toBeCloseTo(split.mid, 9)
    expect(split.low).toBeGreaterThan(split.high)
    expect(1 - (1 - split.low) * (1 - split.mid) * (1 - split.high)).toBeCloseTo(0.98, 6)
    // No model cloud: thick cloud, low and mid alike.
    const none = unknownSplit({ low: 0, mid: 0, high: 0 })
    expect(none.low).toBeCloseTo(none.mid, 9)
    expect(none.high).toBe(0)
  })

  it('takes the split for the layers of cells marked c', () => {
    const sky = skyAt(mapOf(() => 'c'), SLOT, { low: 0.4, mid: 0.2, high: 0, total: 0.5 })!
    const split = unknownSplit({ low: 0.4, mid: 0.2, high: 0 })
    expect(sky.low[nodeAt(0, 0)]).toBeCloseTo(split.low, 5)
    expect(sky.mid[nodeAt(0, 0)]).toBeCloseTo(split.mid, 5)
    expect(sky.total[nodeAt(0, 0)]).toBeCloseTo(1, 5)
  })
})

describe('mapTrust', () => {
  it('is the replay: moved, full until 105 min; still, by day until 30 and at night until 75; none at 360', () => {
    expect(mapTrust(0, 1, 1)).toBe(1)
    expect(mapTrust(105, 1, 1)).toBe(1)
    expect(mapTrust(232.5, 1, 1)).toBeCloseTo(0.5, 9)
    expect(mapTrust(30, 0, 1)).toBe(1)
    expect(mapTrust(195, 0, 1)).toBeCloseTo(0.5, 9)
    expect(mapTrust(75, 0, 0)).toBe(1)
    expect(mapTrust(217.5, 0, 0)).toBeCloseTo(0.5, 9)
    expect(mapTrust(360, 1, 1)).toBe(0)
    expect(mapTrust(400, 0, 0)).toBe(0)
  })

  it('takes a minute just before the slot (clocks differ) but not the past', () => {
    expect(mapTrust(-10, 1, 1)).toBe(1)
    expect(mapTrust(-20, 1, 1)).toBe(0)
  })
})

describe('skyAt motion', () => {
  // A north–south band of low cloud 10 km wide, 20–30 km west of the place, moving east at 40 km/h.
  const band = (extra: Partial<SkyMap>) => mapOf((i) => (i >= 20 && i < 24 ? 'l' : '.'), { motion: { vx: 40, vy: 0 }, ...extra })
  const westOf = (sky: NonNullable<ReturnType<typeof skyAt>>, x: number) => sky.low[nodeAt(x, 0)]

  it('moves the map by day at three quarters of the measured speed', () => {
    const sky = skyAt(band({}), SLOT + 60 * MIN, CLEAR)!
    expect(sky.shiftKm[0]).toBeCloseTo(30, 9)
    expect(sky.shiftKm[1]).toBe(0)
    expect(sky.trust).toBe(1)
    // At the slot the band stood 20–30 km west; an hour on it stands 0–10 km east of where it was, 30 km on.
    expect(westOf(sky, 6.25)).toBeGreaterThan(0.9)
    expect(westOf(sky, -26.25)).toBeLessThan(0.05)
  })

  it('holds it still at night and in low sun, and trusts the still map as the replay did', () => {
    const night = skyAt(band({ sunAt: () => -20 }), SLOT + 60 * MIN, CLEAR)!
    expect(night.shiftKm).toEqual([0, 0])
    expect(westOf(night, -26.25)).toBeGreaterThan(0.9)
    expect(night.trust).toBe(1) // still, at night: full until 75 min
    const lowSun = skyAt(band({ sunAt: () => 10 }), SLOT + 60 * MIN, CLEAR)!
    expect(lowSun.shiftKm).toEqual([0, 0])
    expect(lowSun.trust).toBeCloseTo(1 - 30 / 330, 6) // still, by day: full until 30 min
  })

  it('fades to the model with age, and says nothing at 360 min or before the slot', () => {
    const map = band({ sunAt: () => -20 })
    const model = { low: 0.5, mid: 0, high: 0, total: 0.5 }
    const old = skyAt(map, SLOT + 217.5 * MIN, model)!
    expect(old.trust).toBeCloseTo(0.5, 6)
    // The node 26 km west, blurred to 15/16 of the band, half way to the model's 50 %.
    expect(old.low[nodeAt(-26.25, 0)]).toBeCloseTo(0.5 * 15 / 16 + 0.25, 5)
    expect(old.low[nodeAt(10, 0)]).toBeCloseTo(0.25, 2)
    expect(skyAt(map, SLOT + 360 * MIN, model)).toBeNull()
    expect(skyAt(map, SLOT - 30 * MIN, model)).toBeNull()
  })
})

describe('dome weighting', () => {
  it('weighs a ring by its solid angle', () => {
    // A layer at 1.5 km: the ring out to 10 km is 85 % of the dome.
    expect(ringSolidAngle(0, 10, 1.5) / (2 * Math.PI)).toBeCloseTo(1 - 1.5 / Math.hypot(1.5, 10), 12)
    expect(ringSolidAngle(0, 10, 1.5) / (2 * Math.PI)).toBeCloseTo(0.8517, 4)
    expect(ringSolidAngle(0, 1e9, 4)).toBeCloseTo(2 * Math.PI, 6)
    // The rectangles add up to the plane.
    expect(rectangleSolidAngle(-1e6, 1e6, -1e6, 1e6, 2)).toBeCloseTo(2 * Math.PI, 4)
    expect(rectangleSolidAngle(0, 1e6, 0, 1e6, 2)).toBeCloseTo(Math.PI / 2, 4)
  })

  it('reads the grid out to the box edge, and the model beyond it', () => {
    // The 160 km box at 1.5 km leaves 1.7 % of the dome beyond it: 2π − 4 atan(80² / (1.5 √(1.5² + 2·80²))).
    const beyond = (2 * Math.PI - 4 * Math.atan(6400 / (1.5 * Math.sqrt(2.25 + 12800)))) / (2 * Math.PI)
    expect(beyond).toBeCloseTo(0.01688, 5)
    expect(domeCover(new Float32Array(N * N), N, 2.5, 1.5, 1)).toBeCloseTo(beyond, 5)
    expect(domeCover(new Float32Array(N * N).fill(1), N, 2.5, 9, 1)).toBeCloseTo(1, 6)
  })

  it('counts overhead far above the horizon: a band 20–30 km off is under 1 % of the low dome', () => {
    const sky = skyAt(mapOf((i) => (i >= 20 && i < 24 ? 'l' : '.')), SLOT, CLEAR)!
    expect(sky.dome.low).toBeGreaterThan(0.005)
    expect(sky.dome.low).toBeLessThan(0.01)
    const overhead = skyAt(mapOf((i, j) => (Math.abs(i - 31.5) < 4 && Math.abs(j - 31.5) < 4 ? 'l' : '.')), SLOT, CLEAR)!
    // 10 km of cloud overhead: most of the dome (the ring to ~5 km is 70 %).
    expect(overhead.dome.low).toBeGreaterThan(0.6)
  })
})

describe('fallback', () => {
  it("is the model's where the map has no data and beyond the moved map", () => {
    const model = { low: 0.3, mid: 0.2, high: 0.1, total: 0.5 }
    const sky = skyAt(mapOf((i) => (i < 8 ? '?' : '.'), { motion: { vx: 0, vy: 60 } }), SLOT + 120 * MIN, model)!
    // No data in the west: the model.
    expect(sky.mid[nodeAt(-75, 0)]).toBeCloseTo(0.2, 5)
    // Moved 90 km north: the south of the box, and the place, have no map left; 70 km north is the map's clear.
    expect(sky.low[nodeAt(0, -70)]).toBeCloseTo(0.3, 5)
    expect(sky.low[nodeAt(0, 0)]).toBeCloseTo(0.3, 5)
    // Trusted 240/255 at 120 min.
    expect(sky.low[nodeAt(0, 70)]).toBeCloseTo(0.3 * (1 - 240 / 255), 5)
  })

  it('at night holds a departure from the model beyond 70–90 points to 40', () => {
    const overcast = mapOf(() => 'l', { sunAt: () => -30 })
    const sky = skyAt(overcast, SLOT, CLEAR)!
    expect(sky.dome.total).toBeCloseTo(0.4, 1)
    expect(sky.trust).toBeCloseTo(0.4, 1)
    const day = skyAt(mapOf(() => 'l'), SLOT, CLEAR)!
    // By day the map stands; only its edge, which gives way to the model, and the dome beyond it are clear.
    expect(day.dome.total).toBeGreaterThan(0.95)
  })
})
