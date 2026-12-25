import { describe, expect, it } from 'vitest'
import { altitudeY, skylineOf } from './skyline'

// A ridge high in the east (right) and low in the middle, like the Judean hills seen from the east slope.
const sky = skylineOf([[0, 54], [125, 54], [238, 68], [336, 34], [375, 34]], [[0, 72], [221, 80], [375, 48]])

describe('skyline', () => {
  it('follows the upper of the two ridges', () => {
    expect(sky(336 / 375)).toBeCloseTo(34)
    expect(sky(0)).toBeCloseTo(54)
  })

  it('puts 0° on the ridge, so a body rises and sets behind the line you see', () => {
    expect(altitudeY(sky, 336 / 375, 0)).toBeCloseTo(34)
    expect(altitudeY(sky, 336 / 375, -2)).toBeGreaterThan(34)
    expect(altitudeY(sky, 0, 3)).toBeLessThan(54)
  })

  it('keeps a body that is well up clear of the ridges, on one arc whatever the dip below it', () => {
    for (const x of [0.2, 0.5, 0.8]) expect(altitudeY(sky, x, 20)).toBeLessThan(sky(x) - 8)
    expect(altitudeY(sky, 0.5, 39)).toBeCloseTo(altitudeY(sky, 0.3, 39), 0)
    expect(altitudeY(sky, 0.5, 80)).toBeLessThan(altitudeY(sky, 0.5, 39))
  })

  it('climbs well clear of a high ridge at noon (a hill town near the top of the box)', () => {
    const high = skylineOf([[0, 40], [170, 22], [200, 20], [375, 36]])
    expect(altitudeY(high, 0.5, 39)).toBeLessThan(high(0.5) - 25)
  })

  it('keeps one smooth arc over a high, bumpy ridge: a body well up does not copy the ridge under it', () => {
    // Jerusalem-like: the ridge climbs above y 28 in places, with dips between.
    const bumpy = skylineOf([[0, 34], [60, 18], [110, 30], [170, 14], [230, 32], [290, 20], [375, 36]])
    for (const altitude of [20, 40, 60]) {
      const ys = Array.from({ length: 41 }, (_, i) => altitudeY(bumpy, i / 40, altitude))
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.01)
    }
  })
})

describe('a ridge searched, not walked', () => {
  /** The line read by walking every segment, as it was first written. */
  const walked = (ridges: [number, number][][], x: number) => {
    let top = Number.POSITIVE_INFINITY
    for (const points of ridges) for (let i = 0; i < points.length - 1; i++) {
      const [x0, y0] = points[i], [x1, y1] = points[i + 1]
      if (x < Math.min(x0, x1) || x > Math.max(x0, x1)) continue
      top = Math.min(top, x1 === x0 ? Math.min(y0, y1) : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0))
    }
    return top
  }
  it('reads the same line, on its points, at a cliff and where a ridge turns back', () => {
    const east = Array.from({ length: 76 }, (_, i): [number, number] => [i * 5, 40 + 20 * Math.sin(i * 1.7)])
    const cliff: [number, number][] = [[0, 90], [100, 80], [100, 30], [100, 50], [375, 70]]
    const back: [number, number][] = [[0, 60], [200, 35], [120, 75], [375, 50]]
    for (const ridges of [[east, cliff], [cliff, back], [back, east]]) {
      const line = skylineOf(...ridges)
      for (let x = 0; x <= 375; x += 2.5) expect(line(x / 375)).toBe(walked(ridges, (x / 375) * 375))
    }
  })
})
