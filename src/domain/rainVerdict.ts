import type { RainNow } from './rainNow'
import type { Band, RainOutlook } from './rainNowcast'
import type { RadarTiming } from './types'

/**
 * What the rain map says in words, for people who do not read radar: a headline that answers "will it rain on me
 * soon, and when?", one detail line, and (only when a time is predicted from the rain's motion) a basis line.
 * Copy: `docs/design/radar-ux-fable.md` §1. `clockIn(m)` gives the place's clock m minutes from now ("15:40");
 * `forecastRainAt` is the model's first rainy clock time within three hours. Whether it rains at the place now is
 * `rainNow`'s answer (domain/rainNow.ts), the same one the forecast's "now" follows, never the raw echo.
 */

export type RadarState =
  | { kind: 'ok' }
  /** Not read yet (the page is loading, or the main sheet has no radar outlook). */
  | { kind: 'loading' }
  /** The newest radar frame is too old: its clock time and how long ago, already in words. */
  | { kind: 'stale'; clock: string; ago: string }
  | { kind: 'failed' }
  | { kind: 'offline' }

export interface Verdict { headline: string; detail: string; basis: string | null }

export const BASIS = 'הערכה לפי תנועת הגשם בחצי השעה האחרונה'

const KIND = ['גשם', 'גשם קל', 'גשם', 'גשם חזק'] as const
const SIDE = ['צפונית', 'צפון־מזרחית', 'מזרחית', 'דרום־מזרחית', 'דרומית', 'דרום־מערבית', 'מערבית', 'צפון־מערבית']
const FROM = ['מצפון', 'מצפון־מזרח', 'ממזרח', 'מדרום־מזרח', 'מדרום', 'מדרום־מערב', 'ממערב', 'מצפון־מערב']
const TOWARD = ['צפונה', 'לצפון־מזרח', 'מזרחה', 'לדרום־מזרח', 'דרומה', 'לדרום־מערב', 'מערבה', 'לצפון־מערב']
/** Rain this close counts as "near" even when it is not heading here. */
export const NEAR_KM = 80
/** Within this, rain that is not on its way here is still called near; farther, the answer is that none is coming. */
export const CLOSE_KM = 25
/** Slower than this the rain is "almost not moving". */
const STILL_KMH = 4

export const octant = (deg: number) => Math.round((((deg % 360) + 360) % 360) / 45) % 8
const round = (n: number, to: number) => Math.max(to, Math.round(n / to) * to)

/** "כמה דקות", "כ־25 דקות", "כשעה", "כשעה וחצי". */
export function about(minutes: number): string {
  if (minutes <= 10) return 'כמה דקות'
  if (minutes < 55) return `כ־${round(minutes, 5)} דקות`
  if (minutes < 75) return 'כשעה'
  return 'כשעה וחצי'
}

export const distance = (km: number) => `כ־${round(km, km < 20 ? 5 : 10)} ק״מ`
/** "צפונית לך" — where a point lies from the place. */
export const side = (bearing: number) => `${SIDE[octant(bearing)]} לך`
/** "מערבית" — a wind by the side it blows from. */
export const windSide = (fromDeg: number) => SIDE[octant(fromDeg)]
/** "ממערב" — where rain moving along `heading` comes from. */
export const comingFrom = (heading: number) => FROM[octant(heading + 180)]
/** "מזרחה" — where rain moving along `heading` goes. */
export const goingTo = (heading: number) => TOWARD[octant(heading)]

const kind = (band: Band) => KIND[band]
/** "גשם קל", "גשם", "גשם חזק": the words for a radar band (never millimetres). */
export const bandWord = kind

/** The rain row's words for rain aloft that the dry air below evaporates. */
export const ALOFT = 'גשם בגובה, כנראה לא מגיע לקרקע'
/** The rain row's words for light rain on its way into air too dry for it (rainNow's `dryAir`). */
export const DRY_AIR = 'גשם קל מתקרב, כנראה לא יגיע לקרקע'
/** Rain may stand somewhere, but none is on its way to the place. */
export const NONE_COMING = 'לא נראה גשם בדרך אליך'
/** The rain row's words for the tail of a band passing over the place (rainNow's `ending`). */
export const ENDING = 'הגשם עובר, נגמר בדקות הקרובות'

/**
 * The headline for rain on its way, by band. Light rain reached the gauge about a third of the time when the radar
 * timed it (moderate 60 %, heavy 69 %; shamayim-data rain_timing/RESULTS.md), so it is offered as possible.
 */
const ARRIVING: Record<0 | 1 | 2 | 3, string> = { 0: 'גשם', 1: 'ייתכן גשם קל', 2: 'גשם', 3: 'גשם חזק' }

export function rainVerdict(state: RadarState, o: RainOutlook | null, clockIn: (minutes: number) => string,
  forecastRainAt: string | null, now: RainNow): Verdict {
  const model = forecastRainAt ? ` לפי התחזית: גשם בסביבות ${forecastRainAt}.` : ''
  if (state.kind === 'offline') return { headline: 'אין חיבור לרשת',
    detail: 'אי אפשר להציג את מפת הגשם בלי חיבור. התחזית בדף הראשי נשמרה מהעדכון האחרון.', basis: null }
  if (state.kind === 'failed') return { headline: 'אין כרגע תמונת מכ״ם', detail: `העננים מוצגים כרגיל.${model}`, basis: null }
  if (state.kind === 'stale') return { headline: 'אין תמונת מכ״ם עדכנית',
    detail: `התמונה האחרונה מ־${state.clock}, ${state.ago}. אי אפשר לדעת ממנה מה קורה עכשיו.`, basis: null }
  if (!o) return { headline: 'בודקים איפה הגשם…', detail: '', basis: null }

  if (now.kind === 'rain') {
    const headline = `יורד עכשיו ${kind(now.band)}`
    // The end time is the radar's only while the frame itself had the rain over the place.
    if (!o.now) return { headline, detail: now.by === 'gauge' ? 'מד הגשם הקרוב מדד גשם בחצי השעה האחרונה.' : '', basis: null }
    if (o.lastsFor === 'longer') return { headline, detail: 'נראה שיימשך עוד זמן מה.', basis: BASIS }
    if (o.lastsFor === null) return { headline, detail: 'לא ברור עדיין מתי ייפסק.', basis: null }
    return { headline, detail: `צפוי להיפסק בעוד ${about(o.lastsFor)}, בסביבות ${clockIn(o.lastsFor)}.`, basis: BASIS }
  }
  if (now.kind === 'ending') return { headline: ENDING,
    detail: o.motion ? `שולי ה${kind(now.band)} מעליך, והוא נע ${goingTo(o.motion.heading)}. ייתכן עוד טפטוף קל.`
      : 'שולי הגשם מעליך. ייתכן עוד טפטוף קל.', basis: BASIS }
  if (now.kind === 'aloft') return { headline: ALOFT,
    detail: `המכ״ם רואה ${kind(now.band)} מעליך, אבל האוויר ליד הקרקע יבש (לחות ${now.rh}%) והטיפות מתאדות בדרך.`, basis: null }
  if (now.kind === 'dry' && now.dryAir !== undefined) return { headline: DRY_AIR,
    detail: `${o.motion ? `מגיע ${comingFrom(o.motion.heading)}, אבל האוויר` : 'האוויר'} ליד הקרקע יבש (לחות ${now.dryAir}%) והטיפות מתאדות בדרך.`,
    basis: null }
  if (o.arrivesIn !== null) {
    const from = o.motion ? `מגיע ${comingFrom(o.motion.heading)}, ` : 'מגיע '
    const lasting = o.lastsFor === 'longer' ? ', ונראה שיימשך זמן רב'
      : typeof o.lastsFor === 'number' ? `, ויימשך ${about(o.lastsFor)}` : ''
    return {
      headline: `${ARRIVING[o.band]} בעוד ${about(o.arrivesIn)}`,
      detail: `${from}בסביבות ${clockIn(o.arrivesIn)}${lasting}.`,
      basis: BASIS,
    }
  }
  const near = o.nearest && o.nearest.km <= NEAR_KM ? o.nearest : null
  if (near) {
    const where = `${distance(near.km)} ${side(near.bearing)}`
    if (now.kind === 'dry' && now.dryNear !== undefined) return { headline: NONE_COMING,
      detail: `המכ״ם קולט הד ${where}, אבל האוויר כאן יבש (לחות ${now.dryNear}%) וייתכן שזה לא גשם שמגיע לקרקע.${model}`, basis: null }
    if (!o.motion) return { headline: `גשם ${distance(near.km)} ממך`,
      detail: `${side(near.bearing)}. לא ברור עדיין לאן הוא נע.`, basis: null }
    if (near.km > CLOSE_KM) return { headline: NONE_COMING, detail: (o.motion.kmh < STILL_KMH ? `הגשם הקרוב ${where}, כמעט לא זז.`
      : `הגשם הקרוב ${where}, נע ${goingTo(o.motion.heading)}.`) + model, basis: BASIS }
    if (o.motion.kmh < STILL_KMH) return { headline: 'גשם קרוב, כמעט לא זז', detail: `${where}.`, basis: BASIS }
    return { headline: 'גשם קרוב, אבל לא בדרך אליך',
      detail: `${where}, נע ${goingTo(o.motion.heading)}. לא צפוי להגיע בשעה וחצי הקרובה.`, basis: BASIS }
  }
  if (forecastRainAt) return { headline: 'אין גשם כרגע', detail: `התחזית צופה גשם בסביבות ${forecastRainAt}.`, basis: null }
  if (o.nearest) return { headline: NONE_COMING,
    detail: `הגשם הקרוב ${distance(o.nearest.km)} ${side(o.nearest.bearing)}.`, basis: null }
  return { headline: NONE_COMING, detail: 'אין גשם במכ״ם בכל הסביבה.', basis: null }
}

/**
 * The map's timing in numbers: the branch `rainVerdict` takes for an outlook that can be read (`state.kind === 'ok'`),
 * reduced to when rain starts or stops at the place. The summary reads these numbers (text/hazard.ts), so the two
 * never disagree. `dryFor` is the caller's (observedRain.ts `radarTiming`).
 */
export function mapTiming(o: RainOutlook, now: RainNow): Omit<RadarTiming, 'at' | 'dryFor'> {
  if (now.kind === 'rain') {
    // As the headline: the end time is the radar's only while the frame itself had the rain over the place.
    return { startsIn: null, stopsIn: o.now ? o.lastsFor : null, raining: true, band: now.band }
  }
  if (now.kind === 'ending') return { startsIn: null, stopsIn: 0, raining: true, band: now.band }
  if (now.kind === 'aloft') return { startsIn: null, stopsIn: null, raining: false, band: now.band }
  if (now.kind === 'dry' && now.dryAir !== undefined) return { startsIn: null, stopsIn: null, raining: false, band: 0 }
  if (o.arrivesIn !== null) return { startsIn: o.arrivesIn, stopsIn: null, raining: false, band: o.band }
  return { startsIn: null, stopsIn: null, raining: false, band: 0 }
}

/** Whether the main sheet should lead with the rain row: rain over the place (at the ground, aloft or passing), coming, or near. */
export function rainIsNear(o: RainOutlook | null, now: RainNow): boolean {
  if (now.kind === 'rain' || now.kind === 'aloft' || now.kind === 'ending') return true
  if (!o) return false
  if (o.arrivesIn !== null) return true
  if (now.kind === 'dry' && now.dryNear !== undefined) return false
  return (o.nearest?.km ?? Infinity) <= (o.motion ? CLOSE_KM : NEAR_KM)
}

/** The main sheet's rain row: the page's headline, or the model's time while the radar outlook is unknown. */
export function entryHeadline(o: RainOutlook | null, now: RainNow, clockIn: (minutes: number) => string,
  forecastRainAt: string | null): string {
  if (o) return rainVerdict({ kind: 'ok' }, o, clockIn, forecastRainAt, now).headline
  return forecastRainAt ? `גשם צפוי בסביבות ${forecastRainAt}` : 'גשם בדרך'
}

/** What a sighted person sees on the map, for screen readers (the canvas itself says nothing). */
export function mapSentence(placeName: string, o: RainOutlook | null): string {
  const base = `במפה: ${placeName} במרכז, טבעות ב־25 וב־50 ק״מ.`
  if (!o) return base
  if (o.now) return `${base} הגשם מעל ${placeName}.`
  // About half the opening view (~350 km across): farther rain is off the map.
  if (!o.nearest || o.nearest.km > 175) return `${base} אין גשם במכ״ם באזור המפה.`
  const moving = o.motion && o.motion.kmh >= STILL_KMH ? `, נע ${goingTo(o.motion.heading)}` : ''
  return `${base} הגשם הקרוב ${distance(o.nearest.km)} ${side(o.nearest.bearing)}${moving}.`
}
