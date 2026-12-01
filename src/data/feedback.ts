/**
 * The feedback button's contract, shared by the app and the Worker (`worker/src/feedback.ts`): what a report holds and the
 * one check both sides run. A report is a free text, its kind, an optional way to reach the sender, and, unless the sender
 * turns it off, a short technical context (`feedbackContext.ts`). No IP address and no device location are sent or kept:
 * the place is the one the app shows, rounded to about a kilometre.
 */
export const FEEDBACK_KINDS = ['bug', 'idea', 'other'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const MAX_TEXT = 2000
export const MAX_CONTACT = 200
/** A context value's longest string (the user agent is the long one). */
export const MAX_VALUE = 300
const MAX_CONTEXT_KEYS = 24
/** The whole body, so the Worker can stop reading early. */
export const MAX_BODY_BYTES = 8 * 1024

export type ContextValue = string | number | boolean | null
export type FeedbackContext = Record<string, ContextValue>

export interface Feedback {
  kind: FeedbackKind
  text: string
  /** A name or an address, only when the sender chose to leave one. */
  contact: string | null
  /** Null when the sender turned the technical details off. */
  context: FeedbackContext | null
}

const isKind = (value: unknown): value is FeedbackKind => FEEDBACK_KINDS.includes(value as FeedbackKind)

function cleanContext(value: unknown): FeedbackContext | null | undefined {
  if (value === null) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const entries = Object.entries(value)
  if (entries.length > MAX_CONTEXT_KEYS) return undefined
  for (const [key, v] of entries) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(key)) return undefined
    if (typeof v === 'string' ? v.length > MAX_VALUE : typeof v === 'number' ? !Number.isFinite(v) : v !== null && typeof v !== 'boolean') {
      return undefined
    }
  }
  return value as FeedbackContext
}

/** Exactly `{kind, text, contact, context}` within the limits, trimmed; null for anything else. */
export function parseFeedback(body: unknown): Feedback | null {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 4) return null
  const { kind, text, contact, context } = body as Record<string, unknown>
  if (!isKind(kind) || typeof text !== 'string') return null
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > MAX_TEXT) return null
  if (contact !== null && (typeof contact !== 'string' || contact.trim().length > MAX_CONTACT)) return null
  const cleaned = cleanContext(context)
  if (cleaned === undefined) return null
  return { kind, text: trimmed, contact: contact?.trim() || null, context: cleaned }
}
