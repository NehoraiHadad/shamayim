import { describe, expect, it } from 'vitest'
import { gridOf, hereOf } from './useRainOutlook'
import { echoOf } from './radarColour'
import { NO_ECHO } from '../../domain/rainNow'

describe('Universal Blue → dBZ', () => {
  it('reads the published table exactly, rain and snow ramps', () => {
    expect(echoOf(0x00, 0xa3, 0xe0, 0xff)).toEqual({ dbz: 20, snow: false })
    expect(echoOf(0x88, 0xdd, 0xee, 0xff)).toEqual({ dbz: 15, snow: false })
    expect(echoOf(0x92, 0x88, 0x71, 0x64)).toEqual({ dbz: 5, snow: false }) // the grey-tan weak return
    expect(echoOf(0xff, 0xaa, 0x00, 0xff)).toEqual({ dbz: 40, snow: false })
    expect(echoOf(0x7f, 0xbf, 0xff, 0xff)).toEqual({ dbz: 20, snow: true })
  })

  it('treats faint edges as no echo and an off-table colour as the nearest', () => {
    expect(echoOf(0x00, 0xa3, 0xe0, 20)).toBeNull()
    expect(echoOf(0x01, 0xa2, 0xe0, 0xff)?.dbz).toBe(20)
  })
})

describe('pictures to grids', () => {
  it('bands each 2×2 cell by its strongest pixel, ignoring weak returns', () => {
    const dbz = new Int8Array(256 * 256).fill(NO_ECHO)
    dbz[0] = 5; dbz[1] = 20; dbz[256 * 2 + 2] = 35; dbz[256 * 4 + 4] = 10
    const g = gridOf(dbz, 32)
    expect(g.size).toBe(128)
    expect(g.kmPerCell).toBeCloseTo(4.15, 1)
    expect([g.cells[0], g.cells[1 * 128 + 1], g.cells[2 * 128 + 2]]).toEqual([1, 2, 0])
  })

  it('keeps the fine square round the place, pixel 128 at its centre', () => {
    const dbz = new Int8Array(256 * 256).fill(NO_ECHO)
    dbz[128 * 256 + 128] = 22; dbz[98 * 256 + 158] = 30
    const h = hereOf(dbz, 32)
    expect(h.size).toBe(61)
    expect(h.dbz[30 * 61 + 30]).toBe(22)
    expect(h.dbz[0 * 61 + 60]).toBe(30)
    expect(h.kmPerPx).toBeCloseTo(1.04, 2)
  })
})
