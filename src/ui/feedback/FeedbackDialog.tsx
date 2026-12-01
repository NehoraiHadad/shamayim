import { useEffect, useId, useRef, useState } from 'react'
import { FEEDBACK_KINDS, MAX_CONTACT, MAX_TEXT, type FeedbackKind } from '../../data/feedback'
import { feedbackContext, readDevice, type AppState } from '../../data/feedbackContext'
import { sendFeedback, type SendResult } from '../../data/feedbackSend'
import { IconButton } from '../IconButton'
import { CloseIcon } from '../icons'
import styles from './FeedbackDialog.module.css'
import { FeedbackIcon } from './FeedbackIcon'
import { LadybugStrip } from './LadybugStrip'
import { ladybugState } from './ladybugState'
import {
  AGAIN, ANIMATION_PAUSE, ANIMATION_PLAY, ATTACH, ATTACH_HINT, CLOSE, CONTACT_HINT, CONTACT_LABEL, KIND_LABEL, KINDS, RESULT, SEND, SENDING, TEXT_LABEL, TITLE,
  WHAT_IS_SENT,
} from './feedbackText'

/** What was typed and not sent yet, kept for this visit when the form is closed. */
const draft = { kind: 'bug' as FeedbackKind, text: '', contact: '', attach: true }

/**
 * The report form in a native modal <dialog> on the paper: the page behind is inert, Escape closes it, focus returns to
 * the button. The technical details are read when it opens and listed as they will be sent.
 */
export default function FeedbackDialog({ appState, onClose }: { appState: () => AppState; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const ids = useId()
  const [kind, setKind] = useState(draft.kind)
  const [body, setBody] = useState(draft.text)
  const [contact, setContact] = useState(draft.contact)
  const [attach, setAttach] = useState(draft.attach)
  const [phase, setPhase] = useState<'edit' | 'sending' | SendResult>('edit')
  // One snapshot a visit: the list shown is what is sent.
  const [context] = useState(() => feedbackContext(appState(), readDevice(), new Date()))

  useEffect(() => {
    Object.assign(draft, { kind, text: body, contact, attach })
  }, [kind, body, contact, attach])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal()
    text.current?.focus()
    return () => {
      element.close()
      opener?.focus()
    }
  }, [])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!body.trim() || phase === 'sending') return
    setPhase('sending')
    const result = await sendFeedback({ kind, text: body.trim(), contact: contact.trim() || null, context: attach ? context : null })
    setPhase(result)
    if (result === 'sent') Object.assign(draft, { text: '', contact: draft.contact })
  }
  const again = () => {
    setBody('')
    setPhase('edit')
    requestAnimationFrame(() => text.current?.focus())
  }
  // Writing again after a refused send clears the message (and wakes the ladybird).
  const edit = (value: string) => {
    setBody(value)
    if (phase === 'busy' || phase === 'failed') setPhase('edit')
  }
  const sent = phase === 'sent'

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={`${ids}-title`}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => event.target === event.currentTarget && onClose()}>
      <form className={styles.panel} onSubmit={submit}>
        <div className={styles.heading}>
          <h2 id={`${ids}-title`}>{TITLE}</h2>
          <IconButton label={CLOSE} onClick={onClose}><CloseIcon /></IconButton>
        </div>
        <LadybugStrip state={ladybugState(phase, kind)} pauseLabel={ANIMATION_PAUSE} playLabel={ANIMATION_PLAY} />

        {sent ? (
          <div className={styles.thanks}>
            <p role="status">{RESULT.sent}</p>
            <button type="button" className={styles.secondary} onClick={again}>{AGAIN}</button>
          </div>
        ) : (
          <>
            <fieldset className={styles.kinds}>
              <legend className="visually-hidden">{KIND_LABEL}</legend>
              {FEEDBACK_KINDS.map((option) => (
                <label key={option} className={styles.kind}>
                  <input type="radio" name="feedback-kind" value={option} checked={kind === option} onChange={() => setKind(option)} />
                  <span>
                    {option !== 'other' && <FeedbackIcon size={20} only={option} />}
                    {KINDS[option].name}
                  </span>
                </label>
              ))}
            </fieldset>

            <label className={styles.field}>
              <span className="visually-hidden">{TEXT_LABEL}</span>
              <textarea ref={text} className={styles.text} value={body} rows={4} maxLength={MAX_TEXT} required
                data-anidoodle="text" placeholder={KINDS[kind].prompt} onChange={(event) => edit(event.target.value)} />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>{CONTACT_LABEL}</span>
              <input className={styles.input} value={contact} maxLength={MAX_CONTACT} autoComplete="email" data-anidoodle="contact"
                aria-describedby={`${ids}-contact`} onChange={(event) => setContact(event.target.value)} />
              <span id={`${ids}-contact`} className={styles.hint}>{CONTACT_HINT}</span>
            </label>

            <div className={styles.attach}>
              <label className={styles.check}>
                <input type="checkbox" checked={attach} onChange={(event) => setAttach(event.target.checked)}
                  aria-describedby={`${ids}-attach`} />
                <span>{ATTACH}</span>
              </label>
              <p id={`${ids}-attach`} className={styles.hint}>{ATTACH_HINT}</p>
              {attach && (
                <details className={styles.details}>
                  <summary>{WHAT_IS_SENT}</summary>
                  <dl dir="ltr">
                    {Object.entries(context).map(([key, value]) => (
                      <div key={key}><dt>{key}</dt><dd>{value === null ? '—' : String(value)}</dd></div>
                    ))}
                  </dl>
                </details>
              )}
            </div>

            <p className={styles.status} role="status">{phase === 'busy' || phase === 'failed' ? RESULT[phase] : ''}</p>
            <button type="submit" className={styles.send} data-anidoodle="send" aria-disabled={!body.trim() || phase === 'sending'}>
              {phase === 'sending' ? SENDING : SEND}
            </button>
          </>
        )}
      </form>
    </dialog>
  )
}
