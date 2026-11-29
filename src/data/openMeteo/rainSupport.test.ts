import { describe, expect, it } from 'vitest'
import { conditionOf } from '../../domain/conditions'
import haifa from '../../test/fixtures/forecast-haifa-2026-03-15.json'
import shadmot from '../../test/fixtures/forecast-shadmot-mehola-2026-11-29.json'
import { mapForecast } from './mapForecast'

// Recorded Open-Meteo answer for Shadmot Mehola, 29 Nov 2026 14:37 local: one model gave drizzle codes at 46–98 %
// probability all day under its own 9–42 % cover; the other had a dry code under 42–79 %. Nothing fell.
describe('a wet code needs its own model to have cloud to rain from', () => {
  const f = mapForecast(shadmot)
  const day = f.hours.filter((h) => h.time >= '2026-11-29T06:00' && h.time <= '2026-11-29T17:00')

  it('29 Nov: no daytime hour is drizzle any more', () => {
    expect(day).toHaveLength(12)
    for (const h of day) expect(h.weatherCode, h.time).toBeLessThan(51)
    expect(conditionOf(day.at(-1)!.weatherCode, day.at(-1)!.cloudCover)).not.toBe('drizzle')
  })

  it('29 Nov: the precipitation numbers themselves are left as the models gave them', () => {
    expect(day.some((h) => h.precipitation > 0)).toBe(true)
  })

  it('29 Nov: the night hours under that model’s own thick cloud keep their drizzle, and so does the day', () => {
    // 03:00 and 04:00: 69 % and 55 % of its own cover, so the drizzle code stands; the day is wet from those hours.
    expect(f.hours.find((h) => h.time === '2026-11-29T03:00')!.weatherCode).toBe(51)
    expect(f.days.find((d) => d.date === '2026-11-29')!.weatherCode).toBe(51)
  })

  it('a day none of whose hours could rain is not wet from that model', () => {
    const hourly = shadmot.hourly as Record<string, unknown[]>
    const cover = hourly.cloud_cover_ecmwf_ifs025.map((c, i) =>
      String(hourly.time[i]).startsWith('2026-11-29') ? Math.min(Number(c), 30) : c)
    const thin = mapForecast({ ...shadmot, hourly: { ...shadmot.hourly, cloud_cover_ecmwf_ifs025: cover } })
    expect(thin.days.find((d) => d.date === '2026-11-29')!.weatherCode).toBeLessThan(51)
  })

  it('real rain stays rain (Haifa, 15 Mar 2026)', () => {
    const rainy = mapForecast(haifa)
    const at = (t: string) => rainy.hours.find((h) => h.time === t)!.weatherCode
    // Rates of 0.5–2.1 mm/h under full cover, showers and thunder.
    expect(at('2026-03-14T02:00')).toBeGreaterThanOrEqual(51)
    expect(at('2026-03-15T10:00')).toBe(95)
    expect(at('2026-03-14T14:00')).toBeGreaterThanOrEqual(51)
    // One model's 2.2 mm/h under its own 21 % cover is more than drizzle: its code keeps the hour wet.
    expect(at('2026-03-14T13:00')).toBe(61)
    expect(rainy.days.map((d) => d.weatherCode).filter((c) => c >= 51)).toHaveLength(7)
  })
})
