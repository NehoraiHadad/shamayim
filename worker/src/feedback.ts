/**
 * The app's feedback button (`src/ui/feedback/`): one KV key per report, `feedback:<UTC day>:<arrival ISO>:<random>`, the
 * report as JSON and its kind and place in the metadata, so a listing reads like a log. Kept for two years. No IP address is
 * kept; the arrival time and Cloudflare's country code are added here. Read them with `node scripts/feedback.mjs`.
 *
 * KV's free plan allows 1,000 writes a day for the whole account, which the hourly IMS runs also need, so reports stop at
 * DAILY_CAP a day (counted by listing that day's prefix, and remembered once reached), on top of the per-address limit.
 */
import { MAX_BODY_BYTES, parseFeedback } from '../../src/data/feedback'
import { plain } from './plain'
import { readSmall } from './voteBody'

export const FEEDBACK_PATH = '/v1/feedback'
export const FEEDBACK_PREFIX = 'feedback:'
export const DAILY_CAP = 100
const TTL_SECONDS = 2 * 365 * 24 * 3600

export type FeedbackKV = Pick<KVNamespace, 'put' | 'list'>

/** The day this isolate last saw the cap reached, so a flood does not also spend KV's listings. */
let fullDay: string | null = null

export function clearFeedbackMemory(): void {
  fullDay = null
}

async function countOf(kv: FeedbackKV, day: string): Promise<number> {
  const page = await kv.list({ prefix: `${FEEDBACK_PREFIX}${day}:`, limit: DAILY_CAP })
  return page.keys.length
}

/** `POST /v1/feedback` `{kind, text, contact, context}` (src/data/feedback.ts): 204 when kept. */
export async function takeFeedback(request: Request, kv: FeedbackKV | undefined, now: number, country: string | null): Promise<Response> {
  if (!kv) return plain(503, 'Feedback is not available')
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return plain(415, 'JSON expected')
  const text = await readSmall(request, MAX_BODY_BYTES)
  if (text === null) return plain(413, 'Body too large')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return plain(400, 'JSON expected')
  }
  const feedback = parseFeedback(body)
  if (!feedback) return plain(400, 'kind, text, contact and context are required')

  const receivedAt = new Date(now).toISOString()
  const day = receivedAt.slice(0, 10)
  try {
    if (fullDay === day || await countOf(kv, day) >= DAILY_CAP) {
      fullDay = day
      return plain(429, 'No more reports today')
    }
    const key = `${FEEDBACK_PREFIX}${day}:${receivedAt}:${crypto.randomUUID().slice(0, 8)}`
    const place = typeof feedback.context?.placeId === 'string' ? feedback.context.placeId : null
    await kv.put(key, JSON.stringify({ ...feedback, receivedAt, country }), {
      metadata: { kind: feedback.kind, place, named: feedback.contact !== null }, expirationTtl: TTL_SECONDS,
    })
    console.log(`[feedback] ${feedback.kind}`)
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    // KV over its daily limit: the app keeps the text and says so.
    return plain(503, 'Feedback is not available')
  }
}
