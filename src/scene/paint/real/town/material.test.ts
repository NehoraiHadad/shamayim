import { expect, it } from 'vitest'
import { TILE } from '../../../model/buildingMaterial'
import { clayOf } from './material'

const SEEDS = Array.from({ length: 400 }, (_, i) => i * 7919 + 3)
/** The weathered tile's red over its blue (linear reflectance: the receiver's clay through the body's own). */
const chroma = (k: readonly number[]) => TILE[0] * k[0] / (TILE[2] * k[2])

it('weathers each body\'s clay by its own seed: a mottle about a dulled red, not one red', () => {
  const clays = SEEDS.map(clayOf)
  expect(clayOf(SEEDS[5])).toEqual(clays[5])
  const reds = clays.map(chroma).sort((a, b) => a - b)
  // Every roof keeps the clay's red over its blue; the freshest and the oldest stand well apart.
  expect(reds[0]).toBeGreaterThan(1)
  expect(reds.at(-1)! / reds[0]).toBeGreaterThan(1.6)
  // About a quarter fresh, the rest weathered some.
  const fresh = reds.filter((r) => r > .9 * reds.at(-1)!).length / reds.length
  expect(fresh).toBeGreaterThan(.15)
  expect(fresh).toBeLessThan(.35)
})
