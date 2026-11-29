import { describe, expect, it } from 'vitest'
import { CTH_RAMP, heightOf } from '../src/cthRamp'
import { decodePng } from '../src/png'
import { legendRamp, rampSource } from './cthLegend'
import { fixture } from './fixtures'

describe('CTH_RAMP', () => {
  it('is what the recorded legend gives (on a difference, the diff shows the new table to paste)', async () => {
    const derived = legendRamp(await decodePng(fixture('cth-legend.png')))
    expect(rampSource(CTH_RAMP)).toBe(rampSource(derived))
  })

  it('runs from 320 m to 16000 m, rising', () => {
    const metres = CTH_RAMP.map((s) => s[3])
    expect(metres[0]).toBeGreaterThanOrEqual(320)
    expect(metres[0]).toBeLessThan(450)
    expect(metres.at(-1)).toBeGreaterThan(15900)
    expect(metres.every((m, i) => i === 0 || m > metres[i - 1])).toBe(true)
  })
})

describe('heightOf', () => {
  it('reads the colours of the 29 Nov 2026 images', () => {
    // Shadmot Mehola's cloud was 2–3.5 km high, the band to the north 4–7 km (plan sky-now.md).
    expect(heightOf(1, 0, 1)).toBeLessThan(450)
    expect(Math.abs(heightOf(103, 47, 0)! - 1300)).toBeLessThan(150)
    expect(heightOf(199, 0, 120)).toBeLessThan(2500)
    expect(heightOf(192, 0, 192)).toBeGreaterThan(2500)
    expect(Math.abs(heightOf(0, 82, 255)! - 4700)).toBeLessThan(150)
    expect(heightOf(0, 242, 214)).toBeGreaterThan(6000)
    expect(Math.abs(heightOf(255, 232, 0)! - 10400)).toBeLessThan(150)
    expect(heightOf(206, 206, 206)).toBeGreaterThan(14000)
  })

  it('gives no height to a colour off the ramp', () => {
    expect(heightOf(128, 128, 255)).toBeNull()
    expect(heightOf(255, 255, 255)).toBeGreaterThan(15500)
  })
})
