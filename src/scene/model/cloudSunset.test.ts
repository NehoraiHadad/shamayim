import { describe, expect, it } from 'vitest'
import { shadowDip, sunsetLit } from './cloudLight'

describe("clouds in Earth's shadow after sunset", () => {
  it('drops each height into the shadow in turn: low cumulus first, cirrus last', () => {
    expect(shadowDip(1.5)).toBeLessThan(shadowDip(4))
    expect(shadowDip(4)).toBeLessThan(shadowDip(9))
    expect(shadowDip(1.2)).toBeGreaterThan(1)
    expect(shadowDip(1.2)).toBeLessThan(2)
    expect(shadowDip(4.5)).toBeGreaterThan(2.5)
    expect(shadowDip(9)).toBeGreaterThan(4)
  })

  it('lights a point fully while the sun is up and none once the shadow has passed it', () => {
    expect(sunsetLit(5, 0.5)).toBe(1)
    expect(sunsetLit(-0.3, 1.5)).toBe(1)
    expect(sunsetLit(-2, 0.8)).toBe(0)
    expect(sunsetLit(-2, 4.4)).toBe(1)
    expect(sunsetLit(-6, 10)).toBe(0)
    for (let alt = 0; alt > -8; alt -= 0.25) expect(sunsetLit(alt - 0.25, 4)).toBeLessThanOrEqual(sunsetLit(alt, 4))
  })
})
