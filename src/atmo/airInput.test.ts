import { afterEach, describe, expect, it, vi } from 'vitest'
import { utcOf } from '../astro/utc'
import { addMinutes } from '../domain/minutes'
import { rollForward } from '../domain/now'
import { makeForecast, TODAY } from '../test/makeForecast'
import { airInput, sunElevation } from './airInput'
import * as weatherTimeline from './weatherAt'

const SITE = { lat: 32.33, lon: 35.53, timezone: 'Asia/Jerusalem' }
// 14:00 dry and clear, 15:00 a downpour under full cloud: a moved time between them blends the two.
const forecast = makeForecast([{ max: 30, min: 20 }, {
  max: 30, min: 20,
  hour: (h) => (h === 15 ? { precipitation: 6, cloudCover: 100, weatherCode: 63, windSpeed: 40 } : {}),
}, { max: 30, min: 20 }])

describe('airInput at a moved minute', () => {
  it('interpolates the hourly fields between the hour and the next', () => {
    const at = airInput(forecast, `${TODAY}T09:00`, SITE, `${TODAY}T14:30`)
    expect(at.preview).toBe(true)
    // The hour's sum is centred 30 minutes before its stamp.
    expect(at.precipitation).toBeCloseTo(6)
    expect(at.cloudCover).toBeCloseTo(52.5)
    expect(at.windSpeed).toBeCloseTo(24)
    expect(at.localHour).toBeCloseTo(14.5)
  })
  it('takes the weather code from the nearer hour', () => {
    expect(airInput(forecast, `${TODAY}T09:00`, SITE, `${TODAY}T14:20`).weatherCode).toBe(0)
    expect(airInput(forecast, `${TODAY}T09:00`, SITE, `${TODAY}T14:40`).weatherCode).toBe(63)
  })
  it('is the live input when no time is moved', () => {
    expect(airInput(forecast, `${TODAY}T09:00`, SITE, null).preview).toBe(false)
  })
  it('ages the real reading on both timelines after rolling the display into a new hour', () => {
    const observedAt = `${TODAY}T13:55`
    const at = `${TODAY}T14:05`
    const draft = {
      ...forecast,
      hours: forecast.hours.map((hour) => ({ ...hour, windDirection: 350, visibility: 30_000 })),
      current: { ...forecast.current, time: observedAt, windDirection: 10, visibility: 10_000, snowfall: 0.5 },
      fetchedAt: utcOf(observedAt, SITE.timezone).getTime(),
    }
    const rolled = rollForward(draft, at)
    expect(rolled.current.time).toBe(at)
    expect(rolled.observation).toBe(draft.current)
    expect(airInput(rolled, at, SITE, at)).toEqual({ ...airInput(draft, at, SITE, null), live: false, preview: true })
    expect(airInput(rolled, at, SITE, null)).toMatchObject({ windDirection: 10, visibilityKm: 10, snowfall: 2 })
    const fading = airInput(rolled, `${TODAY}T14:25`, SITE, null)
    expect(fading).toMatchObject({ windDirection: 0, visibilityKm: 20, snowfall: 1 })
    const expired = airInput(rolled, `${TODAY}T14:40`, SITE, null)
    expect(expired).toMatchObject({ windDirection: 350, visibilityKm: 30, snowfall: 0 })
  })
  it.each([[73, 4], [61, 2]])('keeps snow hourly as the current reading ages (code %s, %s °C)', (weatherCode, temperature) => {
    const time = TODAY + 'T13:00'
    const snowy = {
      ...forecast,
      current: { ...forecast.current, time, temperature: 1, weatherCode: 73, precipitation: 0.25, snowfall: 0.1 },
      hours: forecast.hours.map((hour) => ({ ...hour, temperature, weatherCode, precipitation: 2 })),
    }
    for (let minute = 0; minute <= 60; minute++) {
      const now = addMinutes(time, minute)
      const shown = airInput(rollForward(snowy, now), now, SITE, null)
      expect(shown.rainMmH).toBe(0)
      expect(shown.snowfall).toBeGreaterThan(0)
    }
    expect(airInput(snowy, TODAY + 'T14:00', SITE, null).snowfall).toBeCloseTo(1.4)
  })

  it('blends effects of weather codes and keeps warm rain showers liquid', () => {
    const dryStormSnow = makeForecast([{ max: 10, min: 10 }, {
      max: 10, min: 10,
      hour: (h) => ({ weatherCode: [95, 73, 80][h - 14] ?? 0, precipitation: h === 16 ? 1 : 0 }),
    }, { max: 10, min: 10 }])
    const sample = (minute: string) => airInput(dryStormSnow, TODAY + 'T08:00', SITE, TODAY + 'T' + minute)
    expect(sample('14:29')).toMatchObject({ weatherCode: 95 })
    expect(sample('14:31')).toMatchObject({ weatherCode: 73 })
    expect(sample('14:00')).toMatchObject({ thunderWeight: 0.5, fallingSnow: 0.275, rainMmH: 0.1, snowCloudRate: 0.05 })
    expect(sample('14:00').fieldWeather).toMatchObject({ convectiveStorm: 0.5, steadyRain: 0.5, fallMs: 1.25 })
    expect(sample('14:30')).toMatchObject({ fallingSnow: 0.55, rainMmH: 0, snowCloudRate: 0.1 })
    expect(sample('15:00')).toMatchObject({ fallingSnow: 0.275, rainMmH: 0.5, showerWeight: 0.5 })
    expect(sample('15:00').fieldWeather).toMatchObject({ convectiveShower: 0.5, steadyRain: 0.5, fallMs: 2.5 })
    expect(sample('15:30')).toMatchObject({ fallingSnow: 0, rainMmH: 1, showerWeight: 1 })
  })

  it('uses the available humidity and PM10 from either side of an interpolation', () => {
    const patchy = {
      ...forecast,
      hours: forecast.hours.map((hour) => ({ ...hour, humidity: hour.time === TODAY + 'T15:00' ? 80 : null })),
      air: [{ time: TODAY + 'T14:00', pm10: 64, dust: null, uv: null }],
    }
    const sample = (at: string) => airInput(patchy, TODAY + 'T08:00', SITE, TODAY + 'T' + at)
    expect(sample('14:01')).toMatchObject({ humidity: 80, pm10: 64 })
    expect(sample('14:59')).toMatchObject({ humidity: 80, pm10: 64 })
  })

  it('draws a forced rate over the forecast’s dry hours and thin sky, and a forced code’s rain at its rate', () => {
    const dry = makeForecast([{ max: 20, min: 12 }, { max: 20, min: 12, hour: () => ({ cloudCover: 10, thickCloud: 5 }) },
      { max: 20, min: 12 }])
    const at = `${TODAY}T11:20`
    expect(airInput(dry, at, SITE, at).rainMmH).toBe(0)
    expect(airInput(dry, at, SITE, at, { precipitation: 12 }).rainMmH).toBeCloseTo(12)
    expect(airInput(dry, at, SITE, at, { precipitation: 0.3 }).rainMmH).toBeCloseTo(0.3)
    expect(airInput(dry, at, SITE, at, { precipitation: 4, weatherCode: 63, thickCloud: 90 }).rainMmH).toBeCloseTo(4)
    expect(airInput(dry, at, SITE, at, { precipitation: 0, weatherCode: 51 }).rainMmH).toBeCloseTo(0.2)
  })
})

describe('airInput satellite cover', () => {
  const now = `${TODAY}T15:17`
  const at = `${TODAY}T15:15`
  const receivedAt = utcOf(now, SITE.timezone).getTime() - 5 * 60_000
  const previous = { at: `${TODAY}T14:30`, cover: 40 }
  const latest = { at: `${TODAY}T15:00`, cover: 70, receivedAt }
  afterEach(() => vi.restoreAllMocks())

  it('calibrates the previous and latest observations against their own model minutes', () => {
    const sample = vi.spyOn(weatherTimeline, 'weatherAt')
    const shown = airInput(forecast, now, SITE, at, null, { observedCloud: { ...latest, previous } })
    expect(shown.cloudCover).toBeCloseTo(76.25 + ((40 - 52.5) * 105 / 110 + (70 - 100)) / 2)
    expect(sample.mock.calls.map(([, minute]) => minute)).toEqual([at, previous.at, latest.at])
  })

  it('reuses the viewed model and samples a repeated observation minute only once per call', () => {
    const sample = vi.spyOn(weatherTimeline, 'weatherAt')
    airInput(forecast, now, SITE, at, null, { observedCloud: { ...latest, previous: { ...previous, at: latest.at } } })
    expect(sample.mock.calls.map(([, minute]) => minute)).toEqual([at, latest.at])
    sample.mockClear()
    airInput(forecast, now, SITE, at, null, { observedCloud: { ...latest, at } })
    expect(sample.mock.calls.map(([, minute]) => minute)).toEqual([at])
  })

  it('samples no extra weather for observations that are too new or too old for the viewed minute', () => {
    const sample = vi.spyOn(weatherTimeline, 'weatherAt')
    const observedCloud = { ...latest, at: addMinutes(at, 1), previous: { ...previous, at: addMinutes(at, -150) } }
    expect(airInput(forecast, now, SITE, at, null, { observedCloud }).cloudCover).toBeCloseTo(76.25)
    expect(sample.mock.calls.map(([, minute]) => minute)).toEqual([at])
  })

  it('clears every drawn layer when a satellite correction clears an overlapping model sky', () => {
    const layers = { cloudCover: 40, thickCloud: 40, cloudLow: 40, cloudMid: 0, cloudHigh: 80 }
    const layered = {
      ...forecast,
      current: { ...forecast.current, ...layers, time: at },
      hours: forecast.hours.map((hour) => ({ ...hour, ...layers })),
    }
    const model = airInput(layered, now, SITE, at)
    expect(model.covers.low).toBeCloseTo(0.4)
    expect(model.covers.high).toBeGreaterThan(0.2)
    const clear = airInput(layered, now, SITE, at, null, { observedCloud: { at, cover: 0 } })
    expect(clear.cloudCover).toBe(0)
    expect(Object.values(clear.covers).every((cover) => cover === 0)).toBe(true)
  })
})

describe('sunElevation', () => {
  it('is the true altitude: high at a July noon, deep twilight before dawn, floored at full night', () => {
    expect(sunElevation(`${TODAY}T12:40`, SITE)).toBeGreaterThan(75)
    const dawn = sunElevation(`${TODAY}T05:20`, SITE)
    expect(dawn).toBeLessThan(0)
    expect(dawn).toBeGreaterThan(-8)
    expect(sunElevation(`${TODAY}T00:30`, SITE)).toBe(-18)
  })
})

describe('airInput with the observed map', () => {
  const N = 64
  const at = `${TODAY}T10:00`
  const layered = {
    ...forecast,
    current: { ...forecast.current, cloudCover: 60, cloudLow: 60, cloudMid: 0, cloudHigh: 0, time: at },
    hours: forecast.hours.map((hour) => ({ ...hour, cloudCover: 60, cloudLow: 60, cloudMid: 0, cloudHigh: 0 })),
  }
  const slot = utcOf(at, SITE.timezone).getTime()
  // Overcast in the north half of the box, clear over the place and to the south.
  let cells = ''
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cells += j < 28 ? 'l' : '.'
  const map = { slot, size: N, kmPerCell: 2.5, offsetKm: { east: 0, north: 0 }, cells, motion: { vx: 0, vy: -40 },
    sunAt: () => 40 }
  const observedCloud = { at, cover: 0, map }

  it('takes the layer covers as seen from the place, and keeps the map for the field', () => {
    const shown = airInput(layered, at, SITE, null, null, { observedCloud })
    expect(shown.observedSky).not.toBeNull()
    expect(shown.covers.low).toBeCloseTo(shown.observedSky!.dome.low, 9)
    expect(shown.cloudCover).toBeCloseTo(100 * shown.observedSky!.dome.total, 9)
    expect(shown.cloudCover).toBeLessThan(20)
  })

  it('moves the map to a future minute picked in the strip, and leaves a past one to the model', () => {
    const later = airInput(layered, at, SITE, `${TODAY}T11:00`, null, { observedCloud })
    // An hour on, the north deck has come 30 km south: over the place.
    expect(later.observedSky!.shiftKm[1]).toBeCloseTo(-30, 6)
    expect(later.cloudCover).toBeGreaterThan(80)
    const past = airInput(layered, at, SITE, `${TODAY}T09:00`, null, { observedCloud })
    expect(past.observedSky).toBeNull()
    expect(past.cloudCover).toBeCloseTo(airInput(layered, at, SITE, `${TODAY}T09:00`).cloudCover, 9)
  })
})
