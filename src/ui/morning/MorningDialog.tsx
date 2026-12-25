import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Place } from '../../config/place'
import type { Forecast } from '../../domain/types'
import { DEFAULT_TIME, MORNING_TIMES, type MorningTime } from '../../morning/contract'
import type { MorningPrefs } from '../../morning/prefs'
import { currentPrefs, supportOf, turnOff, turnOn } from '../../morning/subscription'
import { morningNote } from '../../morning/summary'
import form from '../feedback/FeedbackDialog.module.css'
import { IconButton } from '../IconButton'
import { CloseIcon } from '../icons'
import styles from './MorningDialog.module.css'
import {
  BUSY, CLOSE, INSTALL, INSTALL_STEPS, INTRO, moveText, onText, PRIVACY, RESULT, SAMPLE, SAVE, TIME_LABEL, TITLE, TURN_OFF, TURN_ON, UNSUPPORTED,
} from './morningText'

/** The sample is worded as of seven in the morning of the first whole day in the forecast: today's, before seven, or tomorrow's. */
function sampleOf(place: Place, forecast: Forecast) {
  const now = forecast.current.time
  const day = forecast.days.find((d) => `${d.date}T07:00` >= now)
  const time = day ? `${day.date}T07:00` : now
  return morningNote(place, forecast, time, forecast.fetchedAt)
}

/** Signing up for the morning summary, in the feedback form's sheet: the page behind is inert, and Escape closes it. */
export default function MorningDialog({ place, forecast, onClose }: { place: Place; forecast: Forecast; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [support] = useState(() => supportOf(window))
  const [active, setActive] = useState<MorningPrefs | null>(null)
  const [at, setAt] = useState<MorningTime>(DEFAULT_TIME)
  const [busy, setBusy] = useState(support === 'yes')
  const [result, setResult] = useState<keyof typeof RESULT | null>(null)
  const sample = useMemo(() => sampleOf(place, forecast), [place, forecast])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal()
    return () => {
      element.close()
      opener?.focus()
    }
  }, [])

  useEffect(() => {
    if (support !== 'yes') return
    let mounted = true
    currentPrefs().catch(() => null).then((prefs) => {
      if (!mounted) return
      setActive(prefs)
      if (prefs) setAt(prefs.at)
      setBusy(false)
    })
    return () => { mounted = false }
  }, [support])

  const moves = active !== null && active.place.id !== place.id
  const changed = active === null || moves || active.at !== at

  const save = async () => {
    setBusy(true)
    setResult(null)
    const done = await turnOn(place, at, active ? null : sample)
    if (done === 'on') setActive({ place, at })
    setResult(done === 'on' && active ? 'saved' : done)
    setBusy(false)
  }
  const stop = async () => {
    setBusy(true)
    const done = await turnOff()
    if (done) setActive(null)
    setResult(done ? 'off' : 'failed')
    setBusy(false)
  }

  return (
    <dialog ref={dialog} className={form.dialog} aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className={form.panel}>
        <div className={form.heading}>
          <h2 id={`${id}-title`}>{TITLE}</h2>
          <IconButton label={CLOSE} onClick={onClose}><CloseIcon /></IconButton>
        </div>
        <p className={styles.intro}>{INTRO}</p>
        <figure className={styles.sample}>
          <figcaption>{SAMPLE}</figcaption>
          <div className={styles.note}>
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="36" height="36" />
            <div><strong>{sample.title}</strong><p>{sample.body}</p></div>
          </div>
        </figure>

        {support === 'no' && <p className={styles.intro}>{UNSUPPORTED}</p>}
        {support === 'install' && (
          <div className={styles.intro}>
            <p>{INSTALL}</p>
            <ol>{INSTALL_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
          </div>
        )}
        {support === 'yes' && (
          <>
            <div className={styles.when}>
              <span className={form.label} id={`${id}-time`}>{TIME_LABEL}</span>
              <div role="radiogroup" aria-labelledby={`${id}-time`} className={`${form.kinds} ${styles.times}`}>
                {MORNING_TIMES.map((time) => (
                  <label key={time} className={form.kind}>
                    <input type="radio" name="morning-time" value={time} checked={at === time} onChange={() => { setAt(time); setResult(null) }} />
                    <span>{time}</span>
                  </label>
                ))}
              </div>
            </div>
            <p className={form.status} role="status">
              {[active && onText(active.place.nameHe, active.at), result && RESULT[result], moves && moveText(place.nameHe)].filter(Boolean).join(' ')}
            </p>
            {changed && (
              <button type="button" className={form.send} aria-disabled={busy} onClick={() => { if (!busy) void save() }}>
                {busy ? BUSY : active ? SAVE : TURN_ON}
              </button>
            )}
            {active && (
              <button type="button" className={form.secondary} aria-disabled={busy} onClick={() => { if (!busy) void stop() }}>{TURN_OFF}</button>
            )}
            <p className={form.hint}>{PRIVACY}</p>
          </>
        )}
      </div>
    </dialog>
  )
}
