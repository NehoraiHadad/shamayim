import { describe, expect, it } from 'vitest'
import { coverageTiles, coverageUrl, coveredAround } from './radarCoverage'

const SHADMOT = { lat: 32.35, lon: 35.55 }

describe('radar coverage round the place', () => {
  it('reads the zoom-7 tile the place lies in', () => {
    expect(coverageTiles(SHADMOT.lat, SHADMOT.lon)).toEqual([{ x: 76, y: 51 }])
    expect(coverageUrl('https://tiles.example', { x: 76, y: 51 })).toBe('https://tiles.example/v2/coverage/0/256/7/76/51/0/0_0.png')
  })

  it('reads two or four tiles when the circle crosses a tile edge', () => {
    // 36.5625° E is the edge between tile columns 76 and 77 at zoom 7.
    expect(coverageTiles(SHADMOT.lat, 36.5625)).toHaveLength(2)
  })

  it('is covered only when every pixel within the radius is clear', () => {
    expect(coveredAround(SHADMOT.lat, SHADMOT.lon, () => 0)).toBe(true)
    expect(coveredAround(SHADMOT.lat, SHADMOT.lon, () => 255)).toBe(false)
  })

  it('a gap within the radius withholds coverage; one beyond it does not', () => {
    // About 1.03 km a pixel here: a gap 10 px east is inside 20 km, one 30 px east is outside it.
    const centre = coverageTiles(SHADMOT.lat, SHADMOT.lon)[0]
    const gx = ((SHADMOT.lon + 180) / 360) * 256 * 128 - centre.x * 256
    const gapAt = (dx: number) => (_: unknown, px: number) => (Math.abs(px - Math.floor(gx + dx)) < 1 ? 255 : 0)
    expect(coveredAround(SHADMOT.lat, SHADMOT.lon, gapAt(10))).toBe(false)
    expect(coveredAround(SHADMOT.lat, SHADMOT.lon, gapAt(30))).toBe(true)
  })

  it('says nothing when a tile could not be read', () => {
    expect(coveredAround(SHADMOT.lat, SHADMOT.lon, () => null)).toBeNull()
  })
})
