import { describe, expect, it } from 'vitest'
import type { RainNow } from './rainNow'
import type { RainOutlook } from './rainNowcast'
import { about, ALOFT, BASIS, DRY_AIR, ENDING, entryHeadline, mapSentence, mapTiming, NONE_COMING, rainIsNear, rainVerdict, type RadarState } from './rainVerdict'

const clock = (m: number) => `+${m}`
const ok: RadarState = { kind: 'ok' }
const dry: RainOutlook = { now: 0, arrivesIn: null, lastsFor: null, band: 0, nearest: null, approach: null, motion: null }
const east = { kmh: 30, heading: 90 }
/** What `rainNow` answers when the radar picture is all there is and is believed (rain at its band over the place, or dry). */
const believed = (o: RainOutlook | null): RainNow => (o?.now ? { kind: 'rain', band: o.now, by: 'radar' } : { kind: 'dry' })
const say = (o: RainOutlook | null, state: RadarState = ok, model: string | null = null, now = believed(o)) =>
  rainVerdict(state, o, clock, model, now)

// One case per row of the copy table in docs/design/radar-ux-fable.md §1.
describe('rain verdict', () => {
  it('raining now, end known', () => {
    expect(say({ ...dry, now: 2, band: 2, lastsFor: 40, motion: east }))
      .toEqual({ headline: 'יורד עכשיו גשם', detail: 'צפוי להיפסק בעוד כ־40 דקות, בסביבות +40.', basis: BASIS })
    expect(say({ ...dry, now: 1, band: 1, lastsFor: 40, motion: east }).headline).toBe('יורד עכשיו גשם קל')
    expect(say({ ...dry, now: 3, band: 3, lastsFor: 40, motion: east }).headline).toBe('יורד עכשיו גשם חזק')
  })

  it('raining now, for long', () => {
    expect(say({ ...dry, now: 2, band: 2, lastsFor: 'longer', motion: east }))
      .toEqual({ headline: 'יורד עכשיו גשם', detail: 'נראה שיימשך עוד זמן מה.', basis: BASIS })
  })

  it('never says "raining now" from the echo alone: only what rainNow decided', () => {
    const light = { ...dry, now: 1 as const, band: 1 as const, lastsFor: 40, motion: east }
    expect(say(light, ok, null, { kind: 'dry' }).headline).not.toContain('יורד עכשיו')
    expect(say(light, ok, null, { kind: 'unknown' }).headline).not.toContain('יורד עכשיו')
    expect(say(light, ok, null, { kind: 'aloft', band: 1, rh: 62 })).toEqual({ headline: ALOFT,
      detail: 'המכ״ם רואה גשם קל מעליך, אבל האוויר ליד הקרקע יבש (לחות 62%) והטיפות מתאדות בדרך.', basis: null })
    expect(say(dry, ok, null, { kind: 'rain', band: 1, by: 'gauge' }))
      .toEqual({ headline: 'יורד עכשיו גשם קל', detail: 'מד הגשם הקרוב מדד גשם בחצי השעה האחרונה.', basis: null })
  })

  it('the tail of a band passing: not "raining now"', () => {
    const light = { ...dry, now: 1 as const, band: 1 as const, lastsFor: 5, motion: east }
    expect(say(light, ok, null, { kind: 'ending', band: 1 })).toEqual({ headline: ENDING,
      detail: 'שולי הגשם קל מעליך, והוא נע מזרחה. ייתכן עוד טפטוף קל.', basis: BASIS })
    expect(say({ ...light, motion: null }, ok, null, { kind: 'ending', band: 1 }).detail).toBe('שולי הגשם מעליך. ייתכן עוד טפטוף קל.')
    expect(rainIsNear(dry, { kind: 'ending', band: 1 })).toBe(true)
  })

  it('raining now, motion unknown', () => {
    expect(say({ ...dry, now: 2, band: 2 }))
      .toEqual({ headline: 'יורד עכשיו גשם', detail: 'לא ברור עדיין מתי ייפסק.', basis: null })
  })

  it('approaching', () => {
    const coming = { ...dry, arrivesIn: 25, band: 2 as const, lastsFor: 40, motion: east }
    expect(say(coming)).toEqual({ headline: 'גשם בעוד כ־25 דקות', detail: 'מגיע ממערב, בסביבות +25, ויימשך כ־40 דקות.', basis: BASIS })
    expect(say({ ...coming, lastsFor: 'longer' }).detail).toBe('מגיע ממערב, בסביבות +25, ונראה שיימשך זמן רב.')
    expect(say({ ...coming, band: 3 }).headline).toBe('גשם חזק בעוד כ־25 דקות')
    expect(say({ ...coming, band: 1 }).headline).toBe('ייתכן גשם קל בעוד כ־25 דקות')
    expect(say({ ...coming, arrivesIn: 5 }).headline).toBe('גשם בעוד כמה דקות')
  })

  it('light rain on its way into dry air: no time, and it says why', () => {
    const coming = { ...dry, arrivesIn: 25, band: 1 as const, lastsFor: 40, motion: east }
    expect(say(coming, ok, null, { kind: 'dry', dryAir: 42 })).toEqual({ headline: DRY_AIR,
      detail: 'מגיע ממערב, אבל האוויר ליד הקרקע יבש (לחות 42%) והטיפות מתאדות בדרך.', basis: null })
    expect(say({ ...coming, motion: null }, ok, null, { kind: 'dry', dryAir: 42 }).detail)
      .toBe('האוויר ליד הקרקע יבש (לחות 42%) והטיפות מתאדות בדרך.')
    expect(rainIsNear(coming, { kind: 'dry', dryAir: 42 })).toBe(true)
  })

  it('near and moving away', () => {
    expect(say({ ...dry, nearest: { km: 19, bearing: 0, band: 1 }, motion: east })).toEqual({
      headline: 'גשם קרוב, אבל לא בדרך אליך',
      detail: 'כ־20 ק״מ צפונית לך, נע מזרחה. לא צפוי להגיע בשעה וחצי הקרובה.', basis: BASIS })
  })

  it('near and standing', () => {
    expect(say({ ...dry, nearest: { km: 19, bearing: 0, band: 1 }, motion: { kmh: 2, heading: 90 } }))
      .toEqual({ headline: 'גשם קרוב, כמעט לא זז', detail: 'כ־20 ק״מ צפונית לך.', basis: BASIS })
  })

  it('rain farther off that is not coming: the answer first, then where it is; the main row does not lead with it', () => {
    const far = { ...dry, nearest: { km: 61, bearing: 0, band: 1 as const }, motion: east }
    expect(say(far)).toEqual({ headline: NONE_COMING, detail: 'הגשם הקרוב כ־60 ק״מ צפונית לך, נע מזרחה.', basis: BASIS })
    expect(say(far, ok, '18:00').detail).toContain('לפי התחזית: גשם בסביבות 18:00.')
    expect(rainIsNear(far, { kind: 'dry' })).toBe(false)
    // Its motion unknown: the map says where it is, the main row still does not lead with it.
    expect(rainIsNear({ ...far, motion: null }, { kind: 'dry' })).toBe(false)
  })

  it('an echo near in dry air is not called rain nearby', () => {
    const speck = { ...dry, nearest: { km: 12, bearing: 0, band: 1 as const }, motion: east }
    const now: RainNow = { kind: 'dry', dryNear: 31 }
    expect(say(speck, ok, null, now)).toEqual({ headline: NONE_COMING,
      detail: 'המכ״ם קולט הד כ־10 ק״מ צפונית לך, אבל האוויר כאן יבש (לחות 31%) וייתכן שזה לא גשם שמגיע לקרקע.', basis: null })
    expect(rainIsNear(speck, now)).toBe(false)
    expect(rainIsNear(speck, { kind: 'dry' })).toBe(true)
  })

  it('near, motion unknown', () => {
    expect(say({ ...dry, nearest: { km: 31, bearing: 0, band: 1 } }))
      .toEqual({ headline: 'גשם כ־30 ק״מ ממך', detail: 'צפונית לך. לא ברור עדיין לאן הוא נע.', basis: null })
  })

  it('dry, the model expects rain', () => {
    expect(say(dry, ok, '16:00')).toEqual({ headline: 'אין גשם כרגע', detail: 'התחזית צופה גשם בסביבות 16:00.', basis: null })
  })

  it('dry, rain far away', () => {
    expect(say({ ...dry, nearest: { km: 228, bearing: 0, band: 2 }, motion: east }))
      .toEqual({ headline: 'לא נראה גשם בדרך אליך', detail: 'הגשם הקרוב כ־230 ק״מ צפונית לך.', basis: null })
  })

  it('dry, nothing in range', () => {
    expect(say(dry)).toEqual({ headline: 'לא נראה גשם בדרך אליך', detail: 'אין גשם במכ״ם בכל הסביבה.', basis: null })
  })

  it('loading', () => {
    expect(say(null, { kind: 'loading' })).toEqual({ headline: 'בודקים איפה הגשם…', detail: '', basis: null })
    expect(say(null).headline).toBe('בודקים איפה הגשם…')
  })

  it('stale radar', () => {
    expect(say(dry, { kind: 'stale', clock: '13:20', ago: 'לפני שעה וחצי' })).toEqual({
      headline: 'אין תמונת מכ״ם עדכנית',
      detail: 'התמונה האחרונה מ־13:20, לפני שעה וחצי. אי אפשר לדעת ממנה מה קורה עכשיו.', basis: null })
  })

  it('radar failed, with and without the model', () => {
    expect(say(null, { kind: 'failed' })).toEqual({ headline: 'אין כרגע תמונת מכ״ם', detail: 'העננים מוצגים כרגיל.', basis: null })
    expect(say(null, { kind: 'failed' }, '16:00').detail).toBe('העננים מוצגים כרגיל. לפי התחזית: גשם בסביבות 16:00.')
  })

  it('offline', () => {
    expect(say(dry, { kind: 'offline' })).toEqual({ headline: 'אין חיבור לרשת',
      detail: 'אי אפשר להציג את מפת הגשם בלי חיבור. התחזית בדף הראשי נשמרה מהעדכון האחרון.', basis: null })
  })

  it('knows when the rain row should lead the sheet', () => {
    const none: RainNow = { kind: 'dry' }
    expect(rainIsNear(null, none)).toBe(false)
    expect(rainIsNear(dry, none)).toBe(false)
    expect(rainIsNear({ ...dry, nearest: { km: 80, bearing: 0, band: 1 } }, none)).toBe(true)
    expect(rainIsNear({ ...dry, nearest: { km: 81, bearing: 0, band: 1 } }, none)).toBe(false)
    expect(rainIsNear({ ...dry, arrivesIn: 60 }, none)).toBe(true)
    expect(rainIsNear(dry, { kind: 'aloft', band: 1, rh: 50 })).toBe(true)
  })

  it('gives the main sheet the headline, or the model while the radar is unknown', () => {
    expect(entryHeadline({ ...dry, arrivesIn: 25, band: 2, motion: east }, { kind: 'dry' }, clock, null)).toBe('גשם בעוד כ־25 דקות')
    expect(entryHeadline(null, { kind: 'unknown' }, clock, '16:00')).toBe('גשם צפוי בסביבות 16:00')
    expect(entryHeadline(null, { kind: 'unknown' }, clock, null)).toBe('גשם בדרך')
  })

  it('describes the map in words for screen readers', () => {
    const base = 'במפה: שדמות מחולה במרכז, טבעות ב־25 וב־50 ק״מ.'
    expect(mapSentence('שדמות מחולה', null)).toBe(base)
    expect(mapSentence('שדמות מחולה', { ...dry, nearest: { km: 31, bearing: 315, band: 1 }, motion: east }))
      .toBe(`${base} הגשם הקרוב כ־30 ק״מ צפון־מערבית לך, נע מזרחה.`)
    expect(mapSentence('שדמות מחולה', { ...dry, nearest: { km: 31, bearing: 315, band: 1 } }))
      .toBe(`${base} הגשם הקרוב כ־30 ק״מ צפון־מערבית לך.`)
    expect(mapSentence('שדמות מחולה', { ...dry, nearest: { km: 230, bearing: 0, band: 1 } })).toBe(`${base} אין גשם במכ״ם באזור המפה.`)
    expect(mapSentence('שדמות מחולה', { ...dry, now: 2 })).toBe(`${base} הגשם מעל שדמות מחולה.`)
  })
})

describe('mapTiming: the map\'s times in numbers, for the summary', () => {
  const nows: RainNow[] = [{ kind: 'dry' }, { kind: 'dry', dryAir: 42 }, { kind: 'unknown' }, { kind: 'rain', band: 2, by: 'radar' },
    { kind: 'aloft', band: 1, rh: 50 }, { kind: 'ending', band: 1 }]
  const outlooks: RainOutlook[] = [dry, { ...dry, arrivesIn: 25, lastsFor: 40, band: 3, motion: east },
    { ...dry, now: 2, band: 2, lastsFor: 35, motion: east }, { ...dry, now: 2, band: 2, lastsFor: 'longer', motion: east },
    { ...dry, nearest: { km: 30, bearing: 270, band: 1 }, motion: east }]
  it.each(nows.flatMap((n) => outlooks.map((o) => [n.kind, o, n] as const)))('agrees with the verdict (%s)', (_, o, n) => {
    const v = rainVerdict(ok, o, clock, null, n)
    const t = mapTiming(o, n)
    if (t.startsIn !== null) expect(v.headline).toContain(`בעוד ${about(t.startsIn)}`)
    else expect(v.headline).not.toContain('בעוד')
    if (typeof t.stopsIn === 'number' && t.stopsIn > 0) expect(v.detail).toContain(`להיפסק בעוד ${about(t.stopsIn)}`)
    if (t.stopsIn === 0) expect(v.headline).toBe(ENDING)
    if (t.stopsIn === null) expect(`${v.headline} ${v.detail}`).not.toMatch(/להיפסק|נגמר/)
    expect(t.raining).toBe(v.headline.startsWith('יורד עכשיו') || v.headline === ENDING)
  })
})
