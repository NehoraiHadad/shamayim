import { describe, expect, it } from 'vitest'
import { parseGround } from './ground'

describe('parseGround', () => {
  it('keeps well-formed gauges and drops the rest', () => {
    const body = { stations: [
      { id: 366, km: 10.5, observedAt: 1, rain: [0, null, 0.2, 9], rh: 69, td: 15 },
      { id: 1, km: 'far', observedAt: 1, rain: [] },
      { id: 2, km: 3, observedAt: 2, rain: [0], rh: null },
    ] }
    expect(parseGround(body)).toEqual([
      { km: 10.5, observedAt: 1, rain: [0, null, 0.2], rh: 69 },
      { km: 3, observedAt: 2, rain: [0], rh: null },
    ])
    expect(parseGround(null)).toEqual([])
  })
})
