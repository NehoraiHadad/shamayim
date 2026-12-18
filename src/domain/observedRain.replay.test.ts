import { describe, expect, it } from 'vitest'
import { airInput } from '../atmo/airInput'
import type { Place } from '../config/place'
import { parseRain, syntheticOutlook } from '../data/overhead/syntheticRain'
import { composeSummary } from '../text/compose'
import { pickTheme } from '../theme/pickTheme'
import { next24h, type HourSlot } from '../ui/hourly/timeline'
import { rainOf } from '../world/rain'
import { conditionOf } from './conditions'
import { withObservedCloud, type CloudObservation } from './observedCloud'
import { withObservedRain } from './observedRain'
import { rainNow } from './rainNow'
import { rainVerdict } from './rainVerdict'
import type { RadarOutlook } from './outlookNow'
import type { CurrentWeather, Forecast, HourPoint } from './types'

/** The forecast as it was, but for the rain map's timing (`radarTiming`), which any outlook carries for the summary. */
function expectUntouched(seen: Forecast, original: Forecast) {
  const { radarTiming: _, ...rest } = seen
  expect(Object.keys(rest).sort()).toEqual(Object.keys(original).sort())
  for (const k of Object.keys(original) as (keyof Forecast)[]) expect(rest[k as keyof typeof rest]).toBe(original[k])
}

/*
 * Jerusalem, 2 Dec 2026 (docs/plans/rain-now.md): the gauges had ≈21 mm between 08 and 09, 8.3 mm in the ten minutes
 * to 08:20, and ≈1.5 mm between 09 and 10. The models spread it into drizzle every hour (ICON 0.7 / 0.8 mm, ECMWF
 * 0.27 mm at 92–94 %). The forecast below is that shape, built by hand from the plan's table; the radar is the
 * synthetic one `?rain=` draws (`here`: heavy rain over the place; `none`: no echo anywhere).
 */
const JERUSALEM: Place = { id: 'jerusalem', nameHe: 'ירושלים', regionHe: '', lat: 31.778, lon: 35.235,
  timezone: 'Asia/Jerusalem', elevation: 800 }
const DATE = '2026-12-02'
/** Local wall clock → epoch ms (Israel is UTC+2 in December). */
const ms = (hhmm: string) => Date.parse(`${DATE}T${hhmm}:00+02:00`)

const MODEL_MM: Record<number, number> = { 8: 0.4, 9: 0.5, 10: 0.55 }
const hour = (h: number): HourPoint => ({ time: `${DATE}T${String(h).padStart(2, '0')}:00`, temperature: 9,
  precipProb: h >= 7 ? 92 : 40, rainChance: h >= 7 ? 80 : 30, precipitation: MODEL_MM[h] ?? (h >= 7 ? 0.3 : 0),
  weatherCode: h >= 7 ? 51 : 3, cloudCover: 90, cloudLow: 60, cloudMid: 50, cloudHigh: 20, thickCloud: 75,
  windSpeed: 15, windGusts: 30, humidity: 92, snowDepth: 0 })

const reading = (time: string, over: Partial<CurrentWeather> = {}): CurrentWeather => ({ time, temperature: 9,
  feelsLike: 7, isDay: true, weatherCode: 51, cloudCover: 90, thickCloud: 75, cloudLow: 60, cloudMid: 50, cloudHigh: 20,
  windSpeed: 15, windGusts: 30, windDirection: 260, precipitation: 0.1, snowfall: 0, visibility: null, humidity: 92, ...over })

const model = (time: string, over: Partial<CurrentWeather> = {}): Forecast => ({
  placeId: JERUSALEM.id, elevation: 800, current: reading(time, over),
  hours: Array.from({ length: 24 }, (_, h) => hour(h)),
  days: [{ date: DATE, weatherCode: 61, tempMax: 11, tempMin: 7, precipProbMax: 100, precipSum: 8, windGustsMax: 40,
    sunrise: `${DATE}T06:25`, sunset: `${DATE}T16:36`, lowConfidence: false, confidence: 'high',
    spread: { tempMax: 0, tempMin: 0, precipProb: 0 } }],
  air: null, nowcast: null, normals: null, fetchedAt: ms('08:00'), source: 'test', models: ['icon', 'ecmwf'],
})

/** The satellite saw the sky round the place thin (a gap between showers), as the cloud mask can. */
const thinSky: CloudObservation = { cover: 10, at: `${DATE}T08:10` }

const nowSlot = (f: Forecast, now: string) =>
  next24h(f, now).find((s): s is HourSlot => s.type === 'hour' && s.isNow)!

describe('replay: Jerusalem, 2 Dec 2026 08:20, heavy rain on the radar', () => {
  const now = `${DATE}T08:20`
  const nowMs = ms('08:20')
  const radar = syntheticOutlook(parseRain('here'), JERUSALEM.lat, nowMs)
  const raw = model(`${DATE}T08:15`)
  const wet = withObservedRain(raw, radar, now, nowMs)
  const card = withObservedCloud(wet, thinSky, now, nowMs)

  it('the radar picture is fresh, covering and heavy over the place', () => {
    expect(radar.now).toBe(3)
    expect(nowMs - radar.at).toBeLessThanOrEqual(20 * 60_000)
    expect(rainNow(radar, null, 92, nowMs)).toEqual({ kind: 'rain', band: 3, by: 'radar' })
  })

  it('hero, theme and the strip’s "now" slot show heavy rain, not the models’ drizzle', () => {
    expect(conditionOf(raw.current.weatherCode, raw.current.cloudCover)).toBe('drizzle')
    expect(card.current.weatherCode).toBe(65)
    expect(conditionOf(card.current.weatherCode, card.current.cloudCover)).toBe('rain')
    expect(nowSlot(card, now).kind).toBe('rain')
    expect(pickTheme(card, card.days[0], now)).toBe('rain')
  })

  it('the sentence says it is raining hard now, and that the radar says so', () => {
    // With the rain map's end time, in the map's words.
    expect(composeSummary(card, now)[0]).toBe('יורד עכשיו גשם חזק, צפוי להיפסק בעוד כשעה.')
    expect(rainVerdict({ kind: 'ok' }, radar, () => '09:20', null, rainNow(radar, null, 92, nowMs)).detail)
      .toBe('צפוי להיפסק בעוד כשעה, בסביבות 09:20.')
    // Any amount it quotes is the models' own (the radar gives no millimetres): with the radar's stop, the rows after it.
    const amounts = (f: Forecast) => composeSummary(f, now).join(' ').match(/[\d.]+⁩? מ״מ/g)
    expect(amounts(raw)).toEqual(['5 מ״מ'])
    expect(amounts(card)).toEqual(['4 מ״מ'])
    expect(composeSummary(card, now)[1]).toBe('צפוי גשם שוב בהמשך הבוקר, כ־4 מ״מ.')
  })

  it('the scene rains at the heavy rate now, from a deck the thin satellite cover does not take away', () => {
    const shown = airInput(wet, now, JERUSALEM, null, null, { observedCloud: thinSky, arrivalMs: nowMs })
    expect(shown.weatherCode).toBe(65)
    expect(rainOf(shown)).toBeCloseTo(10, 5)
    expect(shown.covers.low).toBeGreaterThanOrEqual(0.8)
    expect(shown.cloudCover).toBeGreaterThanOrEqual(80)
    // The card's cover too: the satellite correction may not thin it below the deck.
    expect(card.current.cloudCover).toBeGreaterThanOrEqual(80)
    // Without the radar the scene draws the models' drizzle.
    expect(rainOf(airInput(raw, now, JERUSALEM, null, null, { observedCloud: thinSky, arrivalMs: nowMs }))).toBeLessThan(1)
  })

  it('fades into the models by an hour ahead', () => {
    const at = (f: Forecast, h: string) => f.hours.find((x) => x.time === `${DATE}T${h}`)!
    // 09:00 is the hour under way (the rest of it 40 min, its middle 10 min ahead): almost all the radar's.
    // Its millimetres stay the models': the radar gives none.
    expect(at(wet, '09:00')).toMatchObject({ weatherCode: 65, rainChance: 97, precipitation: 0.5 })
    // 10:00 (its middle 70 min ahead) is the models' again, and so is every hour after.
    expect(at(wet, '10:00')).toBe(at(raw, '10:00'))
    expect(at(wet, '11:00')).toBe(at(raw, '11:00'))
    // Seen from 07:50 instead, 09:00's middle is 40 min ahead: a third of the way, the models' code kept.
    const early = withObservedRain(raw, { ...radar, at: ms('07:40') }, `${DATE}T07:50`, ms('07:50'))
    expect(at(early, '09:00')).toMatchObject({ weatherCode: 51, rainChance: 87 })
    expect(at(wet, '08:00')).toBe(at(raw, '08:00'))
    const later = airInput(wet, now, JERUSALEM, `${DATE}T09:30`, null, { arrivalMs: nowMs })
    expect(rainOf(later)).toBe(rainOf(airInput(raw, now, JERUSALEM, `${DATE}T09:30`, null, { arrivalMs: nowMs })))
  })
})

describe('replay: Jerusalem, 2 Dec 2026 09:40, no echo anywhere', () => {
  const now = `${DATE}T09:40`
  const nowMs = ms('09:40')
  const radar: RadarOutlook = syntheticOutlook(parseRain('none'), JERUSALEM.lat, nowMs)
  const raw = model(`${DATE}T09:30`)
  const dry = withObservedRain(raw, radar, now, nowMs)

  it('hero, strip slot, sentence and scene are all dry', () => {
    expect(conditionOf(raw.current.weatherCode, raw.current.cloudCover)).toBe('drizzle')
    expect(conditionOf(dry.current.weatherCode, dry.current.cloudCover)).toBe('cloudy')
    expect(nowSlot(dry, now).kind).toBe('cloudy')
    expect(composeSummary(dry, now).join(' ')).not.toMatch(/יורד עכשיו/)
    expect(rainOf(airInput(dry, now, JERUSALEM, null, null, { arrivalMs: nowMs }))).toBe(0)
    expect(dry.radarRain).toBeUndefined()
  })
})

describe('what the radar does not add', () => {
  const now = `${DATE}T08:20`
  const nowMs = ms('08:20')
  const heavy = syntheticOutlook(parseRain('here'), JERUSALEM.lat, nowMs)
  const raw = model(`${DATE}T08:15`)
  const dryModel = model(`${DATE}T08:15`, { weatherCode: 3, precipitation: 0 })
  dryModel.hours = dryModel.hours.map((h) => ({ ...h, weatherCode: 3, precipitation: 0 }))
  // Without its grid, the outlook's `now` alone says what is over the place (domain/rainNow.ts, `gridNear`).
  const light: RadarOutlook = { ...heavy, grid: undefined, now: 1, band: 1, before: 0 }
  const dryAir = (f: Forecast): Forecast => ({ ...f, current: { ...f.current, humidity: 55 } })

  it('stale radar leaves the forecast untouched', () => {
    expectUntouched(withObservedRain(raw, { ...heavy, at: nowMs - 30 * 60_000 }, now, nowMs), raw)
  })

  it('radar of unknown coverage leaves the forecast untouched', () => {
    const { covered: _, ...unknown } = heavy
    expectUntouched(withObservedRain(raw, unknown, now, nowMs), raw)
    expectUntouched(withObservedRain(raw, { ...heavy, covered: false }, now, nowMs), raw)
  })

  it('a light echo in dry air adds no rain, and dries the reading: it evaporates on the way down', () => {
    const aloft = withObservedRain(dryAir(raw), light, now, nowMs)
    expect(aloft.current).toMatchObject({ weatherCode: 3, precipitation: 0 })
    expect(aloft.radarRain).toBeUndefined()
    // The hours stay the models': the air may yet moisten.
    expect(aloft.hours).toBe(dryAir(raw).hours)
    expect(withObservedRain(dryAir(dryModel), light, now, nowMs).current.weatherCode).toBe(3)
  })

  it('a light echo counts in humid air, or where a gauge caught rain', () => {
    expect(withObservedRain(raw, light, now, nowMs).current).toMatchObject({ weatherCode: 61, precipitation: 0.13 })
    const humid = withObservedRain(dryModel, light, now, nowMs)
    expect(humid.current.weatherCode).toBe(61)
    expect(composeSummary(humid, now)[0]).toBe('יורד עכשיו גשם קל, צפוי להיפסק בעוד כשעה.')
    const caught = rainNow(light, [{ km: 4, observedAt: nowMs - 25 * 60_000, rain: [0.1, 0, 0], rh: 55 }], 55, nowMs)
    expect(withObservedRain(dryAir(dryModel), light, now, nowMs, caught).current.weatherCode).toBe(61)
  })

  it('keeps a thunder code: radar strength is not lightning', () => {
    const storm = withObservedRain(model(`${DATE}T08:15`, { weatherCode: 95 }), heavy, now, nowMs)
    expect(storm.current.weatherCode).toBe(95)
  })

  it('near 0 °C what the radar sees is snow', () => {
    const cold = withObservedRain(model(`${DATE}T08:15`, { temperature: 1 }), { ...heavy, grid: undefined, now: 2 }, now, nowMs)
    expect(cold.current.weatherCode).toBe(73)
    expect(cold.current.snowfall).toBeGreaterThan(0)
    expect(composeSummary(cold, now)[0]).toBe('יורד עכשיו שלג, צפוי להיפסק בעוד כשעה.')
    const shown = airInput(cold, now, JERUSALEM, null, null, { arrivalMs: nowMs })
    expect(rainOf(shown)).toBe(0)
    expect(shown.fallingSnow).toBeGreaterThan(0)
  })

  it('the earlier forecast still easing out rains too', () => {
    const refreshed = withObservedRain({ ...raw, previous: { forecast: raw, receivedAt: nowMs } }, heavy, now, nowMs)
    expect(refreshed.previous!.forecast.current.weatherCode).toBe(65)
  })
})
