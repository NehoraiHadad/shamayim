import { lazy, Suspense, useState } from 'react'
import type { Place } from '../../config/place'
import type { Forecast } from '../../domain/types'
import { morningUrl } from '../../data/weatherApi'
import styles from '../feedback/FeedbackButton.module.css'
import { OPEN } from './morningText'

const MorningDialog = lazy(() => import('./MorningDialog'))

/** In the footer, beside the feedback button and in its look; the dialog loads only when it is opened. Needs the Worker. */
export function MorningButton({ place, forecast }: { place: Place; forecast: Forecast }) {
  const [open, setOpen] = useState(false)
  if (morningUrl() === null) return null
  return (
    <>
      <button type="button" className={styles.button} aria-haspopup="dialog" onClick={() => setOpen(true)} data-morning-summary>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 7v3M4.6 11.6l1.8 1.5M19.4 11.6l-1.8 1.5" />
        </svg>
        <span>{OPEN}</span>
      </button>
      {open && <Suspense fallback={null}><MorningDialog place={place} forecast={forecast} onClose={() => setOpen(false)} /></Suspense>}
    </>
  )
}
