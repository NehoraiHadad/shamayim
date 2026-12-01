import type { FeedbackKind } from '../../data/feedback'
import type { SendResult } from '../../data/feedbackSend'

/**
 * What the ladybird does (art/ladybug/ladybug.ts): the chosen kind while writing ("idea" brings the sun out), "busy"
 * while sending, "success" to fly off with it, "error" to play dead when it did not go.
 */
export function ladybugState(phase: 'edit' | 'sending' | SendResult, kind: FeedbackKind): string {
  if (phase === 'sending') return 'busy'
  if (phase === 'sent') return 'success'
  if (phase === 'busy' || phase === 'failed') return 'error'
  return kind
}
