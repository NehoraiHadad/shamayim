import { describe, expect, it } from 'vitest'
import { mapForecast } from '../data/openMeteo/mapForecast'
import type { Forecast } from '../domain/types'
import metno from '../test/fixtures/forecast-metno-shape-shadmot-mehola-2026-11-29.json'
import { composeSummary } from './compose'
import { windowFacts } from './facts'
import { rainGear } from './wearRain'

/** The backup answer (MET Norway shape) for the 29 Nov fixture, with or without the IMS city's rain chance. */
function forecast(withChance: boolean): Forecast {
  const body = structuredClone(metno) as unknown as { hourly: Record<string, unknown>; daily: Record<string, unknown> }
  if (!withChance) {
    for (const block of [body.hourly, body.daily]) {
      for (const key of Object.keys(block)) if (key.startsWith('precipitation_probability')) delete block[key]
    }
  }
  const { utcOffsetSeconds: _, ...mapped } = mapForecast(body)
  return { placeId: 'x', ...mapped, air: null, normals: null, fetchedAt: 0, source: 'MET Norway · ECMWF', models: ['ecmwf_ifs025'] }
}

describe('words for a wet day with no rain chance in the data (the backup source far from any IMS city)', () => {
  // 2 Dec 2026: ECMWF rains about 5 mm through the day.
  const now = '2026-12-01T20:00'

  it('does not call the day dry: the model’s own rain stands in as "possible", never as "likely"', () => {
    const summary = composeSummary(forecast(false), now).join(' ')
    expect(summary).toMatch(/ייתכן גשם/)
    expect(summary).not.toMatch(/צפוי גשם/)
  })

  it('keeps the real chance when there is one', () => {
    expect(composeSummary(forecast(true), now).join(' ')).toMatch(/צפוי גשם/)
  })

  it('suggests a light rain jacket, not an umbrella', () => {
    const facts = windowFacts(forecast(false), '2026-12-02T06:00', '2026-12-02T23:59')
    expect(rainGear(facts, false)?.garment).toBe('rainJacket')
  })
})
