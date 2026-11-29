/**
 * `/v1/sky-now?latitude=…&longitude=…`: the observed cloud map around a place (plan `docs/plans/sky-now.md`, A).
 *
 * The answer, for the newest slot that can be read and the two slots 15 and 30 minutes before it:
 * - `slot`: the newest slot's time (UTC, ISO).
 * - `size` (64) cells a side, `kmPerCell` (2.5 km of ground) apart; `centre`: the area pixel the box is centred on
 *   (every place within that pixel gets the same box); `offsetKm`: where the place itself lies from that centre.
 * - `slots`, newest first: `time`, `cells` and `tops`. `cells` is one character a cell, row-major, north row first:
 *   '.' clear, 'l' low (top under 2.5 km), 'm' mid (2.5–6 km), 'h' high cloud, 'c' cloud of unknown top, '?' no data.
 *   `cells` is null for a slot that could not be read: unknown, never clear. `tops` says whether the slot's
 *   cloud-top heights were read (without them every cloud is 'c').
 * - `motion`: how the cloud moved over the three slots (`skyMotion.ts`), or null. Measured only, never applied.
 */
import { plain } from './plain'
import { BOX_CELLS, boxAt, cutBox, KM_PER_CELL, offsetKm } from './sky'
import { skyMotion, type SkyMotion } from './skyMotion'
import { candidateSlots, isoSlot, readProduct, STEP_MS, type ProductRead, type SkySourceDeps } from './skySource'

export const SKY_NOW_PATH = '/v1/sky-now'
const AGREEING_SLOTS = 3

export interface SkySlot {
  time: string
  cells: string | null
  tops: boolean
}

export interface SkyNow {
  slot: string
  size: number
  kmPerCell: number
  centre: { lat: number; lon: number }
  offsetKm: { east: number; north: number }
  slots: SkySlot[]
  motion: SkyMotion | null
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

/** The sky map around a place; 400 outside the area, 502 when no recent slot can be read. */
export async function skyNow(lat: number, lon: number, deps: SkySourceDeps): Promise<Response> {
  const box = boxAt(lat, lon)
  if (!box) return plain(400, 'The sky map covers Israel and the area around it only')

  let newest: { slot: number; mask: ProductRead & { state: 'ok' } } | null = null
  let newerFailed = false
  for (const slot of candidateSlots(deps.now())) {
    const mask = await readProduct('clm', slot, deps)
    if (mask.state === 'ok') { newest = { slot, mask }; break }
    if (mask.state === 'failed') newerFailed = true
  }
  if (!newest) {
    return json({ error: true, reason: newerFailed ? 'Satellite images unavailable' : 'No recent satellite image' }, 502,
      { 'Cache-Control': 'no-store' })
  }

  const times = Array.from({ length: AGREEING_SLOTS }, (_, k) => newest!.slot - k * STEP_MS)
  const [masks, tops] = await Promise.all([
    Promise.all(times.map((t, k) => (k === 0 ? newest!.mask : readProduct('clm', t, deps)))),
    Promise.all(times.map((t) => readProduct('cth', t, deps))),
  ])
  const slots: SkySlot[] = times.map((t, k) => {
    const mask = masks[k], top = tops[k]
    const grid = top.state === 'ok' ? top.grid : null
    return { time: isoSlot(t), cells: mask.state === 'ok' ? cutBox(box, mask.grid, grid) : null, tops: grid !== null }
  })
  const answer: SkyNow = {
    slot: isoSlot(newest.slot),
    size: BOX_CELLS,
    kmPerCell: KM_PER_CELL,
    centre: { lat: round4(box.centre.lat), lon: round4(box.centre.lon) },
    offsetKm: offsetKm(box, lat, lon),
    slots,
    motion: skyMotion(slots.map((s) => s.cells)),
  }
  const headers: Record<string, string> = {
    'Cache-Control': 'public, max-age=300',
    'X-Fetched-At': String(newest.mask.fetchedAt),
  }
  // A newer slot may be out but EUMETView failed: this is the newest the Worker could read.
  if (newerFailed) Object.assign(headers, { 'X-Cache': 'STALE', 'X-Stale-Reason': 'upstream unreachable' })
  return json(answer, 200, headers)
}
