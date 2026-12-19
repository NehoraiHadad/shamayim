import { describe, expect, it } from 'vitest'
import { airInput } from '../atmo/airInput'
import { SHADMOT_MEHOLA } from '../config/place'
import { makeForecast } from '../test/makeForecast'
import { next24h } from '../ui/hourly/timeline'
import { conditionOf } from './conditions'
import { ARRIVAL_MARGIN_MIN, DRY_KM, FADE_MIN, FRESH_MIN, radarSaysDry, radarTiming, UNTRACKED_KM, vetoWeight, withObservedRain } from './observedRain'
import type { RadarOutlook } from './outlookNow'
import type { RainNow } from './rainNow'
import type { Forecast, HourPoint } from './types'

/** The forecast as it was, but for the rain map's timing (`radarTiming`), which any outlook carries for the summary. */
function expectUntouched(seen: Forecast, original: Forecast) {
  const { radarTiming: _, ...rest } = seen
  expect(Object.keys(rest).sort()).toEqual(Object.keys(original).sort())
  for (const k of Object.keys(original) as (keyof Forecast)[]) expect(rest[k as keyof typeof rest]).toBe(original[k])
}

const now = '2026-11-29T16:30'
/** 16:30 in Israel (UTC+2). */
const nowMs = Date.UTC(2026, 10, 29, 14, 30)
const minutes = (m: number) => nowMs + m * 60_000

const dry: RadarOutlook = {
  at: minutes(-10), now: 0, arrivesIn: null, lastsFor: null, band: 0, nearest: { km: 40, bearing: 0, band: 1 },
  approach: null, motion: { kmh: 25, heading: 90 }, covered: true,
}

const hour = (time: string, over: Partial<HourPoint> = {}): HourPoint => ({ time, temperature: 18, precipProb: 70,
  precipitation: 0.4, weatherCode: 61, cloudCover: 70, cloudLow: 40, windSpeed: 8, windGusts: 15, humidity: 70,
  snowDepth: 0, ...over })

const forecast: Forecast = {
  ...makeForecast([]),
  current: { time: now, temperature: 18, feelsLike: 18, isDay: true, weatherCode: 61, cloudCover: 70, cloudLow: 40,
    windSpeed: 8, windGusts: 15, windDirection: 330, precipitation: 0.1, snowfall: 0, visibility: null, humidity: 70 },
  hours: ['16:00', '17:00', '18:00', '19:00'].map((t) => hour(`2026-11-29T${t}`)),
  nowcast: ['16:45', '17:00', '17:30', '17:45'].map((t) => ({ time: `2026-11-29T${t}`, precipitation: 0.2 })),
  days: [{ date: '2026-11-29', weatherCode: 61, tempMax: 22, tempMin: 12, precipProbMax: 70, precipSum: 3, windGustsMax: 20,
    sunrise: '2026-11-29T06:20', sunset: '2026-11-29T16:38', lowConfidence: false, confidence: 'high',
    spread: { tempMax: 0, tempMin: 0, precipProb: 0 } }],
}

describe('radarSaysDry', () => {
  it('says dry for a fresh, covering picture with no echo near and none coming', () => {
    expect(radarSaysDry(dry, nowMs)).toBe(true)
    expect(radarSaysDry({ ...dry, nearest: null }, nowMs)).toBe(true)
  })

  it('needs a fresh picture: no older than FRESH_MIN, and not from after a pinned past clock', () => {
    expect(radarSaysDry({ ...dry, at: minutes(-FRESH_MIN) }, nowMs)).toBe(true)
    expect(radarSaysDry({ ...dry, at: minutes(-FRESH_MIN - 1) }, nowMs)).toBe(false)
    expect(radarSaysDry({ ...dry, at: minutes(30) }, nowMs)).toBe(false)
    expect(radarSaysDry(null, nowMs)).toBe(false)
  })

  it('needs radar data all round the place: unknown or missing coverage says nothing', () => {
    expect(radarSaysDry({ ...dry, covered: false }, nowMs)).toBe(false)
    const { covered: _, ...unknown } = dry
    expect(radarSaysDry(unknown, nowMs)).toBe(false)
  })

  it('says nothing with rain over the place, within DRY_KM, or due within the hour', () => {
    expect(radarSaysDry({ ...dry, now: 1 }, nowMs)).toBe(false)
    expect(radarSaysDry({ ...dry, nearest: { km: DRY_KM, bearing: 0, band: 1 } }, nowMs)).toBe(false)
    expect(radarSaysDry({ ...dry, nearest: { km: DRY_KM + 1, bearing: 0, band: 1 } }, nowMs)).toBe(true)
    expect(radarSaysDry({ ...dry, arrivesIn: FADE_MIN }, nowMs)).toBe(false)
    expect(radarSaysDry({ ...dry, arrivesIn: FADE_MIN + 5 }, nowMs)).toBe(true)
  })

  it('with the motion unknown, wants no echo within UNTRACKED_KM', () => {
    const still = { ...dry, motion: null }
    expect(radarSaysDry(still, nowMs)).toBe(false)
    expect(radarSaysDry({ ...still, nearest: { km: UNTRACKED_KM + 1, bearing: 0, band: 2 } }, nowMs)).toBe(true)
    expect(radarSaysDry({ ...still, nearest: null }, nowMs)).toBe(true)
  })
})

describe('vetoWeight', () => {
  it('is full now and fades to nothing an hour ahead', () => {
    expect([vetoWeight(-10), vetoWeight(0), vetoWeight(30), vetoWeight(60), vetoWeight(90)]).toEqual([1, 1, 0.5, 0, 0])
  })
})

describe('withObservedRain', () => {
  const out = withObservedRain(forecast, dry, now, nowMs)
  const at = (f: Forecast, t: string) => f.hours.find((h) => h.time === `2026-11-29T${t}`)!

  it('makes the reading for now dry, on the card and in the strip’s first slot', () => {
    expect(out.current).toMatchObject({ precipitation: 0, weatherCode: 2, cloudCover: 70 })
    const slots = next24h(out, now).filter((s) => s.type === 'hour')
    expect(slots[0].kind).toBe('partly')
  })

  it('takes the rain off the hour under way, leaves the hour after an hour ahead and past hours alone', () => {
    // 17:00 is the hour 16–17: the rest of it is under the full veto.
    expect(at(out, '17:00')).toMatchObject({ precipitation: 0, precipProb: 0, weatherCode: 2 })
    expect(at(out, '18:00')).toBe(at(forecast, '18:00'))
    expect(at(out, '16:00')).toBe(at(forecast, '16:00'))
  })

  it('fades: half an hour into the veto an hour keeps half its rain', () => {
    const early = withObservedRain(forecast, { ...dry, at: minutes(-40) }, '2026-11-29T16:00', minutes(-30))
    // 17:00 seen from 16:00: the middle of the hour still to come is 30 min ahead.
    expect(at(early, '17:00')).toMatchObject({ precipitation: 0.2, precipProb: 35, weatherCode: 2 })
    expect(at(early, '18:00')).toBe(at(forecast, '18:00'))
  })

  it('takes the 15-minute rain off by the same fade, and the earlier forecast still easing out too', () => {
    expect(out.nowcast!.map((p) => p.precipitation)).toEqual([0.03, 0.08, 0.18, 0.2])
    const refreshed = withObservedRain({ ...forecast, previous: { forecast, receivedAt: nowMs } }, dry, now, nowMs)
    expect(refreshed.previous!.forecast.current.precipitation).toBe(0)
  })

  it('leaves cloud as it was', () => {
    for (const h of out.hours) expect(h.cloudCover).toBe(70)
    expect(out.current.cloudCover).toBe(70)
  })

  it('leaves drizzle under an overcast low deck to the model: the radar beam can miss it', () => {
    const deck = withObservedRain({ ...forecast, current: { ...forecast.current, weatherCode: 53, cloudLow: 85 } }, dry, now, nowMs)
    expect(deck.current.weatherCode).toBe(53)
  })

  it('is the same forecast when the radar says neither dry nor rain over the place', () => {
    // Rain close by but not over the place; rain over it is `observedRain.replay.test.ts`'s.
    expectUntouched(withObservedRain(forecast, { ...dry, nearest: { km: DRY_KM, bearing: 0, band: 2 } }, now, nowMs), forecast)
    expectUntouched(withObservedRain(forecast, { ...dry, now: 1, at: minutes(-FRESH_MIN - 1) }, now, nowMs), forecast)
    expect(withObservedRain(forecast, null, now, nowMs)).toBe(forecast)
  })

  it('the scene draws no rain now and reads the minute as dry', () => {
    const before = airInput(forecast, now, SHADMOT_MEHOLA, null)
    const shown = airInput(out, now, SHADMOT_MEHOLA, null)
    expect(before.rainMmH).toBeGreaterThan(0)
    expect(shown.rainMmH).toBe(0)
    expect(conditionOf(shown.weatherCode, shown.cloudCover)).not.toMatch(/drizzle|rain/)
  })
})

describe('radarTiming dry window', () => {
  const dryNow: RainNow = { kind: 'dry' }
  it('ends ARRIVAL_MARGIN_MIN before the coming rain, as rain often comes early', () => {
    const coming: RadarOutlook = { ...dry, arrivesIn: 50 }
    expect(radarTiming(coming, dryNow, now, nowMs).dryFor).toBe(50 - ARRIVAL_MARGIN_MIN)
    expect(radarTiming({ ...dry, arrivesIn: 15 }, dryNow, now, nowMs).dryFor).toBe(0)
  })
  it('keeps the full FADE_MIN when no rain is near', () => {
    expect(radarTiming(dry, dryNow, now, nowMs).dryFor).toBe(FADE_MIN)
  })
})
