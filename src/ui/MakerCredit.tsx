import styles from './MakerCredit.module.css'

/**
 * Who made the app, the last line of the footer, linked to their site. The mark is the "Ni" monogram of
 * nehoraihadad.com drawn flat for this size; its N takes the sheet's ink, so it reads in every light.
 */
export function MakerCredit() {
  return (
    <p className={styles.maker}>
      <a href="https://nehoraihadad.com/" target="_blank" rel="noreferrer">
        פותח ע״י נהוראי
        <svg viewBox="96 40 324 386" aria-hidden="true" focusable="false">
          <path d="M101 421V111H169L330 352V421H269L169 270V421Z" fill="currentColor" />
          <rect x="354" y="175" width="57" height="246" rx="10" fill="#2f74f0" />
          <circle cx="382" cy="115" r="36" fill="#4fc3f0" />
        </svg>
      </a>
    </p>
  )
}
