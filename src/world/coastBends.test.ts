import { describe, expect, it } from 'vitest'
import { coastBends } from './outside'

/** The near coast's bends (critique 10): the mask's own wiggle about its straight trend, never a ruled line nor a made-up one. */
describe('coastBends', () => {
  const dys = Array.from({ length: 30 }, (_, i) => 10 - i * 0.3)
  it('finds no bends on a straight coast, however it slants', () => {
    // Sea west of a coast running north-north-east: dx of the coast = 0.3 × dy.
    const bends = coastBends(dys, 12, (dx, dy) => dx < 0.3 * dy - 1, 'right')
    for (const b of bends) expect(Math.abs(b)).toBeLessThan(0.05)
  })
  it('keeps a real bay as a bend, starting from zero at the junction', () => {
    const bay = (dy: number) => 0.6 * Math.exp(-(((dy - 5) / 1.2) ** 2))
    const bends = coastBends(dys, 12, (dx, dy) => dx < bay(dy), 'right')
    expect(bends[0]).toBe(0)
    expect(Math.max(...bends) - Math.min(...bends)).toBeGreaterThan(0.3)
  })
  it('reads nothing where the mask has no coast', () => {
    expect(coastBends(dys, 12, () => false, 'right').every((b) => b === 0)).toBe(true)
  })
})
