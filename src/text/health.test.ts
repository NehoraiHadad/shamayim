import { describe, expect, it } from 'vitest'
import type { Forecast, HourPoint } from '../domain/types'
import { makeForecast, TODAY, type DaySpec } from '../test/makeForecast'
import { airLabel, dayPm10Mean, dustHazard, pm10Mean24 } from './airQuality'
import { composeSummary } from './compose'
import { wearTip } from './wear'

const at = (hhmm: string) => `${TODAY}T${hhmm}`
const deg = (n: string) => `\u00A0\u2066${n}°\u2069`
const withAir = (f: Forecast, air: (h: HourPoint) => { pm10?: number; uv?: number }) => {
  f.air = f.hours.map((h) => ({ time: h.time, pm10: air(h).pm10 ?? 20, uv: air(h).uv ?? 0, dust: null }))
  return f
}
const hourOf = (h: HourPoint) => Number(h.time.slice(11, 13))
const three = (day: DaySpec) => makeForecast([day, day, day])

describe('dust by the 24-hour PM10 mean (Israel\'s air-quality values 45 / 130 / 300)', () => {
  it('takes the trailing 24-hour mean, once half a day of data stands behind the hour', () => {
    const air = Array.from({ length: 24 }, (_, h) => ({ time: at(`${String(h).padStart(2, '0')}:00`), pm10: h < 12 ? 100 : 300, dust: null, uv: null }))
    expect(pm10Mean24(air, at('10:00'))).toBeNull()
    expect(pm10Mean24(air, at('11:00'))).toBe(100)
    expect(pm10Mean24(air, at('23:00'))).toBe(200)
    expect(dayPm10Mean(air, TODAY)).toBe(200)
  })

  it('labels a day by its mean', () => {
    expect([30, 45, 129, 130, 299, 300].map(airLabel)).toEqual(['נקי', 'סביר', 'סביר', 'אובך', 'אובך', 'אובך כבד'])
  })

  it('advises the sensitive from 130 and everyone from 300', () => {
    expect(dustHazard(120, 'היום')).toBeNull()
    expect(dustHazard(150, 'היום')).toBe('אובך היום, לרגישים עדיף להימנע ממאמץ בחוץ.')
    expect(dustHazard(320, 'הלילה')).toBe('אובך כבד הלילה, עדיף לכולם לצמצם מאמץ בחוץ ולרגישים להימנע ממנו.')
  })

  it('a dusty day of 200 µg/m³ tells the sensitive (it was "אובך קל" with no advice)', () => {
    const f = withAir(three({ max: 28, min: 18 }), () => ({ pm10: 200 }))
    expect(composeSummary(f, at('12:00'))).toEqual(['אובך היום, לרגישים עדיף להימנע ממאמץ בחוץ.', `בהיר וחמים, עד${deg('28')}.`])
  })

  it('a plume front\'s hourly 350 on a clean day is haze, not "reduce activity" (the old hourly-peak rule said so)', () => {
    const f = withAir(three({ max: 28, min: 18 }), (h) => ({ pm10: hourOf(h) >= 14 && hourOf(h) < 17 ? 350 : 40 }))
    expect(composeSummary(f, at('12:00'))).toEqual([`היום בהיר וחמים, עד${deg('28')}.`, 'אובך קל.'])
  })

  it('a day-long 320 is heavy dust for everyone', () => {
    const f = withAir(three({ max: 28, min: 18 }), () => ({ pm10: 320 }))
    expect(composeSummary(f, at('12:00'))[0]).toBe('אובך כבד היום, עדיף לכולם לצמצם מאמץ בחוץ ולרגישים להימנע ממנו.')
  })

  it('names the dust after rain when rain takes the hazard line', () => {
    const rainy = (h: number) => (h >= 15 && h < 18 ? { precipProb: 70, precipitation: 1, weatherCode: 61 } : {})
    const f = withAir(makeForecast([{ max: 24, min: 15 }, { max: 24, min: 15, hour: rainy }, { max: 24, min: 15 }]), () => ({ pm10: 180 }))
    expect(composeSummary(f, at('10:00'))).toEqual([
      'צפוי גשם מהצהריים, כ־3 מ״מ.', `נעים, עד${deg('24')}.`, 'אובך היום, לרגישים עדיף להימנע ממאמץ בחוץ.',
    ])
  })
})

describe('UV advice by the WHO bands, whatever the layer', () => {
  const spring = { max: 22, min: 12 }
  const uvAt = (peak: number) => (h: HourPoint) => ({ uv: hourOf(h) >= 10 && hourOf(h) < 16 ? peak : 1 })

  it('a 22° spring day at UV 9 gets shade, hat and sunscreen (it got nothing: the layer was not a T-shirt)', () => {
    const tip = wearTip(withAir(three(spring), uvAt(9)), at('08:00'))!
    expect(tip.text).toMatch(/ בצהריים עדיף צל, כובע וקרם הגנה\.$/)
    expect(tip.garments.at(-1)).toBe('sunHat')
  })

  it('UV 6–7 gets hat and sunscreen at midday', () => {
    expect(wearTip(withAir(three(spring), uvAt(6.5)), at('08:00'))!.text).toMatch(/ כובע וקרם הגנה בצהריים\.$/)
  })

  it('a winter day at UV 4 gets no sun line', () => {
    const tip = wearTip(withAir(three({ max: 17, min: 9 }), uvAt(4)), at('08:00'))!
    expect(tip.text).not.toMatch(/כובע|קרם/)
    expect(tip.garments).not.toContain('sunHat')
  })

  it('no sun line once the midday has passed', () => {
    expect(wearTip(withAir(three(spring), uvAt(9)), at('16:00'))!.text).not.toContain('קרם')
  })

  it('a hot day at high UV adds sunscreen to the heat line', () => {
    const tip = wearTip(withAir(three({ max: 38, min: 27 }), uvAt(10)), at('08:00'))!
    expect(tip.text).toBe('חולצה קצרה לכל היום. בגדים בהירים, כובע, קרם הגנה והרבה מים.')
    expect(tip.garments).toEqual(['tee', 'sunHat', 'water'])
  })
})

describe('heat by the IMS heat load (עומס חום)', () => {
  it('a humid coastal 32° (70 %) is heavy heat load, and the clothesline adds water', () => {
    const f = three({ max: 32, min: 26, hour: () => ({ humidity: 70 }) })
    expect(composeSummary(f, at('09:00'))).toEqual([`היום בהיר וחם, עד${deg('32')}.`, 'בצהריים עומס חום כבד.'])
    expect(wearTip(f, at('09:00'))!.text).toBe('חולצה קצרה לכל היום. בגדים בהירים, כובע והרבה מים.')
  })

  it('the same 32° in dry air (20 %) is only warm', () => {
    const f = three({ max: 32, min: 26, hour: () => ({ humidity: 20 }) })
    expect(composeSummary(f, at('09:00'))).toEqual([`היום בהיר וחם, עד${deg('32')}.`])
    expect(wearTip(f, at('09:00'))!.text).toBe('חולצה קצרה לכל היום.')
  })

  it('a Kinneret 38° at 50 % is extreme', () => {
    const f = three({ max: 38, min: 28, hour: () => ({ humidity: 50 }) })
    expect(composeSummary(f, at('09:00'))[1]).toBe('בצהריים עומס חום קיצוני.')
  })

  it('a dry 37° (heavy) leaves it to "חם מאוד"', () => {
    const f = three({ max: 37, min: 25, hour: () => ({ humidity: 18 }) })
    expect(composeSummary(f, at('09:00'))).toEqual([`היום בהיר וחם מאוד, עד${deg('37')}.`])
  })

  it('no humidity, no heat-load clause', () => {
    const f = three({ max: 32, min: 26, hour: () => ({ humidity: null }) })
    expect(composeSummary(f, at('09:00'))).toEqual([`היום בהיר וחם, עד${deg('32')}.`])
  })
})

describe('frost at night', () => {
  const night = (min: number, hour: (h: number) => Partial<HourPoint> = () => ({})) =>
    makeForecast([{ max: 12, min }, { max: 12, min }, { max: 12, min, hour }])

  it('a clear, calm night at 2° may freeze the ground', () => {
    expect(composeSummary(night(2, () => ({ cloudCover: 5, windSpeed: 4 })), at('21:00'))[0])
      .toBe(`הלילה קר, סביב${deg('2')}, וייתכן קרה בשטחים פתוחים.`)
  })

  it('a cloudy or windy night at 2° keeps the ground over zero', () => {
    expect(composeSummary(night(2, () => ({ cloudCover: 80, windSpeed: 4 })), at('21:00'))[0]).toBe(`הלילה קר, סביב${deg('2')}.`)
    expect(composeSummary(night(2, () => ({ cloudCover: 5, windSpeed: 18 })), at('21:00'))[0]).toBe(`הלילה קר, סביב${deg('2')}.`)
  })

  it('a night under zero is frost whatever the sky', () => {
    expect(composeSummary(night(-1, () => ({ cloudCover: 90, windSpeed: 20 })), at('21:00'))[0])
      .toBe(`הלילה קר, סביב${deg('−1')}, וצפויה קרה.`)
  })

  it('no frost clause at 4°', () => {
    expect(composeSummary(night(4, () => ({ cloudCover: 0, windSpeed: 0 })), at('21:00'))[0]).toBe(`הלילה קר, סביב${deg('4')}.`)
  })
})
