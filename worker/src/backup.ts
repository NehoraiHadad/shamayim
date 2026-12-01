/**
 * A durable copy of the last good answer per query, for when Open-Meteo is down longer than the Cache API's copy lasts.
 *
 * The Cache API is per data centre and may evict a key that few people ask for, so after hours of upstream 503s a
 * place can be left with nothing to serve (seen 2026-11-30 to 12-01, "The service is overloaded"). This copy lives in
 * R2 (`wrangler.toml` [[r2_buckets]] BACKUP): global, kept, and with room for one write per place an hour. Workers
 * KV is not used for it: its free plan allows 1,000 writes a day for the whole account, places come from GPS (one key
 * each), and the live correction and the forecast log write to the same namespace.
 */
import type { Stored } from './store'

const HOUR = 3600_000
/** A place's copy is replaced at most this often (the R2 writes stay at most one per place an hour). */
export const BACKUP_EVERY_MS = HOUR
const MEMORY_LIMIT = 500

export interface Backup {
  get(name: string): Promise<Stored | null>
  /** When the copy under `name` left upstream (its `fetchedAt`), or null if there is none. */
  storedAt(name: string): Promise<number | null>
  put(name: string, stored: Stored): Promise<void>
}

/** When this isolate last saw each copy written; saves a metadata read on most successful fetches. */
const written = new Map<string, number>()

export function clearBackupMemory(): void {
  written.clear()
}

function remember(name: string, at: number): void {
  written.delete(name)
  written.set(name, at)
  if (written.size > MEMORY_LIMIT) written.delete(written.keys().next().value as string)
}

/** The object name for a route's canonical query: a hash, since the forecast query is long. */
export async function backupName(route: string, query: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(query))
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${route}/${hex}`
}

/** Keeps `stored` unless a copy younger than BACKUP_EVERY_MS is already there. */
export async function keepBackup(backup: Backup, name: string, stored: Stored): Promise<void> {
  const last = written.get(name) ?? await backup.storedAt(name)
  if (last !== null && stored.fetchedAt - last < BACKUP_EVERY_MS) {
    remember(name, last)
    return
  }
  await backup.put(name, stored)
  remember(name, stored.fetchedAt)
}

/** The Backup on an R2 bucket: the body as the object, `fetchedAt` and the content type as its metadata. */
export function r2Backup(bucket: R2Bucket): Backup {
  const fetchedAtOf = (meta: Record<string, string> | undefined) => {
    const at = Number(meta?.fetchedAt)
    return Number.isFinite(at) && at > 0 ? at : null
  }
  return {
    async get(name) {
      const obj = await bucket.get(name)
      if (!obj) return null
      const fetchedAt = fetchedAtOf(obj.customMetadata)
      if (fetchedAt === null) return null
      return { status: 200, body: await obj.text(), contentType: obj.httpMetadata?.contentType ?? 'application/json', fetchedAt }
    },
    async storedAt(name) {
      const head = await bucket.head(name)
      return head ? fetchedAtOf(head.customMetadata) : null
    },
    async put(name, stored) {
      await bucket.put(name, stored.body, {
        httpMetadata: { contentType: stored.contentType },
        customMetadata: { fetchedAt: String(stored.fetchedAt) },
      })
    },
  }
}
