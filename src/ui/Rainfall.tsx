import type { RainReport } from '../domain/rainfall'
import { nowIn } from '../domain/now'
import { shortDate } from '../domain/time'
import { ChevronIcon } from './icons'
import { WeatherIcon } from './WeatherIcon'
import styles from './Rainfall.module.css'

function Amount({ amount, trace }: { amount: number | null; trace?: boolean }) {
  if (trace) return <>טיפות בודדות</>
  if (amount === null) return <>אין נתון</>
  return <><bdi>{amount}</bdi> מ״מ</>
}

function Distance({ km }: { km: number }) {
  return <span className={styles.distance}>{km < 0.1 ? 'פחות מ־0.1' : <bdi>{km}</bdi>} ק״מ מכאן</span>
}

function Totals({ values }: { values: [string, number | null, boolean?][] }) {
  return <dl className={styles.totals}>{values.map(([label, amount, trace]) =>
    <div key={label}><dt>{label}</dt><dd><Amount amount={amount} trace={trace} /></dd></div>)}</dl>
}

/**
 * The two networks measure different windows (IMS: rolling 1/24/72 h; משקעים: a calendar day, up to two days old), so
 * their numbers differ almost always and comparing them filters nothing. משקעים shows what only it gives: the month and
 * the season. Its day shows only when it is the better answer for here: no IMS reading, or its gauge is nearer.
 * It is the second source: when it alone fails, it is left out without an error.
 */
function Reports({ report, retry }: { report: RainReport; retry: () => void }) {
  const { ims, cabri, status } = report
  const stamp = ims && nowIn('Asia/Jerusalem', new Date(ims.observedAt))
  const cabriDay = cabri && (!ims || cabri.distanceKm < ims.distanceKm)
  const imsDown = status.ims === 'unavailable'
  return (
    <div className={styles.body}>
      {ims && stamp && <section>
        <h3>{ims.station} <Distance km={ims.distanceKm} /></h3>
        <p><a href="https://ims.gov.il/he/Realtimeandaccumulatedobservations" target="_blank" rel="noreferrer">השירות המטאורולוגי</a>
          {' · '}עד <time dateTime={ims.observedAt}><bdi>{shortDate(stamp.slice(0, 10))}</bdi> בשעה <bdi>{stamp.slice(11)}</bdi></time></p>
        <Totals values={[['בשעה האחרונה', ims.hourMm], ['ב־24 שעות', ims.last24hMm], ['ב־72 שעות', ims.last72hMm]]} />
      </section>}
      {cabri && <section>
        <h3>{cabri.station} <Distance km={cabri.distanceKm} /></h3>
        <p><a href={cabri.url} target="_blank" rel="noreferrer">משקעים</a>
          {' · '}דיווח ל־<time dateTime={cabri.date}><bdi>{shortDate(cabri.date)}</bdi></time></p>
        <Totals values={[...(cabriDay ? [['ביום הדיווח', cabri.dayMm, cabri.trace] as [string, number | null, boolean]] : []),
          ['מתחילת החודש', cabri.monthMm], ['מתחילת העונה', cabri.seasonMm]]} />
      </section>}
      {ims && cabriDay && <p>תקופות המדידה חופפות בחלקן. אין לחבר את הכמויות.</p>}
      {!ims && <p role="status">
        {imsDown ? `נתוני ${cabri ? 'השירות המטאורולוגי' : 'הגשם'} אינם זמינים כרגע.`
          : `אין דיווח עדכני ${cabri ? 'מהשירות המטאורולוגי' : 'מתחנת מדידה'} בטווח של 15 ק״מ.`}
        {imsDown && <button type="button" onClick={retry}>ניסיון נוסף</button>}
      </p>}
    </div>
  )
}

export function Rainfall({ report, retry }: { report: RainReport | null; retry: () => void }) {
  const ims = report?.ims
  const cabri = report?.cabri
  return (
    <details className={styles.rain}>
      <summary>
        <WeatherIcon kind="rain" size={21} decorative />
        <span className={styles.label}>כמה גשם ירד?
          {(ims || cabri) && <span className={styles.station}>{ims?.station ?? cabri?.station}</span>}
        </span>
        <span className={styles.reading} aria-live="polite">
          {ims ? <><strong><Amount amount={ims.last24hMm} /></strong> ב־24 שעות</>
            : cabri && (cabri.trace || cabri.dayMm !== null) ? <><strong><Amount amount={cabri.dayMm} trace={cabri.trace} /></strong> ב־<bdi>{shortDate(cabri.date)}</bdi></>
              : !report ? 'טוען מדידות…' : cabri ? 'לפי תחנה' : 'אין מדידה עדכנית'}
        </span>
        <ChevronIcon className={styles.arrow} />
      </summary>
      {report && <Reports report={report} retry={retry} />}
    </details>
  )
}
