import { THRESHOLDS as T } from '../../config/thresholds'
import { shownConfidence } from '../../domain/confidence'
import { clockOf } from '../../domain/time'
import type { DayPoint, Forecast, LocalTime } from '../../domain/types'
import { airLabel, dayPm10Mean, dustLevel } from '../../text/airQuality'
import { formatProb, uvLabel } from '../../text/format'
import { clockRange } from '../../text/isolate'
import { mm } from '../../text/phrases'
import { dailyPrecipitationLabel, type PrecipitationLabel } from '../../text/precipitation'
import { HourlyStrip } from '../hourly/HourlyStrip'
import { buildTimeline } from '../hourly/timeline'
import styles from './DayDetail.module.css'
import { middayPm10 } from './middaySky'

interface Props {
  day: DayPoint
  forecast: Forecast
  now: LocalTime
  nextDate: string | undefined
  precipitation?: PrecipitationLabel
}

const CONFIDENCE_TEXT = {
  high: 'תחזית יציבה',
  medium: 'ייתכנו שינויים קלים',
  low: 'תחזית לא יציבה, כדאי לבדוק שוב מחר',
} as const

/** Expanded day: that day's hours plus the numbers behind the row. */
export function DayDetail({ day, forecast, now, nextDate, precipitation = dailyPrecipitationLabel(day, forecast.hours) }: Props) {
  const from = `${day.date}T00:00`
  const to = nextDate ? `${nextDate}T00:00` : `${day.date}T23:59`
  const slots = buildTimeline(forecast, from, to, now, 2)
  const prob = day.precipProbMax
  const amount = precipitation === 'גשם' && day.precipSum >= T.rain.quoteMm ? `, כ־${mm(day.precipSum)}` : ''
  const chance = prob == null ? 'אין נתון על הסיכוי'
    : prob >= T.showRainProb || precipitation !== 'משקעים' || day.precipSum >= T.rain.quoteMm ? formatProb(prob) : 'לא צפויים'
  const confidence = shownConfidence(day, forecast.models ?? [])
  const facts = [
    { label: precipitation, value: `${chance}${amount}` },
    // The backup source has no gusts unless an IMS city forecast is near: unknown, not "up to 0".
    { label: 'רוח', value: forecast.fallback?.noGusts ? 'אין נתון על המשבים' : `משבים עד ${Math.round(day.windGustsMax)} קמ״ש` },
    { label: 'אור יום', value: clockRange(clockOf(day.sunrise), clockOf(day.sunset)) },
  ]
  const air = (forecast.air ?? []).filter((a) => a.time.startsWith(day.date))
  const uv = air.map((a) => a.uv).filter((v): v is number => v !== null)
  // The day's 24-hour PM10 mean, as Israel's air-quality values are set (text/airQuality.ts), not its worst hour.
  const pm10 = dayPm10Mean(air, day.date)
  if (uv.length) facts.push({ label: 'קרינת UV', value: uvLabel(Math.max(...uv)) })
  // A short plume at noon draws the day's window hazy while the 24-hour mean stays fair: say both.
  const passingHaze = pm10 !== null && ['clean', 'moderate'].includes(dustLevel(pm10)) && middayPm10(forecast.air, day.date) >= T.dust.light
  if (pm10 !== null) facts.push({ label: 'אוויר', value: `${airLabel(pm10)}${passingHaze ? ', אובך קל בצהריים' : ''}` })

  return (
    <div className={styles.detail}>
      {day.date !== now.slice(0, 10) && slots.length > 1 && <HourlyStrip slots={slots} label="לפי שעות" tone="sheet" />}
      <dl className={styles.facts}>
        {facts.map((t) => (
          <div key={t.label}>
            <dt>{t.label}</dt>
            <dd>{t.value}</dd>
          </div>
        ))}
        {confidence && (
          <div>
            <dt>ודאות</dt>
            <dd className={styles[confidence]}>
              <span className={styles.meter} aria-hidden="true">
                <i /><i /><i />
              </span>
              {CONFIDENCE_TEXT[confidence]}
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}
