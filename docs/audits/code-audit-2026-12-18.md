# Shamayim: audit of the forecast and display logic (18 Dec 2026)

Scope: `src/domain/**`, `src/data/openMeteo/**` (mapping and blend), `src/text/**` (sentences, wear), and the UI
consumers that show the numbers (`Hero`, `ui/hourly/timeline.ts`, `WeekList`, `DayRow`, `DayDetail`). This audit was
read-only. Existing tests pass: `vitest src/domain src/text` gave 37 files and 302 tests green.

Verification scripts are in `(session scratch, not kept)`:
- `audit.run.ts`, `v10.ts`, `v11.ts`, `v12.ts`. Run each with `node_modules/.bin/tsx <file>`.
- `audit.test.ts` is the vitest form. Copy it into `src/` to run it.
- `om.json` is a live Worker response for Tel Aviv at 13:00 on 18 Dec.

The Open-Meteo time semantics below come from https://open-meteo.com/en/docs:
- hourly `precipitation` and `precipitation_probability` cover the **preceding hour**;
- `weather_code` is instant for cloud and fog but covers the preceding hour for precipitation;
- `wind_gusts_10m` is the preceding hour's maximum;
- the **15-minutely data is only native in Central Europe and North America; elsewhere it is hourly data interpolated**.

---

## Confirmed bugs, ranked by user impact

### 1. A snow day is worded as a heavy rain day with a flood warning (HIGH on snow days: Hermon, Jerusalem, Golan, Safed)
- **Where:** `src/text/hazard.ts:43-54` (`hazard`), `src/text/compose.ts:84` (`composeNight`: `גשום ו…`),
  `src/text/phrases.ts:8-16` (`dayTempWord`).
- **Repro:** `v11.ts`. Hourly codes 73 (moderate snow) from 10:00 to 20:00, −1 °C, 90 %, 1.5 mm/h.
  - Summary: `גשם משמעותי מהבוקר, כ־17 מ״מ. חשש לשיטפונות בנחלים.` and `קריר, עד 0°.`
  - The wear card says, correctly: `צפוי שלג לאורך היום`.
- **Three wrong things:**
  1. "rain" instead of snow;
  2. the snow's water-equivalent quoted as millimetres of rain, plus a flood warning;
  3. "קריר" (cool) for a day whose maximum is 0 °C.
- **Fix:**
  - In `rainContext.hazard`, classify the window's wet hours as in `wearRain.rainGear`: if every wet hour is
    `conditionOf(...) === 'snow'`, say `צפוי שלג`/`ייתכן שלג`, with no millimetres and no flood clause. Mixed rain and
    snow becomes `גשם ושלג`. Do the same in `composeNight`'s `likely` branch.
  - Add a cold band to `dayTempWord`: `max < 10` → `קר` (agrees with the masculine "היום"). Optionally `max ≤ 0` → `קפוא`.
  - Cover it with a `compose.snow.test.ts`.

### 2. Today's high and low ignore the live correction, so "now" can sit above the day's maximum (HIGH on heat-wave days)
- **Where:**
  - `src/domain/correction/live.ts:38-51`: `applyLive` shifts `current` and `hours` but returns no `days`.
  - `src/data/openMeteo/provider.ts:79-83` keeps `base.days`.
  - `applyImsBlend` does move the days (`imsBlend.ts:151-163`), but it measures the change from the *live-corrected*
    hours, so the live shift never reaches the days.
- **Repro:** `audit.run.ts` V2. Anomaly −4 °C (the models running cold, typical of a sharav they miss), read at 13:00.
  - "now" shows **33**, the hourly peak is **33.3**, and the day row and sentence still say `עד 30°`.
  - The week bar draws the "now" dot outside the day's range.
- **Fix:**
  - In `applyLive`, return `days` shifted for today by `max(hours after) − max(hours before)` and likewise for the min,
    the same way `applyImsBlend` does. Move that helper to a shared place.
  - Also clamp today: `tempMax ≥ max(current.temperature, today's past hourly temperatures)` and
    `tempMin ≤ min(current.temperature, …)`.
  - The sentence should never say `עד X` below the temperature it shows now.

### 3. Hour stamps are read as the start of the hour, but rain fields cover the hour that ends at the stamp (MEDIUM, every rainy day)
Open-Meteo's `precipitation`, `precipitation_probability` and the wet `weather_code` at `15:00` describe **14:00–15:00**.
`observedRain.ts:hourLead` already reads them this way. The text and the strip do not:
- `text/wearRain.ts:37-38` says `בסביבות ${clockOf(start)}`. Repro `v10.ts` V3c, rain falling 14–15:
  `צפוי גשם בסביבות 15:00, קחו מטרייה.`, an hour late.
- `text/hazard.ts:46` takes the day part from the hour-end stamp. Repro V3b at 12:10, rain 14–15 (noon by
  `dayPartOf`): `צפוי גשם אחר הצהריים`.
- `text/facts.ts:18-21` (`hoursBetween` floors `from` to the hour) counts the row that ended at the current hour, so rain
  that has **already fallen** still counts. Repro V3 at 15:20, rain 14–15:
  - summary `צפוי גשם בשעות הקרובות, כ־2 מ״מ.`;
  - wear `צפוי גשם אחר הצהריים, קחו מטרייה.`
- `ui/hourly/timeline.ts:58-66`: the "now" slot takes `prob` from the row stamped with the current hour, which is the
  **past** hour. Repro V3 at 15:50: the now slot shows 80 % for rain that fell 14–15.
- **Fix:**
  - For rain fields in windows, keep the rows with `h.time > now`, not the floored hour. The row ending at the next
    full hour is the current hour.
  - Name the start as `addMinutes(h.time, -60)`, or the midpoint with `-30`.
  - In the timeline's now slot, read `prob` from the next row (`nowKey + 1h`).
  - Temperature, wind and cloud stay instantaneous and need no change.

### 4. `rollForward` erases feels-like and multiplies the scene's rain rate by 4 (MEDIUM)
- **Where:** `src/domain/now.ts:31-50`.
- **When it runs:** whenever the hour has turned but the cached reading is from the previous hour. That is up to about
  15 minutes of every hour (Worker cache plus a 15-minute refresh), and every hour while offline or stale.
- **Feels-like:**
  - `feelsLike: row.temperature`. Repro V1: −6 °C wind chill (8 °C air, 35 km/h) becomes `feelsLike = temperature`.
  - The Hero's `מרגיש כמו …` line disappears for those minutes on every cold, windy or muggy day.
  - Fix: `feelsLike: row.temperature + (forecast.current.feelsLike - forecast.current.temperature)`, which keeps the
    apparent-temperature offset. Better, request hourly `apparent_temperature`.
- **Rain rate:**
  - `precipitation: row.precipitation` puts an **hourly** total where the 15-minute total belongs.
    `atmo/weatherAt.ts:151` multiplies current precipitation by 4 ("15-minute totals").
  - Repro `v12.ts`: a 2 mm hour becomes 8 mm/h in the scene, drawn as heavy rain.
  - `snowfall` keeps the previous hour's stale 15-minute value.
  - Fix: `precipitation: row.precipitation / 4`, and `snowfall: 0` unless the row's code is snow.

### 5. The "rain starts in about 15 minutes" phrase comes from interpolated hourly data in Israel (MEDIUM)
- **Where:** `text/hazard.ts:27`, `text/nowcast.ts`, `data/openMeteo/mapNowcast.ts`.
- **Why it is false precision:** outside Central Europe and North America, Open-Meteo's `minutely_15` is the hourly
  model linearly interpolated, so the minute-level timing means nothing in Israel.
- **Contradiction with the radar:**
  - The model start phrase leads the summary whenever the radar sees no rain *at the place*.
  - The veto (`observedRain.vetoNowcast`) fades linearly to 0 at 60 minutes, so a "starts in 45 minutes" from the model
    survives at 75 % weight.
  - The rain row can say `לא נראה גשם בדרך אליך` while the summary says `גשם צפוי להתחיל בעוד כשלושה רבעי שעה`.
- **Fix:** inside Israel, take the start and stop from the radar outlook (`arrivesIn` / `lastsFor` via `outlookNow`)
  when it `speaksForNow`. Use the model's 15-minute series only without radar, and then say "בשעה הקרובה" instead of
  minutes.

### 6. Thunder alone triggers a flood warning (MEDIUM-LOW, over-warning)
- **Where:** `text/hazard.ts:18`: `floodOf = w.thunder || w.rainMm >= floodMm`.
- **Repro:** V6. One hour with code 95, 35 %, 0.3 mm gives `ייתכן גשם מקומי בערב. חשש לשיטפונות בנחלים.`
- On the coast and in the north, ICON thunder codes in winter showers are common and rarely flood streams.
- **Fix:** require `rainMm ≥ ~5` blended with thunder, or a place flag (desert, Arava, Judean Desert, Dead Sea:
  climatology or elevation below 0 or `normal.tempMax` desert).
- Score it against the IMS/HIS flood-alert days before shipping.

### 7. "Now" mixes raw ICON with the corrected blend: the strip jumps at the next hour and the Hero jumps at the hour (LOW-MEDIUM)
- **Where:** `data/openMeteo/mapCurrent.ts:31`. Current temperature is the ICON `current` reading only, plus the live
  shift. It has no ECMWF share (0.2 today), no national hourly correction and no IMS blend.
- **Live sample (`om.json`, Tel Aviv, 13:00):** ICON 18.1 against ECMWF 16.6.
  - The Hero shows 18.1.
  - The blended, corrected row for the same hour would be about 17.8, and the strip's next hour about 17.5.
  - With a larger model spread this reaches 1–2 °C. It also feeds bug 2.
- **Fix:** shift the hourly blend at `now` by ICON's current-minus-hourly residual:
  `current = blend(hour, now) + (iconCurrent − iconHourInterp)`. This mirrors the ECMWF interpolation already done for
  clouds (`ecmwfAtCurrent`), keeps ICON's 15-minute detail, and lets the national, live and IMS corrections apply
  consistently.

### 8. A daily rain chance next to calibrated hourly chances (LOW-MEDIUM, visible inconsistency)
- **Where:** `mapDays.ts:51`. `precipProbMax` is the 0.6/0.4 blend of each model's *daily max* probability, uncalibrated.
  The strip shows `hourlyRainChance`, which is calibrated.
- **Repro:** `v10.ts`. In December a raw 80 % becomes 50 % per hour, and 60 % becomes 42 %.
  - The week row says `גשם 80%`, but when opened, its hours peak at 50 %.
  - In April 60 % becomes 29 %.
- The comment in `correction/rain.ts` defends the uncalibrated value for *windows*, so the label is defensible, but the
  user sees two numbers for the same thing.
- **Fix, or at least measure:**
  - fit a daily table P(gauge ≥ 0.1 or 1 mm in the day | blended daily max) the same way as `rain_calibration.py`;
  - or show the maximum of the calibrated hourly chances for the remaining hours.
- For **today**, the daily maximum includes hours already past, so a wet morning keeps `גשם 90%` on a dry evening.
  Compute today's from the remaining hours.

### 9. DST: one UTC offset is used for every hour of the response (LOW, about 2×3 days a year)
- **Where:** each of these converts with `utcOffsetSeconds` of *now* for hours up to 3–7 days ahead:
  - `correction/table.ts:readTable` (temperature, gust and humidity tables);
  - `correction/cloud.ts:cloudAdjustment`;
  - `correction/live.ts:epochOf`;
  - `correction/imsBlend.ts:epochOf`.
- **Effect:** around the last Sunday of October and the Friday before the last Sunday of March, hours after the change
  read the table one hour off and line up with the IMS steps one hour off.
- **Repro:** V8. Forecast read on 24 Oct for 26 Oct 14:00 gives +0.34 °C instead of +0.51 °C. The IMS blend at a 0.3
  share on a 2 °C/h morning slope gives about 0.6 °C.
- **Fix:** derive each stamp's offset with `Intl` for `place.timezone`, as `worker/src/imsForecast.ts:jerusalemOffset`
  already does.

### 10. Three different cloud thresholds name the same sky (LOW)
- **The three scales:**
  - the hour icon and label, `conditions.skyCodeForCover`: clear < 30, partly < 80, cloudy ≥ 80;
  - the day sentence, `facts.dominantSky`: clear < 25, partly < 70;
  - the week row, `middaySky.shownKind`: clear < 30, partly < 70.
- **Effect:** a 72–79 % midday shows "מעונן חלקית" in every hour of the strip but "מעונן" in the sentence and the week
  row.
- **Fix:** one function and one table.

### 11. Air-quality wording does not follow the Israeli regulations (LOW-MEDIUM; wording, not a crash)
The Israeli PM10 values, from the Clean Air (Air Quality Values) regulations, 2011, per
[Wikisource](https://he.wikisource.org/wiki/תקנות_אוויר_נקי_(ערכי_איכות_אוויר)_(הוראת_שעה)):

| Value | 24 h | Annual |
|---|---:|---:|
| Target (also WHO 2021) | 45 | 15 |
| Environmental | 130 | 50 |
| Alarm | 300 | — |

The app instead:
- uses the **hourly maximum** of CAMS PM10 (`facts.ts:43`, `DayDetail.tsx:45`);
- labels 50–100 `סביר`, 100–300 `אובך` / `אובך קל`, and ≥ 300 `אובך כבד … עדיף למעט בפעילות בחוץ`.

The 300 cut-off matches the alarm value, but that value is a 24-hour mean. A single hourly CAMS peak of 300 on a
150-mean day triggers the "reduce outdoor activity" advice, while a sustained 200 day gives sensitive groups no advice
at all. The US EPA's "unhealthy for sensitive groups" band starts at 155 µg/m³ (24 h).

Proposal:
- base the label on the daytime or 24-hour mean;
- `אובך קל` from 130 (the Israeli environmental value), with sensitive-group advice from 130–150;
- `אובך כבד` plus outdoor advice from a 24-hour mean of 300;
- keep 45 as the "clean" upper bound (`נקי` < 45, `סביר` 45–130).

Validate CAMS against Ministry station PM10 (svivaaqm.net) on known dust days. CAMS is known to miss the peaks of
Saharan dust plumes.

### 12. UV advice (LOW)
- `uvLabel` matches the WHO bands (0–2, 3–5, 6–7, 8–10, 11+).
- `wear.ts:110` adds sun advice only when UV ≥ 8 **and** the midday layer is "חולצה קצרה". A 22 °C spring day at UV 9
  gives no sun advice.
- WHO advises protection from UV 3; ≥ 6 is a reasonable trigger for a hat-and-sunscreen line regardless of layer.

### Doc mismatch
README: "Days 6–7 are labelled מגמה". The UI tag is `הערכה` (`DayRow.tsx:51`).

---

## Checked and found correct
- Local day boundaries:
  - Open-Meteo is asked with `timezone=place.timezone`, and all date logic runs on wall-clock strings.
  - `nowIn` uses `Intl` with `Asia/Jerusalem`, so DST is handled by the platform.
  - `weekdayHe` is computed at noon UTC.
  - `minutes.addMinutes` is device-independent.
  - The MET Norway fallback builds local days (`worker/src/metnoAdapter.ts` via `localTime`).
- Midnight crossing: `wearTip` moves to tomorrow at 21:00; `composeNight` before 05:00 uses today's sunrise and
  "היום"; the 24-hour strip crosses midnight through string comparison.
- Wind and gust units:
  - `wind_speed_unit=kmh`;
  - INCA m/s × 3.6 in the Worker; the city file is in km/h;
  - the gust correction is clamped to at least the mean wind.
- Wind direction blending uses unit vectors (350° and 10° blend to north). Radar side, from and toward octants are
  correct (`rainVerdict.ts`).
- The IMS blend matches `docs/plans/ims-blend.md`:
  - the 3 km full share, then 7 km for temperature and 12 km for humidity and wind;
  - the height taper of 100 → 300 m;
  - the mean of INCA and the city point when both are near;
  - days 0–2 only, applied after the live correction.
  - Shares: temperature 0.3 / 0.3, humidity 0.2 / 0. Wind is 0.4 for the city and **0.7 for INCA**. The plan's 0.4 was
    raised on 8 Dec with recorded evidence (`source_ranking.md`); update the plan's table.
  - The Worker sorts points nearest first, which `imsAt` relies on.
  - The city file's times are converted from Israel civil time.
- Live decay: the shift is 0 for hours more than 1 h before the measurement, and the fitted curve applies from there to
  18 h. The anomaly is capped at 6 °C and 3 h old.
- Rain-probability calibration interpolates within the 0–100 table, with seasons weighted between their centres.
- Confidence: `>4 °C` maximum spread or `≥40` points of probability spread gives low; days 6–7 are always low; with one
  model only the horizon's low is shown. This is reasonable, but the spread ignores the ensemble spread (see I4).
- Radar arrival times are counted from now, not from the frame (`outlookNow`).
- Snow under 2 °C turns radar rain into snow.
- Negative temperatures are formatted with a U+2212 minus.

---

## Accuracy improvement opportunities, each with a way to measure it

| # | Idea | Reasoning | How to measure |
|---|---|---|---|
| I1 | Make "now" from the corrected blend plus ICON's 15-min residual (bug 7) | "Now" is the most-read number and today it gets none of the corrections the README credits with −6 % hourly error | Forecast log: MAE of the Hero value against IMS 10-min temperature at 84 stations, old vs new, held-out week |
| I2 | Anchor today's max and min to observations (IMS `/v1/live` or `/v1/ground` station max so far) | After about 14:00 the day's maximum is mostly observed; models plus 0.65 °C are worse than the thermometer | Daily-max MAE for issues after 14:00, against station Tmax |
| I3 | Calibrate the daily rain chance with its own table, and compute today's from the remaining hours | Removes the double number (bug 8); daily Brier skill measured 0.65 uncalibrated | Brier and reliability diagram of the shown daily % against gauge ≥ 0.1 mm per day, held-out year |
| I4 | Confidence from the ensemble, not ICON vs ECMWF only | Two deterministic models agreeing tells little at days 3–5; Open-Meteo's ensemble API gives the ICON-EPS and ENS spread | Spread-skill: correlation of the confidence class with the absolute error of Tmax and the rain hit rate by class |
| I5 | Snow-aware text plus a frost clause (min ≤ 2 °C, the IMS frost-warning practice) | Bug 1; frost matters to the Jordan Valley farmers the thresholds are tuned for | Replay winter days at Hermon, Jerusalem and Golan; count wrong-type phrases |
| I6 | Replace the model 15-min nowcast in Israel with the radar outlook (bug 5) | The data is interpolated hourly | POD/FAR of "starts within 30 min" against IMS 10-min gauges on the 2–7 Dec replay set (`observedRain.replay.test.ts` harness) |
| I7 | Heat wording from heat load (IMS עומס חום / discomfort index from T and RH) instead of Tmax alone; use it in `wear` | Coastal 31 °C at 75 % RH is more stressful than the Jordan Valley's 34 °C at 20 %; `wear` ignores humidity and uses only the mean temperature minus 2 for wind | Compare against the IMS heat-load category per station-day |
| I8 | Per-region rain thresholds (heavyMm and floodMm) | 7 mm in the Negev is a flood day; in the Galilee it is ordinary | IMS/HIS flash-flood days against the forecast; ETS by region |
| I9 | Dust from the CAMS `dust` field plus a station bias correction | CAMS PM10 underestimates the peaks of dust plumes | Against svivaaqm.net hourly PM10 on the 2025–26 dust events |
| I10 | Per-hour DST offset (bug 9) | Free correctness | Unit test around 24–27 Oct and 25–28 Mar |
| I11 | Hourly `apparent_temperature` | Fixes bug 4 and gives the strip and wear a felt temperature | — |
| I12 | Trend clause "חם יותר מאתמול" from observed yesterday, not the model's yesterday | Yesterday is known | Agreement of the clause with station Tmax(d) − Tmax(d−1) |

## Suggested order of fixes
1. Snow wording and the `קר` word (bug 1). Small, and very visible on the days people check most.
2. Live correction moving the days, plus the observed clamp (bug 2).
3. Rain hours as hour-ending (bug 3).
4. `rollForward` feels-like and the ×4 rain rate (bug 4).
5. The radar-first nowcast (bug 5).
6. The flood clause (bug 6).
7. Bugs 7–12 and the improvements, using the measurements above.
