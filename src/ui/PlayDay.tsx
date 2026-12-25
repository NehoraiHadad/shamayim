import styles from './PlayDay.module.css'
import { PauseIcon, PlayIcon } from './icons'

/** Plays the coming 24 hours over the place: the sun's way, the clouds and the night, with the hero's figures along. */
export function PlayDay({ playing, onPlay, onStop }: { playing: boolean; onPlay: () => void; onStop: () => void }) {
  return (
    <button type="button" className={styles.play} data-play-day onClick={playing ? onStop : onPlay}
      aria-label={playing ? 'עצירה וחזרה לעכשיו' : 'הצגת 24 השעות הקרובות בתנועה'}>
      <span className={styles.pill}>
        {playing ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
        <span className={styles.label}>היממה בתנועה</span>
      </span>
    </button>
  )
}
