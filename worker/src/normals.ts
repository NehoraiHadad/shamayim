const SLOTS = 366
const RADIUS = 7
const OFFSETS = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335]
const COLUMNS = ['temperature_2m_max', 'temperature_2m_min', 'wind_gusts_10m_max'] as const

/**
 * `/v1/normals` (docs: README "Weather proxy"). Until 18 Dec 2026 one archive request asked for all of 1991–2020 at the
 * place's exact coordinates: ~783 "calls" by Open-Meteo's counting (each 14 days is one), over its 600-a-minute limit,
 * 38 s to answer — the Worker gave up at 10 s (504) and every GPS position was a new miss. Now:
 *  - the place snaps to a 0.1° cell (SNAP_DEG, ERA5-Land's grid) and the table is kept for good (Cache API and R2);
 *  - the table comes from every third year of the period (YEARS: 10 one-year requests, two at a time, ~261 calls),
 *    centred on the same 1991–2020 mean year, so the trend does not shift it. IMS stations 2016–2025: the 15-day mean
 *    of the daily max varies ~1 °C from year to year, so 10 years instead of 30 move a normal by ~0.2 °C;
 *  - the place's own height corrects the cell's temperatures (LAPSE_*, `atHeight`), so the snap costs nothing in hills.
 */
export const SNAP_DEG = 0.1
/** Year requests in flight at once, and the wait before the one retry of a 429. */
const PARALLEL = 2
const RETRY_MS = 1500
export const YEARS = Array.from({ length: 10 }, (_, i) => 1992 + 3 * i)
/**
 * Change of the normal daily max / min with height, °C per m: IMS station pairs within 25 km and over 150 m apart,
 * 2016–2025 (139 pairs; max −7.3 winter / −6.8 summer, min −3.1 / −4.3: night inversions in the valleys).
 */
const LAPSE_MAX = -0.007
const LAPSE_MIN = -0.0035

/** The canonical query of the 0.1° cell a place is in (keys and the archive request use it). */
export function snapNormalsQuery(canonical: string): string {
  const query = new URLSearchParams(canonical)
  const cells = Math.round(1 / SNAP_DEG)
  const snap = (v: string | null) => String(Math.round(Number(v) * cells) / cells)
  return new URLSearchParams({ latitude: snap(query.get('latitude')), longitude: snap(query.get('longitude')) }).toString()
}

export function normalsQuery(canonical: string): string {
  const query = new URLSearchParams(canonical)
  query.set('daily', COLUMNS.join(','))
  query.set('timezone', 'auto')
  query.set('wind_speed_unit', 'kmh')
  return query.toString()
}

/**
 * The archive answers for YEARS, one request each, two at a time, merged into the shape of one answer. The first refusal
 * (or Open-Meteo's error body) is returned as is, so the proxy treats it as it treats any upstream failure.
 */
export async function fetchNormalsYears(url: string, get: (url: string) => Promise<Response>): Promise<Response> {
  // Two at a time: ten at once drew Open-Meteo's "Too many concurrent requests" (429) in production, 18 Dec 2026.
  const one = async (y: number): Promise<Response> => {
    const yearUrl = `${url}&start_date=${y}-01-01&end_date=${y}-12-31`
    const res = await get(yearUrl)
    if (res.status !== 429) return res
    await res.body?.cancel()
    await new Promise((r) => setTimeout(r, RETRY_MS))
    return get(yearUrl)
  }
  const answers: Response[] = []
  for (let i = 0; i < YEARS.length; i += PARALLEL) {
    const batch = await Promise.all(YEARS.slice(i, i + PARALLEL).map(one))
    answers.push(...batch)
    const refused = batch.find((r) => !r.ok)
    if (refused) { answers.length = 0; answers.push(refused); break }
  }
  const bodies: string[] = []
  for (const res of answers) {
    const body = await res.text()
    if (!res.ok || /"error"\s*:\s*true/.test(body.slice(0, 200))) {
      return new Response(body, { status: res.ok ? 503 : res.status, headers: { 'Content-Type': 'application/json' } })
    }
    bodies.push(body)
  }
  const parsed = bodies.map((b) => JSON.parse(b))
  const daily: Record<string, unknown[]> = { time: [] }
  for (const key of COLUMNS) daily[key] = []
  for (const p of parsed) {
    for (const key of ['time', ...COLUMNS]) {
      const values = p?.daily?.[key]
      if (Array.isArray(values)) daily[key].push(...values)
    }
  }
  return new Response(JSON.stringify({ elevation: parsed[0]?.elevation, daily }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  })
}

/**
 * The cell's table at the place's height: daily max and min moved by the lapse rates from the cell's height (the
 * table's `elevation`) to `elevation`. The table is returned unchanged when it cannot be read or has no height.
 */
export function atHeight(body: string, elevation: number): string {
  try {
    const table = JSON.parse(body)
    if (!finite(table?.elevation) || !Array.isArray(table.tempMax) || !Array.isArray(table.tempMin)) return body
    const dz = elevation - table.elevation
    const shift = (values: unknown[], lapse: number) => values.map((v) => (finite(v) ? round(v + lapse * dz) : v))
    return JSON.stringify({
      ...table, tempMax: shift(table.tempMax, LAPSE_MAX), tempMin: shift(table.tempMin, LAPSE_MIN),
      elevation: round(elevation), cellElevation: table.elevation,
    })
  } catch {
    return body
  }
}

/** Month/day on a leap calendar; March never shifts between years. */
function slotOf(date: unknown): number {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date')
  const month = Number(date.slice(5, 7)) - 1
  const day = Number(date.slice(8, 10))
  const slot = OFFSETS[month] + day - 1
  const end = OFFSETS[month + 1] ?? SLOTS
  if (month < 0 || month > 11 || day < 1 || slot >= end) throw new Error('Invalid date')
  return slot
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const circular = (i: number) => (i + SLOTS) % SLOTS
const round = (v: number) => Math.round(v * 10) / 10

/** One pass over samples, then one circular sliding pass over the 366 buckets. */
function aggregate(values: unknown[], slots: number[]): { mean: number[]; sd: number[] } {
  const sums = new Float64Array(SLOTS)
  const squares = new Float64Array(SLOTS)
  const counts = new Uint32Array(SLOTS)
  values.forEach((v, i) => {
    if (v === null) return
    if (!finite(v)) throw new Error('Invalid sample')
    const slot = slots[i]
    sums[slot] += v
    squares[slot] += v * v
    counts[slot]++
  })
  let sum = 0, square = 0, count = 0
  const add = (slot: number, sign: number) => {
    sum += sign * sums[slot]
    square += sign * squares[slot]
    count += sign * counts[slot]
  }
  for (let i = -RADIUS; i <= RADIUS; i++) add(circular(i), 1)
  const mean: number[] = [], sd: number[] = []
  for (let i = 0; i < SLOTS; i++) {
    if (!count) throw new Error('Empty climate window')
    const average = sum / count
    mean.push(round(average))
    sd.push(round(Math.sqrt(Math.max(0, square / count - average * average))))
    add(circular(i - RADIUS), -1)
    add(circular(i + RADIUS + 1), 1)
  }
  return { mean, sd }
}

export function reduceNormals(body: string): string {
  const raw = JSON.parse(body)
  const daily = raw?.daily
  if (!finite(raw?.elevation) || !Array.isArray(daily?.time) || !daily.time.length) throw new Error('Invalid archive')
  const slots = daily.time.map(slotOf)
  const [max, min, gust] = COLUMNS.map((key) => {
    const values = daily[key]
    if (!Array.isArray(values) || values.length !== slots.length) throw new Error('Invalid column')
    return aggregate(values, slots)
  })
  return JSON.stringify({
    period: [1991, 2020], years: YEARS, windowDays: 15, elevation: round(raw.elevation),
    tempMax: max.mean, tempMaxSd: max.sd, tempMin: min.mean, gustMax: gust.mean, gustMaxSd: gust.sd,
  })
}
