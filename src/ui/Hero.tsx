import { THRESHOLDS as T } from '../config/thresholds'
import { conditionLabel, conditionOf, type ConditionKind } from '../domain/conditions'
import { sameLocalHour } from '../domain/now'
import { clockOf, datePart, shortDate } from '../domain/time'
import type { CurrentWeather, LocalTime } from '../domain/types'
import { formatTemp } from '../text/format'
import { ltr, tempText } from '../text/isolate'
import styles from './Hero.module.css'
import { WeatherIcon } from './WeatherIcon'
import { useCountUp } from './useCountUp'

const SHOW_GUSTS_FROM = 20

/** Feels-like when it differs noticeably, else notable gusts, else nothing. */
function secondLine(c: CurrentWeather): string | null {
  const feels = Math.round(c.feelsLike)
  if (Math.abs(feels - Math.round(c.temperature)) >= T.feelsLikeDelta) return `מרגיש כמו ${tempText(feels)}`
  if (c.windGusts >= SHOW_GUSTS_FROM) return `משבים עד ${Math.round(c.windGusts)} קמ״ש`
  return null
}

/** An hour looked at on the strip or the valley, shown in the hero in now's place. */
export interface ShownHour { time: LocalTime; temperature: number; kind: ConditionKind; isDay: boolean }

/**
 * The temperature with its time when the latest available value comes from a different hour.
 */
export function Hero({ current, now, shown = null }: { current: CurrentWeather; now: LocalTime; shown?: ShownHour | null }) {
  // A refresh counts to its new value; a shown hour's figure is that hour's at once, or it would trail the time beside it.
  const counted = useCountUp(Math.round(current.temperature))
  const temp = shown ? Math.round(shown.temperature) : counted
  const kind = shown?.kind ?? conditionOf(current.weatherCode, current.cloudCover)
  const isDay = shown?.isDay ?? current.isDay
  const line = secondLine(current)
  const isNow = sameLocalHour(current.time, now)
  const date = datePart(current.time)
  const day = date.slice(0, 4) === now.slice(0, 4) ? shortDate(date) : `${shortDate(date)}.${date.slice(0, 4)}`

  return (
    <section className={styles.hero} aria-label={shown ? `מזג האוויר ב־${clockOf(shown.time)}` : isNow ? 'מזג האוויר עכשיו' : 'נתוני מזג אוויר שמורים'}>
      {shown || isNow ? <span className={styles.now} aria-hidden="true">
        <WeatherIcon kind={kind} isDay={isDay} size={19} decorative />
        {shown ? <span>{datePart(shown.time) > datePart(now) && 'מחר '}<bdi className={styles.clock}>{clockOf(shown.time)}</bdi></span> : 'עכשיו'} · {conditionLabel(kind, isDay)}
      </span> : (
        <span className={styles.now}>
          {current.time < now ? 'נתון אחרון' : 'תחזית שמורה'} מ־<time dateTime={current.time}><bdi>{day}</bdi> ב־<bdi>{clockOf(current.time)}</bdi></time>
        </span>
      )}
      <p className={styles.temp}>
        <span className="visually-hidden">{ltr(formatTemp(shown?.temperature ?? current.temperature, false))} מעלות, {conditionLabel(kind, isDay)}</span>
        <span className={styles.digits} data-intro="digits" aria-hidden="true">
          {formatTemp(temp, false)}
          <span className={styles.degree}>°</span>
        </span>
      </p>
      {/* It is about now: hidden, with its room kept, while another hour is shown. */}
      {line && <p className={styles.line} data-intro="cond" style={shown ? { visibility: 'hidden' } : undefined}>{line}</p>}
    </section>
  )
}
