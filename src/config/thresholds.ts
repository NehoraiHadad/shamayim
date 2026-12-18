/** All tunable weather thresholds in one place, tuned for the Jordan Valley. */
export const THRESHOLDS = {
  /** Daytime max → word. Upper bounds are exclusive. Under `cold` (a winter day in Jerusalem, Safed or the Golan) "קר". */
  dayTemp: { cold: 10, cool: 18, pleasant: 25, warm: 31, hot: 36, veryHot: 41 },
  /** Night low → word. */
  nightTemp: { cold: 8, cool: 14, warmNight: 24 },
  /**
   * heavyMm / floodMm: the blend spreads rain over a model grid cell, so a point's heavy day arrives as a smaller
   * forecast amount. Against 84 IMS gauges (research/verification/fable3_*), a blended 7 mm best matches a gauge's
   * 10 mm and 14 mm its 20 mm. quoteMm: under 1 mm the gauge stayed dry on most days (80% under 0.5 mm), so no amount is quoted.
   */
  rain: { possible: 30, likely: 55, heavy: 80, heavyMm: 7, floodMm: 14, startHour: 50, quoteMm: 1 },
  /**
   * strong: the forecast mean wind from which the text says "רוחות חזקות" (meant: 35 km/h measured). The blend runs
   * low in strong wind; against IMS stations, held out (research/verification/weaknesses.md), a forecast peak of 30
   * caught a measured 35 nearly three times as often as 35 did, at an equitable threat score 2.4 times higher.
   */
  wind: { brisk: 20, strong: 30, gusts: 45 },
  /** Hourly PM10 (µg/m³) the eye sees as haze: the sky's dust tint, and the words "אובך קל" when the day stays clean. */
  dust: { light: 100, heavy: 300 },
  /**
   * The 24-hour PM10 mean (µg/m³) the health words go by (`text/airQuality.ts`). Israel's Clean Air (Air Quality Values)
   * regulations, 2011: target value 45 (also WHO 2021), environmental value 130, alarm value 300, all 24-hour means; the
   * Ministry of Environmental Protection's air-quality index leaves "good / moderate" at 130 the same way.
   */
  pm10Day: { clean: 45, sensitive: 130, alarm: 300 },
  /**
   * UV index from which the clothesline adds sun advice for midday (WHO Global Solar UV Index: 6–7 high, 8–10 very
   * high, 11+ extreme). WHO asks for protection from 3, but Israel's winter midday is 3–4, so the line starts at "high".
   */
  uv: { protect: 6, veryHigh: 8 },
  /**
   * IMS heat load (עומס חום, the discomfort index ½T + ½Tw) from which the text speaks of heat: 28 "כבד", 30 "קיצוני"
   * (`domain/heatLoad.ts`).
   */
  heatLoad: { heavy: 28, extreme: 30 },
  /**
   * Frost: a night low (2 m air) at or under `air` is an air frost; at or under `ground` on a clear, calm night the
   * ground and plants freeze while the air stays above zero (radiation frost). `clearCloud` (%) and `calmWind` (km/h)
   * are that night's sky and 10 m wind near the coldest hour.
   */
  frost: { air: 0, ground: 2, clearCloud: 30, calmWind: 10 },
  /** Mention feels-like only when it differs by at least this many degrees. */
  feelsLikeDelta: 3,
  /** Trend between consecutive days, degrees. */
  trendDelta: 3,
  /** Heat-hours clause threshold when the max is extreme. */
  heatHours: 38,
  anomaly: { minDelta: 3, sdFactor: 1, strong: 6 },
  heat: { aboveNormal: 8, floor: 35 },
  nowcast: { wetMm: 0.1, dryRun: 2, horizonMin: 120, startRun: 2, startMm: 0.3 },
  /** Rain probability below this is hidden in the week list. */
  showRainProb: 20,
  confidence: { tempMaxMedium: 2, tempMaxLow: 4, precipProbMedium: 20, precipProbLow: 40 },
} as const
