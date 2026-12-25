import type { SkyAhead } from './modelsMap'
/** Local wall-clock timestamp in the place's timezone, e.g. "2026-11-16T14:00". */
export type LocalTime = string
/** Local date, e.g. "2026-11-16". */
export type LocalDate = string
export type Confidence = 'high' | 'medium' | 'low'

export interface CurrentWeather {
  time: LocalTime
  temperature: number
  feelsLike: number
  isDay: boolean
  weatherCode: number
  cloudCover: number
  /** Low and mid cloud together, 0–100 (what hides the moon; thin high cloud does not). Null when not known. */
  thickCloud?: number | null
  /** Raw low, mid and high cloud cover, 0–100 each; null or absent when not known. */
  cloudLow?: number | null
  cloudMid?: number | null
  cloudHigh?: number | null
  windSpeed: number
  windGusts: number
  /** Degrees the wind comes FROM (meteorological), 0 = north. */
  windDirection: number
  /** mm in the last interval (rain + showers + melted snow). */
  precipitation: number
  /** cm in the last interval. */
  snowfall: number
  /** metres; null when the model has none. */
  visibility: number | null
  /** Relative humidity, 0–100, with the national station correction; null when unavailable. */
  humidity: number | null
}

export interface HourPoint {
  time: LocalTime
  /** What the app shows: the models' blend with the national station correction (domain/correction/temperature). */
  temperature: number
  /**
   * The models' own blend (the weights every other field uses), uncorrected; absent in older cached answers. The
   * forecast cloud field derives its cloud base from it, so the clouds stay consistent with the models' own clouds.
   */
  modelTemperature?: number
  /** The models' own humidity blend, uncorrected (the cloud field's partner of `modelTemperature`). */
  modelHumidity?: number
  /** Blended chance of rain (%), as the models give it; window decisions (umbrella, rain text) read its maximum. */
  precipProb: number | null
  /**
   * The chance of rain in this hour (%), calibrated against IMS gauges (domain/correction/rain.ts): shown in the hourly
   * strip and read by "rain within three hours". Only in Israel; absent elsewhere and in older cached answers, where
   * `precipProb` stands in.
   */
  rainChance?: number | null
  precipitation: number
  /**
   * The IMS forecasts' share in this hour's temperature, humidity and wind (domain/correction/imsBlend.ts), 0–1 each;
   * absent where nothing was blended (outside Israel, beyond the day after, far from every IMS point, older answers).
   */
  imsShare?: { temperature: number; humidity: number; wind: number }
  weatherCode: number
  cloudCover: number
  /** Low and mid cloud together, 0–100; null when not known. */
  thickCloud?: number | null
  windSpeed: number
  windGusts: number
  /** Relative humidity, 0–100; null when unavailable. */
  humidity: number | null
  /** Snow lying on the ground at the end of the hour, metres (0 when none or unknown). */
  snowDepth: number
  /**
   * Cloud by layer, 0–100 each (low < 2 km, mid 2–6 km, high above); null or absent when not known (an older cached
   * answer, or a model without them). Read by the canvas scene's world state (`src/world/clouds.ts`).
   */
  cloudLow?: number | null
  cloudMid?: number | null
  cloudHigh?: number | null
  /** Degrees the 10 m wind comes FROM (meteorological, 0 = north); null or absent when not asked or not known. */
  windDirection?: number | null
  /** Horizontal visibility, metres; null or absent when not asked or not known. */
  visibility?: number | null
  /**
   * Wind at the clouds' heights: 850 hPa (~1.5 km, low cloud), 700 hPa (~3 km, mid), 300 hPa (~9 km, high). Null or
   * absent when not asked or not known; the world then derives it from the 10 m wind (marked as a fallback).
   */
  windAloft?: { low: WindVector | null; mid: WindVector | null; high: WindVector | null } | null
  /**
   * The air at airliners' cruise level, 250 hPa (~10.4 km): temperature (°C) and relative humidity over water (%). Null or
   * absent when not asked or not known; the world then takes a climatological guess for contrails (marked as a fallback).
   */
  cruise?: { temperature: number; humidity: number } | null
  /** Convective available potential energy (J/kg) and the freezing level (m); null or absent when not asked or known. */
  cape?: number | null
  freezingLevel?: number | null
}

/** A wind: speed in km/h and the direction it comes FROM (deg, 0 = north). */
export interface WindVector {
  speed: number
  fromDeg: number
}

export interface DayPoint {
  date: LocalDate
  weatherCode: number
  tempMax: number
  tempMin: number
  precipProbMax: number | null
  precipSum: number
  windGustsMax: number
  sunrise: LocalTime
  sunset: LocalTime
  /**
   * When the sun really comes over / goes behind the land around the place (later / earlier than the flat-horizon
   * times above behind a mountain). Set by the scene once the horizon panorama is known. Only the scene's sun, glow and
   * light go by it; every label ("זריחה"/"שקיעה", "אור יום") keeps the calendar times above
   * (docs/design/VISIBLE-SUN-WORDING.md).
   */
  visibleSunrise?: LocalTime
  visibleSunset?: LocalTime
  /** Days beyond the high-resolution ICON-EU horizon. */
  lowConfidence: boolean
  confidence: Confidence
  spread: { tempMax: number; tempMin: number; precipProb: number }
}

export interface AirPoint {
  time: LocalTime
  pm10: number | null
  dust: number | null
  uv: number | null
}

export interface Forecast {
  placeId: string
  elevation: number
  current: CurrentWeather
  /** The original reading when `current` has been rolled forward for display. */
  observation?: CurrentWeather
  hours: HourPoint[]
  /** Includes yesterday at index 0 (past_days=1). */
  days: DayPoint[]
  air: AirPoint[] | null
  nowcast: NowcastPoint[] | null
  normals: Record<LocalDate, DayNormal> | null
  fetchedAt: number
  /** The data a refresh replaced and its receipt in the scene clock, to ease from. In memory only, never persisted. */
  previous?: { forecast: Forecast; receivedAt: number }
  source: string
  models: string[]
  /** The IMS city forecasts and INCA were blended into some hours (the footer then credits them). */
  imsBlend?: boolean
  /** The IMS stations' live anomaly corrected now and the next hours (domain/correction/live), or a station's
   * measured low stands as today's (domain/correction/measuredLow). */
  imsLive?: boolean
  /** The Worker answered from a backup source because Open-Meteo was down (docs/plans/forecast-fallback.md). */
  fallback?: ForecastFallback
  /** The models' own cloud covers on a ring round the place (`/v1/sky-ahead`, `domain/modelsMap.ts`); asked behind a flag. */
  skyAhead?: SkyAhead
  /**
   * Rain the radar sees over the place now (`domain/observedRain.ts`), already written into "now" and the next hour;
   * kept so the scene can draw it at its rate and the cloud corrections keep a deck for it. Absent otherwise.
   */
  radarRain?: RadarRain
  /**
   * What the rain map says about rain starting or stopping at the place (`domain/rainVerdict.ts` `radarTiming`), kept
   * whenever the map has a radar outlook, so the summary's "starts in about…" says the same as the map. Absent without one.
   */
  radarTiming?: RadarTiming
}

/** The rain map's timing at the place, in minutes from `at` (the minute it was read for). */
export interface RadarTiming {
  at: LocalTime
  /** Minutes until rain reaches the place; null when none is heading here. */
  startsIn: number | null
  /** Minutes until the rain over the place stops: 0 for a passing tail, 'longer' past the horizon, null when not known. */
  stopsIn: number | 'longer' | null
  /** Rain over the place now, at the ground (as the map's headline says it). */
  raining: boolean
  /** Strongest band of the coming or current rain (0 dry, 3 heavy). */
  band: 0 | 1 | 2 | 3
  /** Minutes from `at` the radar vouches the place stays dry (fresh, covering, nothing near or on its way): 0 when it does not. */
  dryFor: number
}

/** Rain observed by the radar over the place at `at`: its band, nominal rate and the weather code given to it. */
export interface RadarRain {
  at: LocalTime
  band: 1 | 2 | 3
  /** Nominal rate for the band (mm/h; water equivalent for snow): never a measured amount. */
  mmH: number
  code: number
  snow: boolean
}

/** A forecast from the Worker's backup source, MET Norway (ECMWF alone), in Open-Meteo's shape. */
export interface ForecastFallback {
  kind: 'met-norway'
  /** The IMS city forecast that gave the hourly rain chance and gusts (Hebrew name, distance in km), when one was near. */
  ims?: { name: string; km: number }
  /** The answer had no rain chance / no gusts (no IMS city near): shown as unknown, not as 0. */
  noRainChance?: true
  noGusts?: true
}

/** mm in the 15 minutes ending at time (local wall clock). */
export interface NowcastPoint {
  time: LocalTime
  precipitation: number
}

export interface DayNormal {
  tempMax: number
  tempMaxSd: number
  tempMin: number
  gustMax: number
  gustMaxSd: number
}
