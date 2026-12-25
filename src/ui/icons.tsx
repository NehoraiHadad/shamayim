import styles from './icons.module.css'

interface IconProps {
  size?: number
  className?: string
}

export function ChevronIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

/** A raindrop before a chance of rain. */
export function DropIcon({ size = 9, className }: IconProps) {
  return (
    <svg width={size} height={size * 1.25} viewBox="0 0 8 10" fill="currentColor" className={className} aria-hidden="true">
      <path d="M4 .4C5.6 2.7 7.3 4.6 7.3 6.4a3.3 3.3 0 0 1-6.6 0C.7 4.6 2.4 2.7 4 .4Z" />
    </svg>
  )
}

/** A radar sweep: two rings, the beam and an echo. */
export function RadarIcon({ size = 22, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M17.7 6.3A8.5 8.5 0 1 0 20.5 12" />
      <path d="M14.8 9.2A4 4 0 1 0 16 12" />
      <path d="M12 12l7-7" />
      <circle cx="8.2" cy="8.4" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function CloseIcon({ size = 20, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

/** Points forward in reading order: right in LTR, flipped left in RTL via CSS. */
export function PlayIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"
      className={className ? `${styles.play} ${className}` : styles.play} aria-hidden="true">
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  )
}

export function PauseIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M6.5 5.5h3.5v13H6.5zm7.5 0h3.5v13H14z" />
    </svg>
  )
}
