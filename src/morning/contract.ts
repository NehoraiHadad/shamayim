/**
 * The morning summary's contract, shared by the app, its service worker and the Worker (`worker/src/morning.ts`).
 * The Worker keeps a device's push address, the hour it asked for and its time zone, and at that hour sends an empty push.
 * The device then reads the forecast and words the notification itself (`pushWorker.ts`), so the place never leaves it for this.
 */
export const MORNING_TIMES = ['06:00', '06:30', '07:00', '07:30', '08:00'] as const
export type MorningTime = (typeof MORNING_TIMES)[number]
export const DEFAULT_TIME: MorningTime = '07:00'
/** The whole body, so the Worker can stop reading early. */
export const MAX_BODY_BYTES = 2 * 1024
const MAX_ENDPOINT = 1024

/** `at: null` stops the summary for this address. */
export interface MorningRequest {
  endpoint: string
  at: MorningTime | null
  zone: string
}

export const isMorningTime = (value: unknown): value is MorningTime => MORNING_TIMES.includes(value as MorningTime)

/** The browsers' own push services: the Worker sends nowhere else. */
const PUSH_HOSTS = ['fcm.googleapis.com', 'jmt17.google.com', 'updates.push.services.mozilla.com']
const PUSH_DOMAINS = ['.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com']

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_ENDPOINT) return false
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return url.protocol === 'https:' && url.port === '' && !url.username && !url.password
    && (PUSH_HOSTS.includes(url.hostname) || PUSH_DOMAINS.some((d) => url.hostname.endsWith(d)))
}

export function parseMorning(body: unknown): MorningRequest | null {
  if (!body || typeof body !== 'object') return null
  const { endpoint, at, zone } = body as Record<string, unknown>
  if (!isPushEndpoint(endpoint) || (at !== null && !isMorningTime(at))) return null
  if (typeof zone !== 'string' || zone.length > 64) return null
  return { endpoint, at, zone }
}
