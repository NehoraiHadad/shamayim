import { describe, expect, it } from 'vitest'
import { mapForecast } from '../../data/openMeteo/mapForecast'
import fixture from '../../test/fixtures/forecast-layers-2026-11-17.json'
import { cellsAround, RANGES } from './cells'
import { KmGrid, type FieldCoverMap } from './coverGrid'
import { densityGrid, farStrips, layerSnapshot } from './density'
import { buildField } from './field'
import type { FieldInput, Lattice } from './types'
import { visitDay } from './visitDay'

/*
 * The observed cover by place in the field (plan `docs/plans/sky-now.md`, B): where the map has cloud the lattices
 * place it, where it is clear they place none, and without a map nothing changes.
 */

const { hours } = mapForecast(fixture)
const input: FieldInput = {
  placeId: 'shadmot-mehola', hours, at: '2026-11-17T13:00',
  covers: { low: 0.3, mid: 0.3, high: 0.2 }, lowBaseKm: 1.1, elevationKm: 0.05,
  weatherCode: 3, sunAltitude: 30, wind10: { speedKmh: 10, fromDeg: 270 },
}

const N = 64, STEP = 2.5
/** A map with `cloud` cover north of `fromKm` north of the place, clear elsewhere in the box; the model's `outside`. */
function northMap(cloud: number, fromKm = 5, outside = 0): FieldCoverMap {
  const values = new Float32Array(N * N)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) values[j * N + i] = (N / 2 - j - 0.5) * STEP > fromKm ? cloud : 0
  const grid = new KmGrid(N, STEP, values, outside)
  return { low: grid, mid: grid, high: grid, total: grid, key: `north:${cloud}:${fromKm}:${outside}` }
}

function sitesNorthSouth(field: ReturnType<typeof buildField>, lattice: Lattice, radius: number) {
  let north = 0, south = 0
  visitDay(field, lattice, 0, 0, radius, 0, (_i, _j, _east, y) => { if (y > 0) north++; else south++ })
  return { north, south }
}

describe('coverAt', () => {
  it('is absent without a map, and the cells are those of the same input', () => {
    const plain = buildField(input)
    expect(plain.layers.every((layer) => layer.coverAt === undefined)).toBe(true)
    const again = buildField({ ...input })
    for (const { lattice } of plain.layers) {
      expect(JSON.stringify(cellsAround(again, lattice, 0, 0, RANGES[lattice][0])))
        .toBe(JSON.stringify(cellsAround(plain, lattice, 0, 0, RANGES[lattice][0])))
      const a = layerSnapshot(plain, lattice, 0, 0, RANGES[lattice][1]), b = layerSnapshot(again, lattice, 0, 0, RANGES[lattice][1])
      expect(b.densityGrid.tauAt(3, 4)).toBe(a.densityGrid.tauAt(3, 4))
    }
  })

  it('with cloud only to the north, places cells north and none south', () => {
    const field = buildField({ ...input, coverAt: northMap(0.8) })
    for (const lattice of ['low', 'mid'] as const) {
      const { north, south } = sitesNorthSouth(field, lattice, 40)
      expect(north, lattice).toBeGreaterThan(20)
      expect(south, lattice).toBe(0)
    }
    // The same layer without the map has cells on both sides.
    const plain = sitesNorthSouth(buildField(input), 'low', 40)
    expect(plain.south).toBeGreaterThan(20)
  })

  it('gives the expected density and the far strips the map, and the model beyond it', () => {
    const field = buildField({ ...input, coverAt: northMap(0.8, 5, 0.3) })
    const mid = field.layers.find((layer) => layer.lattice === 'mid')!
    const grid = densityGrid(field, 'mid', 0, 0, 200)
    expect(grid.expectedTauAt(0, 60)).toBeGreaterThan(grid.expectedTauAt(0, -60) + 0.1)
    expect(grid.expectedTauAt(0, -60)).toBeCloseTo(mid.floorTau, 9)
    // Beyond the 80 km box: the model's 30 %.
    expect(grid.expectedTauAt(0, -100)).toBeGreaterThan(0.05)
    const strips = farStrips(field, mid)
    const north = strips.find((s) => s.az === 2)!, south = strips.find((s) => s.az === 178)!
    expect(north.opacity).toBeGreaterThan(0.5)
    expect(south.opacity).toBe(0)
    // High strips stand at 185 km: beyond the map, the model's.
    const high = farStrips(field, field.layers.find((layer) => layer.lattice === 'high')!)
    expect(high.find((s) => s.az === 4)!.opacity).toBeCloseTo(high.find((s) => s.az === 180)!.opacity, 1)
  })

  it('keeps towers off where the map is clear', () => {
    const storm = { ...input, covers: { low: 0.6, mid: 0.3, high: 0.2 }, weatherCode: 95 }
    const field = buildField({ ...storm, coverAt: northMap(0.9) })
    const { north, south } = sitesNorthSouth(field, 'tower', 80)
    expect(south).toBe(0)
    expect(north).toBeGreaterThan(0)
  })
})
