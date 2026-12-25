import type { Place } from '../config/place'
import styles from '../ui/feedback/FeedbackButton.module.css'
import { displayPath } from './placeLink'

/** From the footer to this place's full-screen display, beside the feedback button and in its look. */
export function DisplayLink({ place }: { place: Place }) {
  return (
    <a className={styles.button} href={import.meta.env.BASE_URL + displayPath(place)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /></svg>
      <span>תצוגה למסך מלא</span>
    </a>
  )
}
