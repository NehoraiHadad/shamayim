import { describe, expect, it } from 'vitest'
import { weatherEffects } from '../atmo/weatherEffects'
import { rainRate } from './airParts'

const air = { weatherCode: 51, precipitation: 0, snowfall: 0, temperature: 15 }

describe('rainRate: rain is drawn under a rain word, from a cloud that can rain', () => {
  it('floors a rain code’s trace at 0.2 mm/h under a deck of low and mid cloud', () => {
    expect(rainRate({ ...air, thickCloud: 50 })).toBe(0.2)
    expect(rainRate({ ...air, thickCloud: 90, precipitation: 0.05 })).toBe(0.2)
  })

  it('keeps the floor for showers and thunder, and where the deck is not known', () => {
    expect(rainRate({ ...air, weatherCode: 80, thickCloud: 10 })).toBe(0.2)
    expect(rainRate({ ...air, weatherCode: 95, thickCloud: 0 })).toBe(0.2)
    expect(rainRate({ ...air, thickCloud: null })).toBe(0.2)
    expect(rainRate(air)).toBe(0.2)
  })

  it('draws a rain code under a thin sky only from light drizzle up (0.5 mm/h), at the model’s own rate', () => {
    expect(rainRate({ ...air, thickCloud: 40 })).toBe(0)
    expect(rainRate({ ...air, thickCloud: 40, precipitation: 0.1 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 61, thickCloud: 40, precipitation: 0.4 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 61, thickCloud: 40, precipitation: 0.5 })).toBe(0.5)
    expect(rainRate({ ...air, weatherCode: 61, thickCloud: 20, precipitation: 1.5 })).toBe(1.5)
  })

  it('draws a rain code under a deck at its rate, the floor below 0.1 mm/h', () => {
    expect(rainRate({ ...air, thickCloud: 60, precipitation: 0.04 })).toBe(0.2)
    expect(rainRate({ ...air, thickCloud: 60, precipitation: 0.3 })).toBe(0.3)
    expect(rainRate({ ...air, weatherCode: 63, thickCloud: 90, precipitation: 4 })).toBe(4)
  })

  it('draws nothing under a dry code, whatever the rate and the cloud: the word and the picture agree', () => {
    expect(rainRate({ ...air, weatherCode: 2, thickCloud: 40, precipitation: 0.04 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 2, thickCloud: 40, precipitation: 0.5 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 3, thickCloud: 70, precipitation: 0.1 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 3, thickCloud: 100, precipitation: 1.2 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 2, precipitation: 0.1 })).toBe(0)
    expect(rainRate({ ...air, weatherCode: 45, precipitation: 0.2 })).toBe(0)
  })

  it('passes the hour’s deck through the scene’s weather effects', () => {
    const humidity = 70
    expect(weatherEffects({ ...air, humidity, thickCloud: 30 }, null).rainMmH).toBe(0)
    expect(weatherEffects({ ...air, humidity, thickCloud: 80 }, null).rainMmH).toBe(0.2)
  })
})
