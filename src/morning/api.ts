import { morningUrl } from '../data/weatherApi'
import type { MorningTime } from './contract'

const TIMEOUT_MS = 10_000

/** The Worker's public key, which the browser ties the push address to. */
export async function serverKey(): Promise<Uint8Array<ArrayBuffer>> {
  const url = morningUrl()
  if (!url) throw new Error('No Worker')
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Morning HTTP ${res.status}`)
  const { key } = await res.json() as { key: string }
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** Asks for the summary at an hour on the device's own clock, or (null) stops it. */
export async function register(endpoint: string, at: MorningTime | null): Promise<void> {
  const url = morningUrl()
  if (!url) throw new Error('No Worker')
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, at, zone }), signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Morning HTTP ${res.status}`)
}
