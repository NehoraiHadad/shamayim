import { describe, expect, it } from 'vitest'
import type { HourPoint } from '../domain/types'
import { makeForecast, TODAY } from '../test/makeForecast'
import { next24h, type HourSlot } from '../ui/hourly/timeline'
import { composeSummary } from './compose'
import { windowFacts } from './facts'
import { ltr } from './isolate'
import { wearTip } from './wear'
import { rainGear } from './wearRain'

const at = (hhmm: string) => `${TODAY}T${hhmm}`
const base = { max: 22, min: 14 }
/** Open-Meteo stamps an hour's rain at its end: the row "15:00" is the rain of 14:00–15:00. */
const withRows = (rows: Record<number, Partial<HourPoint>>) =>
  makeForecast([base, { ...base, hour: (h) => rows[h] ?? {} }, base])
const RAIN_14_15 = withRows({ 15: { precipProb: 80, precipitation: 2, weatherCode: 63 } })

describe('rain at 14:00–15:00 (the row stamped 15:00)', () => {
  it('starts at noon, not in the afternoon', () => {
    expect(composeSummary(RAIN_14_15, at('12:10'))[0]).toBe('צפוי גשם בהמשך הצהריים, כ־2 מ״מ.')
    expect(wearTip(RAIN_14_15, at('12:10'))!.text).toContain('צפוי גשם בצהריים, קחו מטרייה.')
  })

  it('is said to come at about 14:00', () => {
    const facts = windowFacts(RAIN_14_15, at('12:10'), at('24:00'))
    expect(facts.rainStart).toBe(at('14:00'))
    expect(rainGear(facts, false, at('12:10'))!.text).toBe(`צפוי גשם בסביבות\u00a0${ltr('14:00')}, קחו מטרייה.`)
  })

  it('has fallen by 15:20: no rain ahead in the summary or the wear card', () => {
    expect(composeSummary(RAIN_14_15, at('15:20')).join(' ')).not.toContain('גשם')
    const wear = wearTip(RAIN_14_15, at('15:20'))!
    expect(wear.text).not.toMatch(/גשם|מטרייה/)
    expect(wear.garments).not.toContain('umbrella')
  })

  it('shows its chance in the "now" slot while it falls, and not once it has fallen', () => {
    const nowSlot = (hhmm: string) => next24h(RAIN_14_15, at(hhmm)).find((s): s is HourSlot => s.type === 'hour' && s.isNow)!
    expect(nowSlot('14:30').prob).toBe(80)
    expect(nowSlot('15:50').prob).toBeNull()
  })
})

describe('thunder and floods', () => {
  it('a thunder hour with 0.3 mm gives no flood line', () => {
    const f = withRows({ 19: { precipProb: 35, precipitation: 0.3, weatherCode: 95 } })
    expect(composeSummary(f, at('10:00'))[0]).toBe('ייתכן גשם מקומי בערב.')
  })

  it('thunder with a heavy-rain amount, or a flood amount alone, does warn', () => {
    const rows = (code: number, mm: number) => Object.fromEntries([19, 20, 21, 22].map((h) =>
      [h, { precipProb: 85, precipitation: mm / 4, weatherCode: code }]))
    expect(composeSummary(withRows(rows(95, 8)), at('10:00'))[0]).toBe('גשם משמעותי בערב, כ־8 מ״מ. חשש לשיטפונות בנחלים.')
    expect(composeSummary(withRows(rows(63, 8)), at('10:00'))[0]).toBe('גשם משמעותי בערב, כ־8 מ״מ.')
    expect(composeSummary(withRows(rows(63, 16)), at('10:00'))[0]).toBe('גשם משמעותי בערב, כ־16 מ״מ. חשש לשיטפונות בנחלים.')
  })
})
