import type { ReactNode } from 'react'
import type { ForecastFallback } from '../domain/types'
import styles from './Attribution.module.css'
import { MakerCredit } from './MakerCredit'
import { SceneFacts } from './SceneFacts'
import { chipsFor, creditsFor, type CreditUse, type Piece } from './credits'

/** The footer's opening note: how the forecast is made, and in fallback why it is from one model. */
function noteText(withIms: boolean, fallback: ForecastFallback | null): string {
  const tail = 'מהיום השישי והלאה זו הערכה כללית בלבד.'
  if (!fallback) {
    return `התחזית משלבת שני מודלים אירופיים${withIms ? ', ולימים הקרובים גם את תחזית השירות המטאורולוגי' : ''}. כשהם לא מסכימים, היום מסומן ״עשוי להשתנות״. ${tail}`
  }
  const ims = fallback.ims ? `, וסיכוי הגשם, הרוח והמשבים מהתחזית של השירות המטאורולוגי ל${fallback.ims.name}` : ''
  const unknown = fallback.noRainChance ? ' אין כרגע נתון על סיכוי הגשם.' : ''
  return `השירות הרגיל לא זמין כרגע, ולכן התחזית ממקור חלופי: מודל אירופי אחד (ECMWF דרך MET Norway)${ims}.${unknown} ${tail}`
}

/** Latin-script wording and links sit in a <bdi>, so "© 2026 ECMWF" keeps its order inside the Hebrew line. */
function PieceView({ piece }: { piece: Piece }) {
  if (typeof piece === 'string') return <>{piece}</>
  if ('en' in piece) return <bdi>{piece.en}</bdi>
  return <a href={piece.href} target="_blank" rel="noreferrer"><bdi>{piece.text}</bdi></a>
}

/**
 * The footer: the scene's line, the credit of every source in use (`credits.ts`: each provider's required wording),
 * how the forecast is made, and who made the app.
 */
export function Attribution({ facts, use, withIms = false, fallback = null, feedback }: {
  /** The feedback button, under the note. */
  feedback?: ReactNode
  /** The line about the scene (`text/sceneFacts`). */
  facts: string | null
  /** Which sources the screen shows something from. */
  use: CreditUse
  /** The IMS city forecasts and INCA were blended in (domain/correction/imsBlend), for the note. */
  withIms?: boolean
  /** The forecast is from the Worker's backup source (MET Norway), for the note. */
  fallback?: ForecastFallback | null }) {
  const credits = creditsFor(use)
  const chips = chipsFor(use)
  return (
    <footer className={styles.attribution}>
      {/* First, under the week whose tags it explains. */}
      <p className={styles.note}>{noteText(withIms, fallback)}</p>
      {feedback}
      <SceneFacts text={facts} />
      <h2 className={styles.heading}>מקורות המידע</h2>
      {use.ims.length > 0 && (
        // The IMS terms ask for a prominent, visible credit with both disclaimers: never folded away.
        <p className={styles.prominent}>
          חלק מהמידע מ<a href="https://ims.gov.il/" target="_blank" rel="noreferrer">השירות המטאורולוגי</a>,
          {' '}שאינו נושא באחריות למידע ולשימוש בו ואינו צד לפרסומו.
        </p>
      )}
      <ul className={styles.chips} aria-label="מקורות">
        {chips.map((chip) => (
          <li key={chip.text}>
            <a href={chip.href} target="_blank" rel="noreferrer"><bdi>{chip.text}</bdi></a>
          </li>
        ))}
      </ul>
      <details className={styles.details}>
        <summary>פרטים ורישיונות</summary>
        <ul className={styles.sources}>
          {credits.map((credit) => (
            <li key={credit.id}>
              {credit.id === 'copernicus' ? null : <>{credit.topic}: </>}
              {credit.pieces.map((piece, i) => <PieceView key={i} piece={piece} />)}
            </li>
          ))}
        </ul>
      </details>
      <MakerCredit />
    </footer>
  )
}
