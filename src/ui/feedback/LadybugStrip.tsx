import { useEffect, useRef, useState } from 'react'
import type { LadybugController } from './ladybug/ladybug.mjs'
import styles from './LadybugStrip.module.css'

/**
 * The ladybird on her grass blade, at the top of the form (art/ladybug/, drawn with anidoodle). She reads the
 * fields marked `data-anidoodle` inside the dialog: only their length and caret position, never the text. The module
 * loads with the form, bakes its drawings in about a second, and fades in; the form is usable meanwhile.
 */
export function LadybugStrip({ state, pauseLabel, playLabel }: { state: string; pauseLabel: string; playLabel: string }) {
  const host = useRef<HTMLDivElement>(null)
  const controller = useRef<LadybugController | null>(null)
  const [paused, setPaused] = useState(false)
  const [ready, setReady] = useState(false)
  const first = useRef(state)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let alive = true
    let mounted: LadybugController | null = null
    import('./ladybug/ladybug.mjs').then(({ mount, piece }) => {
      if (!alive) return
      // 2.5 device px per sheet px is sharp on a phone and keeps the drawings near 6 MB.
      mounted = mount(el, piece, { root: el.closest('dialog') ?? document, maxScale: 2.5, pauseControl: false, state: first.current })
      controller.current = mounted
      mounted.ready.then(() => alive && setReady(true), () => undefined)
    }).catch(() => undefined) // without the drawing the form works as before
    return () => {
      alive = false
      mounted?.destroy()
      controller.current = null
    }
  }, [])

  useEffect(() => {
    controller.current?.setState(state)
  }, [state])

  const toggle = () => {
    const c = controller.current
    if (!c) return
    if (c.paused) c.play()
    else c.pause()
    setPaused(c.paused)
  }

  return (
    <div className={styles.strip} data-ready={ready || undefined}>
      <div ref={host} className={styles.canvas} />
      {ready && (
        <button type="button" className={styles.pause} aria-pressed={paused} aria-label={paused ? playLabel : pauseLabel} onClick={toggle}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            {paused ? <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" /> : <path d="M3.5 2v8M8.5 2v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
          </svg>
        </button>
      )}
    </div>
  )
}
