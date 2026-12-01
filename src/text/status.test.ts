import { describe, expect, it } from 'vitest'
import { FALLBACK_NOTE, freshnessText, OLD_HOURS, problemAnnouncement, QUIET_MINUTES } from './status'

const NOW = Date.UTC(2026, 10, 17, 11, 0)
const ago = (min: number) => NOW - min * 60000

describe('freshnessText', () => {
  it('shows no words while the data is fresh, uses natural Hebrew for 1-2 minutes, and isolates counts', () => {
    expect(freshnessText(ago(0), null, NOW)).toEqual({ text: '', spoken: 'עודכן עכשיו' })
    expect(freshnessText(ago(1), null, NOW)).toEqual({ text: '', spoken: 'עודכן לפני דקה' })
    expect(freshnessText(ago(2), null, NOW)).toEqual({ text: '', spoken: 'עודכן לפני שתי דקות' })
    expect(freshnessText(ago(QUIET_MINUTES - 1), null, NOW)).toEqual({
      text: '',
      spoken: `עודכן לפני \u2066${QUIET_MINUTES - 1}\u2069 דקות`,
    })
  })

  it('names the age once it matters with isolated numbers and clocks', () => {
    expect(freshnessText(ago(40), null, NOW)).toEqual({
      text: 'לפני \u206640\u2069 דק׳',
      spoken: 'עודכן לפני \u206640\u2069 דקות',
    })
    expect(freshnessText(ago(90), null, NOW)).toEqual({
      text: 'נכון ל־\u206611:30\u2069',
      spoken: 'התחזית נכונה לשעה \u206611:30\u2069',
    })
  })

  it('always speaks up when offline, even with fresh data, with an isolated clock', () => {
    expect(freshnessText(ago(2), 'offline', NOW)).toEqual({
      text: 'אין חיבור · \u206612:58\u2069',
      spoken: 'אין חיבור. התחזית נכונה לשעה \u206612:58\u2069',
    })
  })

  it('does not blame the connection when the service refused or failed, with an isolated clock', () => {
    expect(freshnessText(ago(2), 'service', NOW)).toEqual({
      text: 'לא עודכן · \u206612:58\u2069',
      spoken: 'התחזית לא עודכנה. היא נכונה לשעה \u206612:58\u2069',
    })
  })

  it('shows the date when the cached forecast was fetched on a different day', () => {
    expect(freshnessText(ago(24 * 60 + 2), 'offline', NOW).text).toBe('אין חיבור · \u206612:58\u2069 ב־\u206616.11\u2069')
  })
})

describe('problemAnnouncement', () => {
  it('returns null when the problem state has not changed', () => {
    expect(problemAnnouncement(null, null, ago(2))).toBeNull()
    expect(problemAnnouncement('offline', 'offline', ago(2))).toBeNull()
    expect(problemAnnouncement('service', 'service', ago(2))).toBeNull()
  })

  it('announces offline and service transitions with an isolated clock', () => {
    expect(problemAnnouncement(null, 'offline', ago(2), NOW)).toBe('אין חיבור. מוצגת התחזית מ־\u206612:58\u2069.')
    expect(problemAnnouncement(null, 'service', ago(2), NOW)).toBe('התחזית לא עודכנה. מוצגת התחזית מ־\u206612:58\u2069.')
    expect(problemAnnouncement(null, 'offline', null)).toBe('אין חיבור.')
  })

  it('announces recovery when coming back online', () => {
    expect(problemAnnouncement('offline', null, ago(2))).toBe('החיבור חזר.')
    expect(problemAnnouncement('service', null, ago(2))).toBeNull()
  })
})

describe('an old forecast that did update (the Worker can serve a copy up to 48 h old while Open-Meteo is down)', () => {
  it('keeps the clock time and no tint under three hours', () => {
    expect(freshnessText(ago(OLD_HOURS * 60 - 1), null, NOW)).toEqual({
      text: 'נכון ל־⁦10:01⁩', spoken: 'התחזית נכונה לשעה ⁦10:01⁩',
    })
  })

  it('says how many hours old it is, tinted, from three hours', () => {
    expect(freshnessText(ago(9 * 60 + 10), null, NOW)).toEqual({
      text: 'עודכן לפני ⁦9⁩ שעות',
      spoken: 'התחזית עודכנה לפני ⁦9⁩ שעות. היא נכונה לשעה ⁦03:50⁩',
      warn: true,
    })
  })

  it('gives the clock and date once it is a day old', () => {
    expect(freshnessText(ago(30 * 60), null, NOW)).toMatchObject({ text: 'עודכן ב־⁦07:00⁩ ב־⁦16.11⁩', warn: true })
  })

  it('leaves a failed update to its own wording', () => {
    expect(freshnessText(ago(9 * 60), 'service', NOW).text).toBe('לא עודכן · ⁦04:00⁩')
  })
})

describe('a forecast from the backup source', () => {
  it('says so calmly while fresh, without the warning tint', () => {
    expect(freshnessText(ago(2), null, NOW, true)).toEqual({
      text: `${FALLBACK_NOTE} · MET Norway`,
      spoken: 'השירות הרגיל לא זמין כרגע, והתחזית ממקור חלופי, MET Norway. עודכן לפני שתי דקות',
    })
  })

  it('adds the age once it matters', () => {
    expect(freshnessText(ago(40), null, NOW, true).text).toBe(`${FALLBACK_NOTE} · לפני ⁦40⁩ דק׳`)
  })

  it('gives way to a connection or service problem', () => {
    expect(freshnessText(ago(2), 'offline', NOW, true).text).toBe('אין חיבור · ⁦12:58⁩')
  })
})
