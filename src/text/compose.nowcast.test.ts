import { describe, expect, it } from 'vitest'
import { rollForward } from '../domain/now'
import { withObservedRain } from '../domain/observedRain'
import type { RadarOutlook } from '../domain/outlookNow'
import type { RainNow } from '../domain/rainNow'
import { entryHeadline } from '../domain/rainVerdict'
import { makeForecast, TODAY } from '../test/makeForecast'
import { nowcastPoints } from '../test/nowcastPoints'
import { composeSummary } from './compose'

const at = (time: string) => `${TODAY}T${time}`
/** The UTC epoch of a local time on TODAY (July: UTC+3). */
const ms = (time: string) => Date.parse(`${at(time)}Z`) - 3 * 3_600_000
const base = { max: 23, min: 15 }
/** `rain(h)`: rain falls in the hour h:00–h+1:00, which Open-Meteo stamps at its end (h+1:00). */
function forecast(rain: (h: number) => boolean, mm = 1) {
  return makeForecast([base, { ...base, hour: (h) => rain(h - 1) ? { precipProb: 70, precipitation: mm } : {} }, base])
}
/** A fresh, covering radar outlook read at `time` (as `outlookNow` gives it: minutes counted from then). */
const outlook = (time: string, o: Partial<RadarOutlook>): RadarOutlook => ({ at: ms(time) - 10 * 60_000, now: 0, arrivesIn: null,
  lastsFor: null, band: 0, nearest: null, approach: null, motion: { kmh: 25, heading: 90 }, covered: true, ...o })
const DRY: RainNow = { kind: 'dry' }
/** The forecast as the app shows it at `time`, with the radar's word written in (App.tsx). */
const seen = (f: ReturnType<typeof forecast>, time: string, o: RadarOutlook | null, rain: RainNow = DRY) =>
  withObservedRain(f, o, at(time), ms(time), rain)
const clockIn = (m: number) => `+${m}`

describe('the summary times rain from the rain map when it has a radar outlook', () => {
  it('leads with the radar\'s arrival, in the map\'s words, and folds the imminent amount', () => {
    const f = forecast((h) => h >= 10 && h < 15)
    // The models' 15-minute data said "in about an hour"; it is the hourly model interpolated, and no longer read.
    f.nowcast = nowcastPoints(at('10:00'), (i) => i >= 4 ? 0.8 : 0)
    const o = outlook('10:00', { arrivesIn: 30, lastsFor: 'longer', band: 2, nearest: { km: 15, bearing: 270, band: 2 } })
    const s = composeSummary(seen(f, '10:00', o), at('10:00'))
    expect(s[0]).toBe('גשם צפוי להתחיל בעוד כ־30 דקות, כ־5 מ״מ.')
    expect(entryHeadline(o, DRY, clockIn, null)).toBe('גשם בעוד כ־30 דקות')
    expect(s.join(' ')).not.toContain('בשעות הקרובות')
    expect(s.join(' ').match(/גשם/g)).toHaveLength(1)
  })

  it('retains a flood warning and keeps the whole summary within three sentences', () => {
    const f = forecast((h) => h >= 10 && h < 15, 5)
    const o = outlook('10:00', { arrivesIn: 30, band: 3, nearest: { km: 15, bearing: 270, band: 3 } })
    const s = composeSummary(seen(f, '10:00', o), at('10:00'))
    expect(s[0]).toBe('גשם חזק צפוי להתחיל בעוד כ־30 דקות, כ־25 מ״מ. חשש לשיטפונות בנחלים.')
    expect(s.join(' ').match(/\./g)).toHaveLength(3)
  })

  it('names the radar\'s arrival even when the models keep the hours dry', () => {
    const o = outlook('10:00', { arrivesIn: 45, band: 1, nearest: { km: 20, bearing: 270, band: 1 } })
    expect(composeSummary(seen(forecast(() => false), '10:00', o), at('10:00'))[0]).toBe('גשם צפוי להתחיל בעוד כ־45 דקות.')
  })
  it('drops the rain hazard after a stop if no rain returns but keeps dust', () => {
    const f = forecast((h) => h === 10)
    f.nowcast = nowcastPoints(at('10:00'), (i) => i < 2 ? 0.8 : 0)
    expect(composeSummary(f, at('10:00')).join(' ')).not.toContain('צפוי גשם')
    f.air = f.hours.map((h) => ({ time: h.time, pm10: 450, uv: null, dust: null }))
    expect(composeSummary(f, at('10:00'))[1]).toBe('אובך כבד היום, עדיף לכולם לצמצם מאמץ בחוץ ולרגישים להימנע ממנו.')
  })

  it('says no rain inside the hour the radar vouches dry, while the map says none is on its way', () => {
    // The models rain 10:00–11:00 and again from 13:00; the radar sees rain 40 km away, moving off.
    const f = forecast((h) => h === 10 || (h >= 13 && h < 15))
    f.nowcast = nowcastPoints(at('10:00'), (i) => i >= 1 && i < 4 ? 0.8 : 0)
    const o = outlook('10:00', { nearest: { km: 40, bearing: 90, band: 1 } })
    expect(entryHeadline(o, DRY, clockIn, null)).toBe('גשם קרוב, אבל לא בדרך אליך')
    const s = composeSummary(seen(f, '10:00', o), at('10:00')).join(' ')
    expect(s).not.toMatch(/להתחיל|בשעות הקרובות/)
    expect(s).toContain('צפוי גשם מהצהריים')
  })

  it('times the end of rain the radar sees now, and says rain again after it', () => {
    const f = forecast((h) => h === 10 || (h >= 18 && h < 21))
    const o = outlook('10:00', { now: 2, lastsFor: 15, band: 2, nearest: { km: 0, bearing: 0, band: 2 } })
    const raining: RainNow = { kind: 'rain', band: 2, by: 'radar' }
    expect(composeSummary(seen(f, '10:00', o, raining), at('10:00')).slice(0, 2)).toEqual([
      'יורד עכשיו גשם, צפוי להיפסק בעוד כ־15 דקות.', 'צפוי גשם שוב בערב, כ־3 מ״מ.',
    ])
  })

  it('a passing tail stops in minutes; rain lasting past the horizon is only said as seen', () => {
    const f = forecast((h) => h === 10)
    const o = outlook('10:00', { now: 1, lastsFor: 10, band: 1, nearest: { km: 0, bearing: 0, band: 1 } })
    expect(composeSummary(seen(f, '10:00', o, { kind: 'ending', band: 1 }), at('10:00'))[0]).toBe('הגשם צפוי להיפסק בדקות הקרובות.')
    const long = outlook('10:00', { now: 2, lastsFor: 'longer', band: 2, nearest: { km: 0, bearing: 0, band: 2 } })
    expect(composeSummary(seen(f, '10:00', long, { kind: 'rain', band: 2, by: 'radar' }), at('10:00'))[0]).toBe('יורד עכשיו גשם.')
  })

  it('leads in night mode and uses current time after rollForward', () => {
    const f = forecast((h) => h >= 21 && h < 23)
    f.normals = { [TODAY]: { tempMax: 22, tempMaxSd: 2, tempMin: 15, gustMax: 40, gustMaxSd: 8 } }
    const o = outlook('21:00', { arrivesIn: 30, band: 1, nearest: { km: 12, bearing: 270, band: 1 } })
    const rolled = rollForward(seen(f, '21:00', o), at('21:00'))
    expect(rolled.normals).toBe(f.normals)
    expect(composeSummary(rolled, at('21:00'))[0]).toBe('גשם צפוי להתחיל בעוד כ־30 דקות, כ־2 מ״מ.')
    // The radar's minutes are counted on, and an old reading says nothing.
    expect(composeSummary(rolled, at('21:10'))[0]).toBe('גשם צפוי להתחיל בעוד כ־20 דקות, כ־2 מ״מ.')
    expect(composeSummary(rolled, at('23:45')).join(' ')).not.toContain('להתחיל')
  })

  it('does not fold a later unrelated rain hazard into the radar\'s start', () => {
    const f = forecast((h) => h >= 18 && h < 21)
    const o = outlook('10:00', { arrivesIn: 30, band: 1, nearest: { km: 12, bearing: 270, band: 1 } })
    expect(composeSummary(seen(f, '10:00', o), at('10:00')).slice(0, 2)).toEqual([
      'גשם צפוי להתחיל בעוד כ־30 דקות.', 'צפוי גשם בערב, כ־3 מ״מ.',
    ])
  })
})

describe('without a radar outlook, the models\' hourly rows (each the hour ending at its stamp)', () => {
  it('never times rain to the minute: a start is named by the rain sentence', () => {
    const f = forecast((h) => h >= 10 && h < 15)
    f.nowcast = nowcastPoints(at('09:45'), (i) => i >= 2 ? 0.8 : 0)
    const s = composeSummary(seen(f, '09:40', null), at('09:40'))
    expect(s[0]).toBe('צפוי גשם בשעות הקרובות, כ־5 מ״מ.')
    expect(s.join(' ')).not.toContain('בעוד')
  })

  it('says rain again in the evening after a stop the rows put in the coming hour', () => {
    const f = forecast((h) => h === 10 || (h >= 18 && h < 21))
    expect(composeSummary(seen(f, '10:20', null), at('10:20')).slice(0, 2)).toEqual([
      'הגשם צפוי להיפסק בשעה הקרובה.', 'צפוי גשם שוב בערב, כ־3 מ״מ.',
    ])
  })

  it('drops the rain hazard after a stop if no rain returns but keeps dust', () => {
    const f = forecast((h) => h === 10)
    expect(composeSummary(f, at('10:20')).join(' ')).not.toContain('צפוי גשם')
    f.air = f.hours.map((h) => ({ time: h.time, pm10: 450, uv: null, dust: null }))
    expect(composeSummary(f, at('10:20'))[1]).toBe('אובך כבד היום, עדיף לכולם לצמצם מאמץ בחוץ ולרגישים להימנע ממנו.')
  })

  it('says again for returning rain after sunrise in night mode', () => {
    const f = forecast((h) => h === 4 || (h >= 18 && h < 21))
    expect(composeSummary(f, at('04:10')).slice(0, 2)).toEqual([
      'הגשם צפוי להיפסק בשעה הקרובה.', 'צפוי גשם שוב בערב, כ־3 מ״מ.',
    ])
  })
})
