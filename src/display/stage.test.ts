import { expect, it } from 'vitest'
import { stageFor } from './stage'

it.each([[1920, 1080, 1], [3840, 2160, 2], [1024, 768, 2], [768, 1024, 2], [390, 844, 3], [320, 180, 1]])(
  'fills %i × %i at %ix, within the pixel budget', (w, h, dpr) => {
    const s = stageFor(w, h, dpr)
    expect(s.width * s.scale).toBeGreaterThanOrEqual(w)
    expect(s.height * s.scale).toBeGreaterThanOrEqual(h)
    expect(s.width).toBeGreaterThanOrEqual(360)
    expect(s.width * s.height * s.dpr ** 2).toBeLessThanOrEqual(2560 * 1440 * 1.02)
  })
