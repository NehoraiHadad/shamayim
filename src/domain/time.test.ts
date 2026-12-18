import { describe, expect, it } from 'vitest'
import { epochOfLocal, zoneOffsets } from './time'

describe('each stamp\'s own UTC offset', () => {
  const jerusalem = zoneOffsets('Asia/Jerusalem', 10800)

  it('changes at the autumn and spring changes, whatever offset the forecast was read at', () => {
    expect(jerusalem('2026-10-24T12:00')).toBe(10800)
    expect(jerusalem('2026-10-26T14:00')).toBe(7200)
    expect(jerusalem('2026-03-27T01:00')).toBe(7200)
    expect(jerusalem('2026-03-27T03:00')).toBe(10800)
    expect(zoneOffsets('Asia/Jerusalem', 7200)('2026-07-15T12:00')).toBe(10800)
  })

  it('falls back to the response\'s offset without a known zone', () => {
    expect(zoneOffsets(null, 7200)('2026-07-15T12:00')).toBe(7200)
    expect(zoneOffsets('Not/AZone', 7200)('2026-07-15T12:00')).toBe(7200)
  })

  it('turns a stamp into its instant', () => {
    expect(epochOfLocal('2026-10-26T14:00', jerusalem)).toBe(Date.UTC(2026, 9, 26, 12, 0))
    expect(epochOfLocal('2026-10-24T14:00', jerusalem)).toBe(Date.UTC(2026, 9, 24, 11, 0))
  })
})
