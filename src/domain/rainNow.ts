/**
 * Is it raining at the place now? The one answer every part of the app reads: the rain row and rain map's headline,
 * the forecast's "now" (hero, theme, strip, sentence) and the scene (docs/plans/rain-now-evidence.md).
 *
 * The radar sees rain aloft, 10–25 minutes ago. Three things stand between that and "it is raining on you":
 *  1. Strength: a weak echo (under RAIN_DBZ) is not rain at the ground.
 *  2. Time: the frame is minutes old, shows rain older still than its label (FRAME_LAG_MIN), and the rain moves, so the
 *     place is looked up where the rain now over it was then (upwind by the motion × that age).
 *  3. The air below the cloud: over the Jordan Valley and the desert edge light rain often evaporates on the way down.
 *     A rain gauge that caught rain settles it; otherwise humid air near the ground (RH_WET) is needed, whatever the
 *     echo's strength.
 *
 * Measured over 2–7 Dec 2026 at the IMS gauges (722 frames, ~50,000 station-frames; shamayim-data
 * scorecard_log/rain-now-2026-12.md): with an echo within 5 km, rain reached the gauge in 20–37 % of cases where the
 * station's humidity was under 75 %, light or heavy alike, about half at 75–85 %, and 65–78 % above 85 %.
 */
import type { RadarOutlook } from './outlookNow'
import { bandOfDbz, HEAVY_DBZ, MODERATE_DBZ, RAIN_DBZ, STILL_KMH, type Band } from './rainNowcast'

/** The unsmoothed radar right round the place: dBZ per pixel, NO_ECHO where there is none; north up, place at centre. */
export interface HereEcho {
  size: number
  kmPerPx: number
  dbz: Int8Array
}
export const NO_ECHO = -128

/** One IMS rain gauge near the place (the Worker's `/v1/ground`). */
export interface Gauge {
  km: number
  /** End of its newest 10-minute record, UTC epoch ms. */
  observedAt: number
  /** Rain (mm) in its newest three 10-minute intervals, newest first; null where not published. */
  rain: (number | null)[]
  rh: number | null
}

export type RainNow =
  /** No radar picture that can speak for now (old, or not covered all round). */
  | { kind: 'unknown' }
  /** No rain echo over the place now. `dryAir`: light rain is on its way, but the air here (this humidity, %) will most
   * likely evaporate it, so no time is given for it (RH_ARRIVE). `dryNear`: an echo stands near, but in air this dry (%) it is
   * most likely no rain at the ground (RH_NEAR). */
  | { kind: 'dry'; dryAir?: number; dryNear?: number }
  /** Rain at the ground: `by` says what settled it. */
  | { kind: 'rain'; band: Exclude<Band, 0>; by: 'gauge' | 'radar' }
  /** Rain over the place that most likely evaporates before the ground: the air near the ground is dry (`rh` %). */
  | { kind: 'aloft'; band: Exclude<Band, 0>; rh: number }
  /** The tail of the rain is over the place and the picture moved ENDING_MIN on has none: the rain is passing. */
  | { kind: 'ending'; band: Exclude<Band, 0> }

/** RainViewer publishes a frame every 10 minutes, ~10 behind: a newer picture than 20 minutes is always there. */
export const FRESH_MIN = 20
/**
 * RainViewer's frame labelled T shows the rain the gauges caught about this many minutes before T: it is labelled when
 * it is published, after the radar's scan. So the picture is moved on by its age and this much more. Replayed at 90 gauges
 * on 8–19 Dec 2026, against each 10-minute gauge record from 20 minutes before the clock to 10 after, the picture fitted
 * best 10–15 minutes further on than its label says, and only where the rain moved (over 15 km/h). With it, false "raining
 * now" fell from 37 % to 32 % of the calls and detection rose from 59 % to 63 % (moderate and heavier rain 78 % to 83 %).
 * docs/audits/rain-now-2026-12-25.md.
 */
export const FRAME_LAG_MIN = 10
/** Echo this close to the place (after moving it to now) counts as over it. 5 km caught more of the gauges' rain than
 * 3 km for few more false calls, over the week and on the unsmoothed 7 Dec frames alike (the frame's age and the motion
 * leave a few km of doubt about where the rain is now). */
export const HERE_KM = 5
/** Radar rain is believed only in air at least this humid near the ground (or with a gauge that caught it). Below it,
 * even heavy echoes reached the gauges in at most about a third of cases (2–7 Dec 2026). */
export const RH_WET = 75
/**
 * Light rain on its way is timed only when the air near the ground is at least this humid. Replayed on 7–19 Dec 2026
 * (90 gauges): light arrivals into drier air reached the gauge in 11 % of cases (12 % and 11 % on each half of the days,
 * against 46 % at 85 % and more); leaving them out cut all false arrivals by 10 % for 2 % of the true
 * ones. In the dry week after (19–25 Dec, no rain at any gauge) it removes 173 of 329 false arrivals. Moderate
 * and heavy arrivals came true in dry air too (60 %), so they keep their time. shamayim-data rain_timing/RESULTS.md.
 */
export const RH_ARRIVE = 60
/**
 * An echo near the place is called rain nearby only in air at least this humid. Replayed at 90 gauges, echoes within
 * 25 km that were not on their way here, "true" when a gauge near them caught rain: on 7–12 and 13–18 Dec 2026 the gate
 * kept 98 % and 100 % of the true ones; in the dry week of 19–25 Dec, when none was true, it removed 85 % of them.
 * shamayim-data scripts/rain_timing/score_near.py.
 */
export const RH_NEAR = 50
/**
 * Rain that the picture, moved on this many minutes more, no longer has over the place is "passing", not "raining now".
 * Replayed on 2–7 Dec 2026 with the app's own timing (frame read 10–20 min late, moved on by the motion): those readings
 * were followed by rain at the gauge in 35 % of cases (19–39 % by region), and leaving them out cut the false "raining
 * now" by about a fifth for about 4 points of detection (shamayim-data scorecard_log/rain-now-2026-12.md, R6).
 */
export const ENDING_MIN = 10
/** A gauge counts when it is this close and its newest record this recent. */
export const GAUGE_KM = 15
export const GAUGE_MAX_AGE_MIN = 75
/** The least amount a gauge measures (one tip). */
const GAUGE_TIP_MM = 0.1

/** A picture that can say what is happening now: radar data all round the place, and no older than FRESH_MIN. */
export function speaksForNow(o: RadarOutlook | null, nowMs: number): o is RadarOutlook {
  if (!o || o.covered !== true) return false
  const age = (nowMs - o.at) / 60_000
  // A clock before the frame (a pinned past minute) is not "now" for this picture.
  return age <= FRESH_MIN && age >= -5
}

/** Where (km east, km north of the place) the rain over the place now stands in the frame, by its age and FRAME_LAG_MIN. */
export function upwindNow(o: RadarOutlook, nowMs: number): { east: number; north: number } {
  const age = Math.max(0, (nowMs - o.at) / 60_000) + FRAME_LAG_MIN
  if (!o.motion || o.motion.kmh < STILL_KMH) return { east: 0, north: 0 }
  const km = (o.motion.kmh * age) / 60
  const h = (o.motion.heading * Math.PI) / 180
  return { east: -km * Math.sin(h), north: -km * Math.cos(h) }
}

/** Strongest echo (dBZ) within `radiusKm` of a point of the fine picture; undefined when the circle leaves it. */
export function strongestNear(h: HereEcho, east: number, north: number, radiusKm: number): number | null | undefined {
  const c = (h.size - 1) / 2
  const cx = c + east / h.kmPerPx, cy = c - north / h.kmPerPx, r = radiusKm / h.kmPerPx
  if (cx - r < 0 || cy - r < 0 || cx + r > h.size - 1 || cy + r > h.size - 1) return undefined
  let best: number | null = null
  for (let y = Math.ceil(cy - r); y <= Math.floor(cy + r); y++)
    for (let x = Math.ceil(cx - r); x <= Math.floor(cx + r); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue
      const v = h.dbz[y * h.size + x]
      if (v !== NO_ECHO && (best === null || v > best)) best = v
    }
  return best
}

/** The coarse grid's band near a point, as the dBZ its band starts at (the fallback when the fine picture is missing). */
function gridNear(o: RadarOutlook, east: number, north: number, radiusKm: number): number | null {
  const g = o.grid
  if (!g) return o.now ? [0, RAIN_DBZ, MODERATE_DBZ, HEAVY_DBZ][o.now] : null
  const c = (g.size - 1) / 2
  const cx = c + east / g.kmPerCell, cy = c - north / g.kmPerCell, r = Math.max(1, radiusKm / g.kmPerCell)
  let band = 0
  for (let y = Math.round(cy - r); y <= Math.round(cy + r); y++)
    for (let x = Math.round(cx - r); x <= Math.round(cx + r); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r || x < 0 || y < 0 || x >= g.size || y >= g.size) continue
      band = Math.max(band, g.cells[y * g.size + x])
    }
  return band ? [0, RAIN_DBZ, MODERATE_DBZ, HEAVY_DBZ][band] : null
}

/** The strongest echo over the place now (dBZ, null for none): the frame's picture moved on by the rain's motion. */
export function echoNow(o: RadarOutlook, nowMs: number): number | null {
  const { east, north } = upwindNow(o, nowMs)
  const fine = o.here ? strongestNear(o.here, east, north, HERE_KM) : undefined
  return fine !== undefined ? fine : gridNear(o, east, north, HERE_KM)
}

/** The nearest gauge that can speak for now, or null. */
export function nearGauge(gauges: Gauge[] | null, nowMs: number): Gauge | null {
  const ok = (gauges ?? []).filter((g) => g.km <= GAUGE_KM && nowMs - g.observedAt <= GAUGE_MAX_AGE_MIN * 60_000 && g.observedAt <= nowMs + 5 * 60_000)
  return ok.sort((a, b) => a.km - b.km)[0] ?? null
}

/** True when the gauge caught rain in its newest two 10-minute intervals. */
export const gaugeCaught = (g: Gauge | null) => Boolean(g && (g.rain[0] ?? 0) + (g.rain[1] ?? 0) >= GAUGE_TIP_MM - 1e-9)

/**
 * The answer. The humidity is the nearest gauge's that measures it; `modelRh`, the forecast's humidity now, stands in
 * when none near the place does.
 * `nowMs` is the clock (UTC epoch ms).
 */
export function rainNow(o: RadarOutlook | null, gauges: Gauge[] | null, modelRh: number | null, nowMs: number): RainNow {
  const said = atGround(o, gauges, modelRh, nowMs)
  if (said.kind !== 'rain' || !o) return said
  return bandOfDbz(echoNow(o, nowMs + ENDING_MIN * 60_000)) === 0 ? { kind: 'ending', band: said.band } : said
}

function atGround(o: RadarOutlook | null, gauges: Gauge[] | null, modelRh: number | null, nowMs: number): RainNow {
  if (!speaksForNow(o, nowMs)) return { kind: 'unknown' }
  const band = bandOfDbz(echoNow(o, nowMs))
  // A rain-only gauge (Nabi Musa, Haifa Port) leaves the humidity to the next one near that measures it.
  const rh = nearGauge((gauges ?? []).filter((g) => g.rh !== null), nowMs)?.rh ?? modelRh
  if (band === 0) {
    if (rh === null) return { kind: 'dry' }
    if (o.arrivesIn !== null) return o.band === 1 && rh < RH_ARRIVE ? { kind: 'dry', dryAir: Math.round(rh) } : { kind: 'dry' }
    return o.nearest && rh < RH_NEAR ? { kind: 'dry', dryNear: Math.round(rh) } : { kind: 'dry' }
  }
  const gauge = nearGauge(gauges, nowMs)
  if (gaugeCaught(gauge)) return { kind: 'rain', band, by: 'gauge' }
  // No humidity anywhere: the old two-frame rule (light rain also seen half an hour before) stands in for it, and
  // otherwise nothing is said either way.
  if (rh === null) return band >= 2 || (o.before ?? 0) > 0 ? { kind: 'rain', band, by: 'radar' } : { kind: 'unknown' }
  if (rh >= RH_WET) return { kind: 'rain', band, by: 'radar' }
  return { kind: 'aloft', band, rh: Math.round(rh) }
}
