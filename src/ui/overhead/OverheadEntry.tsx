import { ChevronIcon, RadarIcon } from '../icons'
import { RAIN_MAP } from './rainMapName'
import styles from './OverheadEntry.module.css'

/** One entry point to the map. With rain to watch, the radar's answer leads and the map's name steps back under it. */
export function OverheadEntry({ headline, onOpen }: { headline: string | null; onOpen: () => void }) {
  return (
    <button type="button" className={styles.entry} aria-haspopup="dialog" data-overhead-entry
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        onOpen()
      }}>
      <RadarIcon className={styles.icon} />
      <span className={styles.words}>
        <span className={styles.lead}>{headline ?? RAIN_MAP}</span>
        {headline && <span className={styles.name}>{RAIN_MAP}</span>}
      </span>
      <ChevronIcon className={styles.chevron} />
    </button>
  )
}
