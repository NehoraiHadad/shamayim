import type { Feedback } from './feedback'
import { feedbackUrl } from './weatherApi'

/** `sent`; `busy`: too many reports just now (try later); `failed`: the network or the Worker. */
export type SendResult = 'sent' | 'busy' | 'failed'

/** Sends a report to the Worker. Never throws. */
export async function sendFeedback(feedback: Feedback, url = feedbackUrl()): Promise<SendResult> {
  if (!url) return 'failed'
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(feedback), keepalive: true, signal: AbortSignal.timeout(10_000) })
    return res.ok ? 'sent' : res.status === 429 ? 'busy' : 'failed'
  } catch {
    return 'failed'
  }
}
