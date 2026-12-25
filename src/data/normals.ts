import type { Place } from '../config/place'
import type { DayNormal, LocalDate } from '../domain/types'
import { earlyFetch } from './earlyRequests'
import { column, num, obj } from './openMeteo/guards'
import { normalsUrl } from './weatherApi'

const FIELDS = ['tempMax', 'tempMaxSd', 'tempMin', 'gustMax', 'gustMaxSd'] as const
export type NormalsTable = Record<typeof FIELDS[number], number[]>
const KEEP_MS = 180 * 24 * 3600_000
const key = (id: string) => `shamayim:normals:v1:${id}`
/** The forecast waits for every side fetch, so a slow normals answer must not hold it long (it was 8 s, and the
 * Worker's first answer for a new place could take 10 s and end in 504 or 429). */
const TIMEOUT_MS = 3000
/** After a failure, do not ask again for this long: a failing route was asked at every open. A new place's first
 * table takes the Worker ~3–6 s; it finishes it in the background, so the next open after this pause finds it. */
const RETRY_AFTER_MS = 10 * 60_000
const failKey = (id: string) => `shamayim:normals:fail:${id}`

export function validateNormals(input: unknown): NormalsTable {
  const raw = obj(input, 'normals')
  return Object.fromEntries(FIELDS.map((field) => [field,
    column(raw, field, 366, 'normals').map((v) => num(v, `normals.${field}`)),
  ])) as NormalsTable
}

function read(placeId: string): NormalsTable | null {
  try {
    const raw = localStorage.getItem(key(placeId))
    if (!raw) return null
    const cached = JSON.parse(raw)
    const age = Date.now() - num(cached.savedAt, 'savedAt')
    return age >= 0 && age < KEEP_MS ? validateNormals(cached.table) : null
  } catch { return null }
}

export async function fetchNormals(place: Place, signal?: AbortSignal): Promise<NormalsTable | null> {
  const query = new URLSearchParams({ latitude: String(place.lat), longitude: String(place.lon) })
  // With the place's height the Worker moves the cell's normals to it without looking the height up.
  if (typeof place.elevation === 'number' && Number.isFinite(place.elevation)) query.set('elevation', String(Math.round(place.elevation)))
  const url = normalsUrl(query)
  if (!url) return null
  const cached = read(place.id)
  if (cached) return cached
  if (failedRecently(place.id)) return null
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  let table: NormalsTable
  try {
    const res = await earlyFetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout }, { once: true })
    if (!res.ok) throw new Error(`Normals HTTP ${res.status}`)
    table = validateNormals(await res.json())
  } catch (e) {
    if (!signal?.aborted) markFailed(place.id)  // the caller's own abort is not the route's failure
    throw e
  }
  try {
    localStorage.setItem(key(place.id), JSON.stringify({ savedAt: Date.now(), table }))
  } catch { /* Storage may be blocked or full. */ }
  return table
}

function failedRecently(placeId: string): boolean {
  try {
    const at = Number(localStorage.getItem(failKey(placeId)))
    return at > 0 && Date.now() - at >= 0 && Date.now() - at < RETRY_AFTER_MS
  } catch { return false }
}

function markFailed(placeId: string): void {
  try { localStorage.setItem(failKey(placeId), String(Date.now())) } catch { /* Storage may be blocked. */ }
}

/** Always index a leap year, including for dates in non-leap forecast years. */
export function normalsFor(table: NormalsTable, dates: LocalDate[]): Record<LocalDate, DayNormal> {
  return Object.fromEntries(dates.map((date) => {
    const slot = (Date.parse(`2000-${date.slice(5)}T00:00:00Z`) - Date.UTC(2000, 0, 1)) / 86400_000
    const day: DayNormal = { tempMax: table.tempMax[slot], tempMaxSd: table.tempMaxSd[slot],
      tempMin: table.tempMin[slot], gustMax: table.gustMax[slot], gustMaxSd: table.gustMaxSd[slot] }
    return [date, day]
  }))
}
