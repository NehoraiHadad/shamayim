import { lazy, Suspense, useState } from 'react'
import type { AppState } from '../../data/feedbackContext'
import styles from './FeedbackButton.module.css'
import { FeedbackIcon } from './FeedbackIcon'
import { OPEN } from './feedbackText'

const FeedbackDialog = lazy(() => import('./FeedbackDialog'))

/** A quiet pill at the top of the footer; the form loads only when it is opened. */
export function FeedbackButton({ appState }: { appState: () => AppState }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={styles.button} aria-haspopup="dialog" onClick={() => setOpen(true)} data-feedback>
        <FeedbackIcon />
        <span>{OPEN}</span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <FeedbackDialog appState={appState} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
