import { describe, expect, it } from 'vitest'
import { cloudSightings } from '../../domain/cloudSightings'
import { SAMPLE_KM, SAMPLE_PX } from './cloudMask'
import { parseSkyNow } from './skyNow'

const N = 64

/** A box of `fill` with some cells set: `[east index, south index, code]`. */
function box(fill: string, set: [number, number, string][] = []): string {
  const cells = Array.from({ length: N * N }, () => fill)
  for (const [i, j, c] of set) cells[j * N + i] = c
  return cells.join('')
}

function answer(slots: { time: string; cells: string | null; tops?: boolean }[], motion: unknown = null) {
  return {
    slot: slots[0].time, size: N, kmPerCell: 2.5, centre: { lat: 32.3455, lon: 35.5396 }, offsetKm: { east: -0.9, north: 0.28 },
    slots: slots.map((s) => ({ tops: true, ...s })), motion,
  }
}

describe('parseSkyNow', () => {
  it('turns the Worker answer into the readings the app uses', () => {
    // A low cloud 4 cells north of the middle (in the 60 km sample, outside the 30 km cover), and the middle half
    // cloudy with mid cloud of the newest slot's 12×12.
    const middleHalf: [number, number, string][] = []
    for (let j = 26; j < 32; j++) for (let i = 26; i < 38; i++) middleHalf.push([i, j, 'm'])
    const newest = box('.', [...middleHalf, [31, 22, 'l'], [32, 22, 'l']])
    const got = parseSkyNow(answer([
      { time: '2026-11-29T14:30:00Z', cells: newest },
      { time: '2026-11-29T14:15:00Z', cells: box('.'), tops: false },
      { time: '2026-11-29T14:00:00Z', cells: null },
    ], { vx: 2.6, vy: -0.5, cells: 1352, pairs: 2, agreeKmh: 1.5 }))!
    expect(got.slot).toBe(Date.parse('2026-11-29T14:30:00Z'))
    expect(got.offsetKm).toEqual({ east: -0.9, north: 0.28 })
    expect(got.motion).toEqual({ vx: 2.6, vy: -0.5, cells: 1352, pairs: 2, agreeKmh: 1.5 })
    const [now, before, oldest] = got.slots
    expect(now.reading!.cover).toBe(50)
    expect(now.reading!.mask).toHaveLength(SAMPLE_PX * SAMPLE_PX)
    expect(before.reading).toEqual({ cover: 0, mask: Array(SAMPLE_PX * SAMPLE_PX).fill(false) })
    expect(before.tops).toBe(false)
    expect(oldest).toMatchObject({ cells: null, reading: null, layers: null })
    // The single cloud north of the middle is where the app's own sightings would put it.
    const north = cloudSightings(now.reading!.mask, SAMPLE_PX, SAMPLE_KM).find((s) => s.distanceKm > 8)!
    expect(north.azimuth === 0 || north.azimuth > 350 || north.azimuth < 10).toBe(true)
    expect(north.distanceKm).toBeCloseTo(23.75, 0)
    // Per layer, over the whole box.
    expect(now.layers!.mid.filter(Boolean)).toHaveLength(72)
    expect(now.layers!.low.filter(Boolean)).toHaveLength(2)
    expect(now.layers!.low[22 * N + 31]).toBe(true)
    expect(now.layers!.high.some(Boolean)).toBe(false)
  })

  it('counts cloud of unknown top as cloud, and leaves cells not seen out of the cover', () => {
    const cells = box('?', [[30, 30, 'c'], [31, 30, '.'], [32, 30, 'h'], [33, 30, '.']])
    const [slot] = parseSkyNow(answer([{ time: '2026-11-29T14:30:00Z', cells }]))!.slots
    expect(slot.reading!.cover).toBe(50)
    expect(slot.layers!.unknown.filter(Boolean)).toHaveLength(1)
    const [blind] = parseSkyNow(answer([{ time: '2026-11-29T14:30:00Z', cells: box('?') }]))!.slots
    expect(blind.reading).toBeNull()
  })

  it('refuses other shapes', () => {
    expect(parseSkyNow(null)).toBeNull()
    expect(parseSkyNow({ error: true, reason: 'No recent satellite image' })).toBeNull()
    expect(parseSkyNow(answer([{ time: '2026-11-29T14:30:00Z', cells: 'x'.repeat(N * N) }]))).toBeNull()
    expect(parseSkyNow(answer([{ time: '2026-11-29T14:30:00Z', cells: '...' }]))).toBeNull()
    expect(parseSkyNow({ ...answer([{ time: '2026-11-29T14:30:00Z', cells: box('.') }]), kmPerCell: 2 })).toBeNull()
  })
})
