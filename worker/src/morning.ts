/**
 * The morning summary's sender (src/morning/): one Durable Object keeps each device's push address, hour and time zone, and
 * its alarm wakes it at the next hour due. The push is empty: the device reads the forecast and words the note itself, so no
 * place is kept here and nothing needs encrypting.
 *
 * Why a Durable Object: the hourly cron already spends most of the free plan's 50 external fetches a run, fires at 25 past,
 * and KV's 1,000 writes a day are for the whole account. An alarm run has its own 50 fetches; more devices take more runs.
 *
 * The VAPID key pair (RFC 8292) is made here on first use and kept in the object's storage, so there is no secret to set or
 * leak. Losing it would end every subscription, which losing the object would anyway.
 */
import { MAX_BODY_BYTES, parseMorning } from '../../src/morning/contract'
import { isTimeZone, localStamp, nextDate, utcOf } from './localTime'
import { plain } from './plain'
import { readSmall } from './voteBody'

export const MORNING_PATH = '/v1/morning'
/** Devices kept at most; past it new ones are refused, so a flood cannot fill the account's daily limits. */
export const MAX_DEVICES = 5000
/** Pushes a run: under the free plan's 50 external fetches. */
export const BATCH = 45
/** A push not delivered within this is dropped by the push service: a morning summary at noon helps nobody. */
const TTL_SECONDS = 2 * 3600
/** A run this late (an outage) sends nothing and waits for the next morning. */
const MAX_LATE_MS = 2 * 3600_000
/** Refusals in a row after which an address is dropped (404 and 410 drop it at once). */
const MAX_FAILS = 5
/** A signed token lives this long (RFC 8292 allows 24 h). */
const TOKEN_SECONDS = 12 * 3600
/** RFC 8292's contact for the push services. */
const CONTACT = 'https://shamayim.nehoraihadad.com'

/** The next time the clock in `zone` shows `at`, strictly after `now`. */
export function nextAt(at: string, zone: string, now: number): number {
  const today = localStamp(now, zone).slice(0, 10)
  const due = utcOf(`${today}T${at}`, zone)
  return due > now ? due : utcOf(`${nextDate(today)}T${at}`, zone)
}

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const EC = { name: 'ECDSA', namedCurve: 'P-256' }

interface Keys { sign: CryptoKey; publicKey: string }
interface Device extends Record<string, SqlStorageValue> { endpoint: string; at: string; zone: string; next: number; fails: number }

/** What the object uses of its state. */
export interface MorningState {
  storage: Pick<DurableObjectStorage, 'setAlarm' | 'deleteAlarm'> & { sql: Pick<SqlStorage, 'exec'> }
  blockConcurrencyWhile<T>(run: () => Promise<T>): Promise<T>
}

export class MorningPush {
  private keys: Promise<Keys> | null = null
  private readonly tokens = new Map<string, { value: string; until: number }>()
  private readonly state: MorningState

  constructor(state: MorningState) {
    this.state = state
    this.sql.exec('CREATE TABLE IF NOT EXISTS keys (id INTEGER PRIMARY KEY, jwk TEXT NOT NULL)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS devices (endpoint TEXT PRIMARY KEY, at TEXT NOT NULL, zone TEXT NOT NULL, '
      + 'next INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID')
    this.sql.exec('CREATE INDEX IF NOT EXISTS due ON devices (next)')
  }

  private get sql() {
    return this.state.storage.sql
  }

  /** `GET`: the public key. `POST` (a body the Worker has checked): sign up, move or stop. */
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'GET') return Response.json({ key: (await this.loadKeys()).publicKey })
    const { endpoint, at, zone } = parseMorning(await request.json())!
    if (at === null) {
      this.sql.exec('DELETE FROM devices WHERE endpoint = ?', endpoint)
    } else {
      const known = this.sql.exec('SELECT 1 AS one FROM devices WHERE endpoint = ?', endpoint).toArray().length > 0
      if (!known && this.count() >= MAX_DEVICES) return plain(429, 'No more devices')
      this.sql.exec('INSERT INTO devices (endpoint, at, zone, next) VALUES (?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET '
        + 'at = excluded.at, zone = excluded.zone, next = excluded.next, fails = 0', endpoint, at, zone, nextAt(at, zone, Date.now()))
    }
    await this.wakeForNext()
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  }

  /** Sends what is due, a batch a run, and sets the next run. */
  async alarm(): Promise<void> {
    const now = Date.now()
    const due = this.sql.exec<Device>('SELECT * FROM devices WHERE next <= ? ORDER BY next LIMIT ?', now, BATCH).toArray()
    // Tomorrow is written first: a run that dies and is retried never sends twice.
    for (const d of due) this.sql.exec('UPDATE devices SET next = ? WHERE endpoint = ?', nextAt(d.at, d.zone, now), d.endpoint)
    const sending = due.filter((d) => now - d.next < MAX_LATE_MS)
    const sent = await Promise.all(sending.map((d) => this.send(d, now)))
    if (due.length) console.log(`[morning] ${sent.filter(Boolean).length} of ${due.length} sent, ${this.count()} devices`)
    await this.wakeForNext()
  }

  private count(): number {
    return Number(this.sql.exec('SELECT COUNT(*) AS n FROM devices').toArray()[0].n)
  }

  private async wakeForNext(): Promise<void> {
    const next = this.sql.exec('SELECT MIN(next) AS next FROM devices').toArray()[0].next
    if (next === null) await this.state.storage.deleteAlarm()
    else await this.state.storage.setAlarm(Math.max(Number(next), Date.now()))
  }

  private async send({ endpoint, fails }: Device, now: number): Promise<boolean> {
    let status = 0
    try {
      const { publicKey } = await this.loadKeys()
      const token = await this.token(new URL(endpoint).origin, now)
      const res = await fetch(endpoint, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: {
        Authorization: `vapid t=${token}, k=${publicKey}`, TTL: String(TTL_SECONDS), Urgency: 'high', Topic: 'morning', 'Content-Length': '0' } })
      status = res.status
      await res.body?.cancel()
    } catch (err) {
      console.warn('[morning] push failed', err instanceof Error ? err.name : 'error')
    }
    if (status >= 200 && status < 300) {
      if (fails) this.sql.exec('UPDATE devices SET fails = 0 WHERE endpoint = ?', endpoint)
      return true
    }
    if (status) console.warn(`[morning] ${new URL(endpoint).hostname} answered ${status}`)
    // The push service being down or busy says nothing about the address.
    const refused = status >= 400 && status < 500 && status !== 429
    if (status === 404 || status === 410 || (refused && fails + 1 >= MAX_FAILS)) this.sql.exec('DELETE FROM devices WHERE endpoint = ?', endpoint)
    else if (refused) this.sql.exec('UPDATE devices SET fails = fails + 1 WHERE endpoint = ?', endpoint)
    return false
  }

  /** One key pair for good; two first requests at once must not make two. */
  private loadKeys(): Promise<Keys> {
    return this.keys ??= this.state.blockConcurrencyWhile(async () => {
      let jwk = this.sql.exec<{ jwk: string }>('SELECT jwk FROM keys WHERE id = 1').toArray()[0]?.jwk
      if (!jwk) {
        const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']) as CryptoKeyPair
        jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey))
        this.sql.exec('INSERT INTO keys (id, jwk) VALUES (1, ?)', jwk)
      }
      const key = JSON.parse(jwk) as JsonWebKey
      const part = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
      return {
        sign: await crypto.subtle.importKey('jwk', key, EC, false, ['sign']),
        // The uncompressed point, as the browsers and the push services take it.
        publicKey: base64url(new Uint8Array([4, ...part(key.x!), ...part(key.y!)])),
      }
    })
  }

  /** The signed token for one push service, kept while most of its life is left. */
  private async token(audience: string, now: number): Promise<string> {
    const kept = this.tokens.get(audience)
    if (kept && kept.until > now) return kept.value
    const text = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)))
    const body = `${text({ typ: 'JWT', alg: 'ES256' })}.${text({ aud: audience, exp: Math.floor(now / 1000) + TOKEN_SECONDS, sub: CONTACT })}`
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, (await this.loadKeys()).sign, new TextEncoder().encode(body))
    const value = `${body}.${base64url(signature)}`
    this.tokens.set(audience, { value, until: now + TOKEN_SECONDS * 500 })
    return value
  }
}

/** `/v1/morning`: `GET` the public key, `POST` `{endpoint, at, zone}` (src/morning/contract.ts), 204 when kept. */
export async function morning(request: Request, objects: DurableObjectNamespace | undefined): Promise<Response> {
  if (!objects) return plain(503, 'The morning summary is not available')
  const object = objects.get(objects.idFromName('morning'))
  try {
    if (request.method === 'GET') {
      const { key } = await (await object.fetch('https://morning/')).json() as { key: string }
      return Response.json({ key }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return plain(415, 'JSON expected')
    const text = await readSmall(request, MAX_BODY_BYTES)
    if (text === null) return plain(413, 'Body too large')
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return plain(400, 'JSON expected')
    }
    const checked = parseMorning(body)
    if (!checked || !isTimeZone(checked.zone)) return plain(400, 'endpoint, at and zone are required')
    return await object.fetch('https://morning/', { method: 'POST', body: JSON.stringify(checked) })
  } catch (err) {
    console.warn('[morning] unavailable', err instanceof Error ? err.message : err)
    return plain(503, 'The morning summary is not available')
  }
}
