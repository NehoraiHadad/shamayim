/**
 * Ground truth for "is it raining now" (docs/plans/rain-now.md R3, docs/plans/rain-now-evidence.md): the IMS rain gauges
 * nearest a place, with their rain over the last half hour and the air's humidity and temperature at the gauge.
 *
 * The radar sees rain aloft. Over the Jordan Valley and the desert edge light echoes often evaporate before they reach
 * the ground (virga): on 7 Dec 2026 an echo of 15 dBZ or more within 5 km meant rain at the gauge in 14–22 % of cases
 * with the station's humidity under 70 %, and in about 65 % with it over 80 %. The gauge itself is the best evidence
 * there is, about 20–30 minutes behind (IMS publishes each 10-minute record late).
 *
 * Fetched on request (no cron: the free plan's five are taken), one IMS request per station, kept 10 minutes in the
 * Cache API, so the load follows the number of gauges asked about, not users.
 */
import { imsTime } from './live'
import { dayStart, lowOfDay, type DayLow } from './lowSoFar'

export const GROUND_PATH = '/v1/ground'
/** Gauges farther than this say little about the place (showers are a few km across). */
export const GROUND_KM = 15
/** At most this many gauges are answered, nearest first. */
const MAX_STATIONS = 2
/** Rounds of asking: a gauge without a recent record gives its slot to the next nearest, at most this many times over. */
const MAX_ROUNDS = 3
const STATION_TTL_S = 600
/** A gauge whose newest record is older than this is taken as silent: its (empty) answer is kept SILENT_TTL_S. */
const SILENT_AFTER_MS = 2 * 3600_000
const SILENT_TTL_S = 3600
/** A reading older than this is not "now" any more. */
export const GROUND_MAX_AGE_MS = 75 * 60_000
const IMS = 'https://api.ims.gov.il/v1/envista'
const TEN_MIN = 10 * 60_000

/**
 * Every IMS station with a rain gauge that reports (from IMS `/stations` and each station's `data/latest`, 18 Dec 2026,
 * checked again 25 Dec: 22 became 512, 186 NEWE YAAR is gone from the API, 510 is new):
 * id, latitude, longitude, and whether it also measures humidity. Left out though `/stations` lists them active, because
 * their newest record is old: 35 PARAN 20060124 (2011), 59 BEER SHEVA_20250506 (Jun 2025), 265 MIZPE RAMON 20120927
 * (2012), 348 DAFNA 20191106 (2019) — each replaced by a station listed here — and 504 MIZPE MIDRAG (Feb 2026). A gauge
 * that falls silent later is skipped at request time (`groundFor`).
 */
export const RAIN_STATIONS: ReadonlyArray<readonly [id: number, lat: number, lon: number, rh: boolean]> = [
  [2, 32.8174, 35.7622, true], // AVNE ETAN
  [6, 32.8800, 35.6504, true], // BET ZAYDA
  [8, 32.7024, 35.5839, true], // ZEMAH
  [10, 33.1288, 35.8045, true], // MEROM GOLAN PICMAN
  [11, 32.6978, 35.5101, true], // YAVNEEL
  [13, 32.7053, 35.4069, true], // TAVOR KADOORIE
  [16, 32.5960, 35.2769, true], // AFULA NIR HAEMEQ
  [20, 32.1752, 35.0959, true], // QARNE SHOMERON
  [21, 32.1056, 35.2114, true], // ARIEL
  [23, 31.7806, 35.2217, true], // JERUSALEM CENTRE
  [24, 31.9449, 35.1499, true], // HAR HARASHA
  [25, 31.6898, 34.9744, true], // NETIV HALAMED HE
  [28, 31.3568, 35.0662, true], // SHANI
  [29, 31.2500, 35.1855, true], // ARAD
  [30, 31.9973, 35.4509, true], // GILGAL
  [33, 30.7787, 35.2389, true], // HAZEVA
  [36, 29.8851, 35.0771, true], // YOTVATA
  [41, 32.8034, 35.0548, true], // HAIFA REFINERIES
  [42, 32.7611, 35.0208, true], // HAIFA UNIVERSITY
  [43, 32.7740, 35.0225, true], // HAIFA TECHNION
  [44, 32.6808, 34.9594, true], // EN KARMEL
  [45, 32.5724, 34.9546, true], // ZIKHRON YAAQOV
  [46, 32.4732, 34.8815, true], // HADERA PORT
  [54, 32.0073, 34.8138, true], // BET DAGAN
  [58, 31.2716, 34.3894, true], // BESOR FARM
  [62, 32.9800, 35.5070, true], // ZEFAT HAR KENAAN
  [65, 31.0306, 35.3919, true], // SEDOM
  [67, 32.6028, 35.0964, true], // EN HASHOFET
  [73, 33.0653, 35.2173, true], // ELON
  [74, 31.8166, 34.7244, true], // QEVUZAT YAVNE
  [75, 31.7248, 34.9762, true], // BEIT JIMAL
  [77, 31.6644, 35.1233, true], // ROSH ZURIM
  [78, 32.8466, 35.1123, true], // AFEQ
  [79, 31.5036, 34.6480, true], // DOROT
  [82, 31.6585, 34.6798, true], // NEGBA
  [90, 32.1598, 35.3513, true], // ITAMAR
  [98, 30.8702, 34.7950, true], // SEDE BOQER
  [99, 32.8627, 35.3739, true], // DEIR HANNA
  [106, 33.0806, 35.1079, true], // ROSH HANIQRA
  [107, 32.3877, 34.9376, true], // EN HAHORESH
  [112, 31.0708, 34.8513, true], // ZOMET HANEGEV
  [115, 32.8214, 35.6053, true], // LEV KINERET
  [121, 31.7910, 34.8050, true], // HAFEZ HAYYIM
  [123, 32.9150, 35.5135, true], // AMMIAD
  [124, 31.8342, 34.6377, true], // ASHDOD PORT
  [178, 32.0580, 34.7588, true], // TEL AVIV COAST
  [188, 31.7878, 35.1258, true], // ZOVA
  [202, 33.1716, 35.6133, true], // KEFAR BLUM
  [205, 32.8847, 35.3012, true], // ESHHAR
  [206, 32.4679, 35.4888, true], // EDEN FARM
  [207, 30.3655, 35.1479, true], // PARAN
  [208, 31.6394, 34.5215, true], // ASHQELON PORT
  [210, 31.5881, 35.3916, true], // METZOKE DRAGOT
  [218, 31.7740, 35.2961, true], // MAALE ADUMMIM
  [224, 32.4810, 35.4150, true], // MAALE GILBOA
  [227, 32.9052, 35.7487, true], // GAMLA
  [228, 31.8052, 35.5010, true], // BET HAARAVA
  [232, 30.0480, 35.0233, true], // NEOT SMADAR
  [233, 32.8835, 35.5792, true], // KEFAR NAHUM
  [236, 31.6303, 34.7913, true], // GAT
  [241, 33.2404, 35.5696, true], // KEFAR GILADI
  [259, 31.8341, 34.9616, true], // NAHSHON
  [263, 32.5564, 35.0725, true], // GALED
  [269, 32.9560, 35.3287, true], // HARASHIM
  [271, 30.7877, 34.7712, true], // AVDAT
  [274, 31.7319, 34.6348, true], // NIZZAN
  [275, 32.1300, 34.8324, true], // HAKFAR HAYAROK
  [338, 30.7911, 34.4715, true], // EZUZ
  [343, 32.9836, 35.0923, true], // SHAVE ZIYYON
  [349, 31.2050, 34.9227, true], // NEVATIM
  [350, 31.3812, 34.8729, true], // LAHAV
  [353, 33.0255, 35.5770, true], // AYYELET HASHAHAR
  [355, 32.6833, 35.6008, true], // MASSADA
  [366, 32.4390, 35.5106, true], // SEDE ELIYYAHU
  [379, 30.6125, 34.7967, true], // MIZPE RAMON
  [380, 32.5462, 35.3945, true], // TEL YOSEF
  [381, 30.9830, 34.7080, true], // ASHALIM
  [411, 31.2642, 34.8045, true], // BEER SHEVA BGU
  [499, 33.2254, 35.6337, true], // DAFNA
  [500, 32.7104, 35.3034, true], // NAZARETH
  [502, 32.7724, 35.5458, true], // TIBERIAS
  [508, 29.5541, 34.9491, true], // ELAT (64 until 8 Dec 2026; its monitors are listed inactive, its data is live)
  [510, 32.8223, 34.9980, false], // HAIFA PORT
  [512, 31.7729, 35.1978, true], // JERUSALEM GIVAT RAM (22 until 21 Dec 2026)
  [506, 31.7621, 35.4109, false], // NABI MUSA
]

export interface GroundStation {
  id: number
  /** Distance from the place, km (one decimal). */
  km: number
  /** End of the newest 10-minute record, UTC epoch ms. */
  observedAt: number
  /** Rain (mm) in the newest three 10-minute intervals, newest first; null for an interval not (validly) published. */
  rain: (number | null)[]
  /** Relative humidity (%) and temperature (°C) at `observedAt`; null when not measured or invalid. */
  rh: number | null
  td: number | null
}

export interface GroundAnswer {
  stations: GroundStation[]
}

export interface GroundDeps {
  cache: { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> }
  fetch: typeof fetch
  now: () => number
  waitUntil: (p: Promise<unknown>) => void
  token: string
  origin: string
  timeoutMs: number
}

const toRad = (d: number) => (d * Math.PI) / 180
export function kmBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2
  return 12_742 * Math.asin(Math.sqrt(a))
}

/** The gauges within GROUND_KM of a place, nearest first, at most `max` (MAX_STATIONS by default). */
export function nearestGauges(lat: number, lon: number, max = MAX_STATIONS): { id: number; km: number }[] {
  return RAIN_STATIONS.map(([id, la, lo]) => ({ id, km: kmBetween(lat, lon, la, lo) }))
    .filter((s) => s.km <= GROUND_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, max)
}

export type Channel = { name?: string; value?: unknown; valid?: boolean }
export const valueOf = (channels: Channel[], name: string): number | null => {
  const c = channels.find((x) => x?.name === name)
  return c && c.valid === true && typeof c.value === 'number' && Number.isFinite(c.value) && c.value > -100 ? c.value : null
}

/**
 * One station's `/stations/{id}/data` answer → its newest record's time, humidity and temperature, and the rain of the
 * three 10-minute intervals ending there. Records are binned to the 10-minute interval they end (stations that report
 * every minute are summed); an interval with any invalid rain record is null. Null when there is no usable record.
 */
export function parseStationData(id: number, km: number, body: unknown): GroundStation | null {
  const rows = (body as { data?: unknown })?.data
  if (!Array.isArray(rows)) return null
  const bins = new Map<number, number | null>()
  let newest: { t: number; channels: Channel[] } | null = null
  for (const row of rows) {
    const t = typeof row?.datetime === 'string' ? imsTime(row.datetime) : null
    if (t === null || !Array.isArray(row.channels)) continue
    const end = Math.ceil(t / TEN_MIN) * TEN_MIN
    const rain = valueOf(row.channels, 'Rain')
    const before = bins.get(end)
    bins.set(end, rain === null || rain < 0 || before === null ? null : (before ?? 0) + rain)
    if (!newest || t > newest.t) newest = { t, channels: row.channels }
  }
  if (!newest) return null
  const last = Math.ceil(newest.t / TEN_MIN) * TEN_MIN
  const rain = [0, 1, 2].map((i) => {
    const v = bins.get(last - i * TEN_MIN)
    return v == null ? null : Math.round(v * 100) / 100
  })
  return { id, km: Math.round(km * 10) / 10, observedAt: newest.t, rain, rh: valueOf(newest.channels, 'RH'), td: valueOf(newest.channels, 'TD') }
}

/** IMS date (Israel standard time, as the API's labels) of a UTC instant: `2026/12/07`. */
const imsDate = (ms: number) => new Date(ms + 2 * 3600_000).toISOString().slice(0, 10).replaceAll('-', '/')

/** What the cache keeps of a station's day: the newest two hours' records, and the day's low so far (lowSoFar.ts). */
export interface StationDay { data: unknown[]; low?: DayLow | null }

/** One station's day from the cache, else from IMS. */
export async function stationDay(id: number, deps: GroundDeps): Promise<StationDay> {
  const key = `${deps.origin}/v1/ground/station/${id}`
  const hit = await deps.cache.match(key)
  if (hit) return hit.json()
  const now = deps.now()
  const midnight = dayStart(now)
  // From the day of the hour before (a request just after midnight still sees the last half hour), or of the civil
  // midnight (in summer time 23:00 on IMS's clock, the day before), to the day after.
  const url = `${IMS}/stations/${id}/data?from=${imsDate(Math.min(now - 3600_000, midnight))}&to=${imsDate(now + 86_400_000)}`
  const res = await deps.fetch(url, { headers: { Authorization: `ApiToken ${deps.token}` }, signal: AbortSignal.timeout(deps.timeoutMs) })
  if (!res.ok) throw new Error(`IMS station ${id}: ${res.status}`)
  // 204: IMS has no record for these days (a retired gauge, or one not reporting yet): silent, not failed.
  const body = res.status === 204 ? { data: [] } : await res.json()
  // Keep only the newest two hours' records: the cache holds what the answer needs, not the day.
  const rows = Array.isArray((body as { data?: unknown[] })?.data) ? (body as { data: { datetime?: string }[] }).data : []
  const recent = rows.filter((r) => { const t = typeof r?.datetime === 'string' ? imsTime(r.datetime) : null; return t !== null && t >= now - SILENT_AFTER_MS })
  // A silent gauge (nothing in two hours: retired, or down for days) is asked again only after an hour.
  const ttl = recent.length ? STATION_TTL_S : SILENT_TTL_S
  const day: StationDay = { data: recent, low: lowOfDay(rows, midnight, now) }
  deps.waitUntil(deps.cache.put(key, new Response(JSON.stringify(day), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` },
  })))
  return day
}

const station = async (id: number, km: number, deps: GroundDeps): Promise<GroundStation | null> =>
  parseStationData(id, km, await stationDay(id, deps))

/**
 * The answer for a place: its nearest gauges (at most MAX_STATIONS) that answered with a recent record. A gauge that
 * failed or has nothing recent gives its slot to the next nearest within GROUND_KM, for at most MAX_ROUNDS rounds, so
 * a dead gauge (504 near Shani, 64 at Eilat after it was renumbered) no longer leaves a place with one gauge or none.
 * Each gauge's answer is cached (a silent one for an hour), so the extra rounds cost cache reads, not IMS requests.
 */
export async function groundFor(lat: number, lon: number, deps: GroundDeps): Promise<GroundAnswer> {
  const now = deps.now()
  const candidates = nearestGauges(lat, lon, MAX_STATIONS * MAX_ROUNDS)
  const stations: GroundStation[] = []
  let next = 0
  for (let round = 0; round < MAX_ROUNDS && stations.length < MAX_STATIONS && next < candidates.length; round++) {
    const ask = candidates.slice(next, next + MAX_STATIONS - stations.length)
    next += ask.length
    const found = await Promise.allSettled(ask.map((s) => station(s.id, s.km, deps)))
    found.forEach((f, i) => {
      if (f.status === 'rejected') {
        const reason = f.reason instanceof Error ? f.reason.message : String(f.reason)
        console.warn(`[ground] station ${ask[i].id} failed: ${reason}`)
        return
      }
      if (f.value && now - f.value.observedAt <= GROUND_MAX_AGE_MS) stations.push(f.value)
    })
  }
  stations.sort((a, b) => a.km - b.km)
  return { stations }
}
