import styles from './FeedbackIcon.module.css'

/**
 * A cloud that is also a speech bubble. Inside, a ladybug (something is wrong) and a small sun (an idea) take turns,
 * slowly; with reduced motion the ladybug stays. The outline follows the text colour; the two guests keep their own.
 */
export function FeedbackIcon({ size = 26, only }: { size?: number; only?: 'bug' | 'idea' }) {
  return (
    <svg className={styles.icon} data-only={only} width={size * 32 / 28} height={size} viewBox="0 0 32 28" aria-hidden="true">
      <path className={styles.cloud}
        d="M24.4 21.2a4.6 4.6 0 0 0 .7-9.15 6.7 6.7 0 0 0-12.6-2.2 5.1 5.1 0 0 0-5.6 4.9 3.3 3.3 0 0 0 .9 6.45h2.1l-2.3 4.3 5.9-4.3Z" />
      {/* Both guests sit at the middle of the cloud's belly. */}
      <g transform="translate(2 -1.4)">
      <g className={styles.bug}>
        <g className={styles.crawl}>
          <g transform="translate(16 16.3) scale(.9) translate(-16 -16.3)">
          {/* Legs first, under the shell: three a side, the middle pair longest. */}
          <path className={styles.legs} d="M14.6 14.4l-1.3-1.1M16.6 13.9l-.2-1.6M18.6 14.4l.9-1.2M14.6 18.2l-1.3 1.1M16.6 18.7l-.2 1.6M18.6 18.2l.9 1.2" />
          <path className={styles.head} d="M19.6 14.5a1.9 1.9 0 0 1 0 3.6c-.5 0-.8-.8-.8-1.8s.3-1.8.8-1.8Z" />
          <path className={styles.legs} d="M20.9 15.1l1.2-1M20.9 17.5l1.2 1" />
          {/* The two wing cases meet on a line down the back. */}
          <path className={styles.shell} d="M19.4 16.3c0 2-1.8 3.3-3.9 3.3s-3.6-1.4-3.6-3.3 1.5-3.3 3.6-3.3 3.9 1.3 3.9 3.3Z" />
          <path className={styles.seam} d="M19.3 16.3h-7.3" />
          <circle className={styles.spot} cx="17.4" cy="14.6" r=".7" />
          <circle className={styles.spot} cx="17.4" cy="18" r=".7" />
          <circle className={styles.spot} cx="14.3" cy="14.9" r=".6" />
          <circle className={styles.spot} cx="14.3" cy="17.7" r=".6" />
          </g>
        </g>
      </g>
      <g className={styles.idea}>
        <g className={styles.rays}>
          <path d="M16.2 11.4v1.1M16.2 20.1v1.1M11.4 16.3h1.1M19.9 16.3h1.1M12.8 12.9l.8.8M18.8 18.9l.8.8M12.8 19.7l.8-.8M18.8 13.7l.8-.8" />
        </g>
        <circle className={styles.sun} cx="16.2" cy="16.3" r="2.3" />
      </g>
      </g>
    </svg>
  )
}
