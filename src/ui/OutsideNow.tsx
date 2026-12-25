import type { OutsideFact } from '../text/outside'
import styles from './OutsideNow.module.css'

/** The air outside at a glance: wind, humidity, sun and air quality now. */
export function OutsideNow({ facts }: { facts: OutsideFact[] }) {
  if (!facts.length) return null
  return (
    <section className={styles.outside} aria-labelledby="outside-title">
      <h2 id="outside-title" className={styles.title}>עכשיו בחוץ</h2>
      <dl className={styles.facts}>
        {facts.map((f) => (
          <div key={f.id}>
            <dt>{f.label}</dt>
            <dd className={styles.value}>
              {f.value}
              {f.toward !== undefined && (
                <svg className={styles.vane} style={{ rotate: `${f.toward}deg` }} width="13" height="13" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M6 .8 9.6 11 6 8.8 2.4 11Z" />
                </svg>
              )}
            </dd>
            <dd className={styles.note}>{f.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
