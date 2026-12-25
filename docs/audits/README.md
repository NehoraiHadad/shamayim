# Accuracy and optimization audit, 18 Dec 2026

Three reviews ran in parallel, then the fixes:
- [live-check-2026-12-18.md](live-check-2026-12-18.md): the production app's own pipeline, against IMS observations and the IMS city forecast at 18 places (a dry day, ~13:00).
- [code-audit-2026-12-18.md](code-audit-2026-12-18.md): the forecast, correction and wording code, each bug reproduced.
- [forecast-2026-12-25.md](forecast-2026-12-25.md): a week later, the changes below scored on days they had not seen, and the next round (mountain towns, the city forecast's daytime curve, gusts).
- [lows-2026-12-25.md](lows-2026-12-25.md): the daily low, measured once the night is over, and on dry calm nights.
- [rain-now-2026-12-25.md](rain-now-2026-12-25.md): why "raining now" was wrong, and the radar frame's real time.
- [optimization-2026-12-18.md](optimization-2026-12-18.md): load, network, quota, battery and the Worker's budgets, measured.
- [optimization-2026-12-25.md](optimization-2026-12-25.md): a later pass on load and interaction, before and after.
- The monthly scorecard on the whole forecast log (23 Nov–18 Dec, 100 issues, 169k forecast hours, 32 stations): `shamayim-data/scorecard_log/2026-12.md`.

## What the numbers say

- Temperature: MAE 1.02 / 1.08 / 1.13 °C today / tomorrow / day after, under the held-out reference (1.10 / 1.22 / 1.27). Live check: "now" within 0.6 °C on average, today's max within 1 °C, sunrise/sunset within a minute.
- Mean wind is still low by about 1 km/h; the IMS blend removes most of it (bias −0.4 → −0.2 … −0.3).
- Hourly rain chance in this wet December: the calibrated chance under-forecast (shown 20–40 % → 44–49 % rained; raw blend Brier 0.119 vs calibrated 0.122 today). Not changed: one wet month against a held-out year of a million hours; re-check at the end of winter.

## Fixed (this branch)

| Area | Fix |
|---|---|
| IMS blend | Shares retuned on 25 days (split-half): temperature city 0.4 / INCA 0.5, humidity 0.3 / 0.2, wind city 0.5; error down in all nine lead × variable cells |
| "Now" | Temperature, humidity, wind and gust follow the corrected hourly blend at the minute (were raw ICON: e.g. Beer Sheva wind 13.2 shown vs 8.6 observed); live and IMS corrections reach it once |
| Feels-like | Wind chill / NWS heat index from the corrected values (ICON's raw value showed "feels like 8" at a mild sunny 12 °C) |
| Today's high/low | Follow the live correction; the high is never under "now", the low never over it |
| `rollForward` | Keeps feels-like; rain per 15 min was an hour's total (2 mm/h drawn as 8) |
| DST | Each hour's own UTC offset in every correction |
| Today's rain chance | From the hours still ahead |
| Rain hours | An hourly row stamped HH:00 is the hour HH−1→HH (`domain/rainHour.ts`): start times, parts of the day, umbrella, the strip's "now" slot, the rain map's forecast time |
| Rain timing | "Starts/stops in about N minutes" from the rain map's radar outlook, in its words; no rain named inside the time the radar vouches dry; without radar, the hourly rows by the hour ("בשעה הקרובה"), never Open-Meteo's interpolated 15-minute data |
| Strip | Every slot shows the rain of the hour it opens (slot 15:00 → row stamped 16:00): chance, "?" and wet icon; two-hour slots the wetter hour; the wear card's start clock and the strip agree |
| Daily rain chance | Checked, unchanged: held out (31,648 station-days) the raw daily maximum was already reliable (Brier skill 0.645); no table beat it with a 95 % interval clear of zero (`results/rain_daily_calibration.md`) |
| Snow | Worded as snow (no mm, no flood line); "קר" under 10 °C |
| Flood line | Not from thunder alone: ≥ 14 mm, or ≥ 7 mm with thunder |
| Eilat | IMS station 64 → 508 (64 retired 13 Dec): live correction and gauges back |
| `/v1/ground` | Retired gauges (35, 59, 265, 348, 504) dropped; silent gauges hand their slot to the next |
| Live correction | Station on the spot ×10, height taper 100–300 m; held-out error −10 % → −12.5 % (no station), −17 % → −30 % (on a station) |
| `/v1/normals` | 0.1° cells, 10 sampled years (~261 calls instead of ~783, over the 600/min limit), R2 for good, failures cached; app: 3 s timeout, 30 min pause after a failure, sends the place's height |
| Cron CPU | One `Intl` formatter (city file 917 → 59 ms); radar archive lists each day once (~67 → ~3 R2 calls) |
| Battery | Scene loop pauses off screen (main thread 94 % → 2 % scrolled away); no polling while hidden; radar timeouts |
| Load | Scene chunk asked at boot; first-screen fonts preloaded; latin-ext not precached |

## Round 2 (18 Dec 2026, later)

| Area | Change | Evidence |
|---|---|---|
| Daily low | Region × season × calm-clear-night table for villages and open country (Arava, coast, Golan, Jordan Valley, Negev); towns untouched | Held-out day ahead 1.92 → 1.41 °C where applied; Dec log, 10 rural stations 1.82 → 1.22 |
| Dead Sea wind | Shore below 100 m, a + b × blend per lead and hour | 6.54 → 4.87 km/h held out, bias −5.4 → +0.1 |
| Rain timing | "Starts/stops in about N minutes" from the rain map's radar outlook; never contradicts the map; models' hours otherwise | 25-case consistency test against the map |
| Hourly strip | Every slot shows the hour it opens (chance, icon); agrees with the wear card | — |
| Dust | 24-h PM10 mean against Israel's 45 / 130 / 300 µg/m³ with the Ministry's advice | Clean Air regulations 2011 |
| UV, heat, frost | WHO UV bands; IMS heat load (½T + ½Tw); frost on clear calm nights ≤ 2 °C | WHO 2002; IMS note Aug 2022 |
| Land imagery | `/v1/land-near` builds the near land grid in the Worker (bit-identical): first open 11.9 MB → 1.9 MB; far-land NDVI now found (GIBS publishes it ~17 days late) | `worker/test/landNear.test.ts` |
| GPS quota | GPS places ask at a shared 0.01° point with their own height | — |
| Scene | Lazy world keys, memoised terrain key, contrail and receiver-blend caches; `test:perf` measures per real frame, 3 cold samples, budgets with target and ceiling (`docs/design/qa/canvas/perf.md`) | Layer descriptors hash-identical; pixels unchanged |
| Normals | Two archive requests at a time, finished under `waitUntil` (production drew 429 "too many concurrent") | Cold 2.9 s, warm 0.3 s after deploy |
| Cron | First run after deploy: 92 ms CPU (was up to ~2,050 ms, cut 14 times in a week) | Worker logs |

Checked and not shipped (held out, no gain or a loss): a calibrated daily rain chance (Brier change crosses zero; the raw daily chance is already reliable), a wet-regime hourly table, mean-wind tables outside the Dead Sea (Jerusalem stations worse), terrain-scaled wind, humidity tables (−0.02 %), ensemble-spread confidence (no archive to score it on).

## Week of 19–25 Dec 2026

[live-check-2026-12-25.md](live-check-2026-12-25.md): "now" held; the "raining now" thresholds held out of sample; light rain coming into dry air (under 60 %) no longer gets a time; an IMS outage no longer clears the live correction; Givat Ram 22 → 512. No rain fell, so `STOP_SCALE` and `ARRIVAL_MARGIN_MIN` are still unconfirmed on new rain.

## Reliability plan (25 Dec 2026)

The owner's goal: accurate enough that people trust the app and choose it. In order of how much a user notices the error;
each item names its evidence and what would settle it. Score before and after on days not used for the choice, and say
when a gain is not significant.

| # | Error a user sees | Measured | Next step |
|---|---|---|---|
| 1 | "גשם קרוב" under a clear sky | 12–13 of 25 places on 25 Dec. Fixed that day: only within 25 km and in air of 50 % and more (`RH_NEAR`, `CLOSE_KM`); in the dry week 11,678 → 286 such claims, and 98–100 % of the true ones within 25 km kept | The 50 % was read with both weeks in view: re-run `score_near.py` on the next wet and dry weeks |
| 2 | "Raining now" wrong or missed | 8–19 Dec, 122k station-clocks, the app's own rule: POD 0.59, FAR 0.37, CSI 0.44. **Improved 25 Dec** ([rain-now-2026-12-25.md](rain-now-2026-12-25.md)): the radar frame shows rain ~10 min older than its label (`FRAME_LAG_MIN`); now 0.63 / 0.32 / 0.49, moderate and heavier rain caught 78 → 83 %; the same gain on 2–7 Dec | Owner's decision: read the IMS radar in the app (R10), CSI 0.49 → 0.54 on the same days. Re-run `score_lag.py` after the next wet weeks |
| 3 | Hourly rain chance too low when it matters | Shown 20–30 %, rained 42 % (log from 23 Nov) | Re-fit on the log at the end of winter; one wet month was not enough to beat the table |
| 4 | "Starts in about N minutes" | True at the gauge 39 % (7–19 Dec, ~7 events); no rain since to test the 19 Dec changes | Re-run `scripts/rain_timing` after each wet week |
| 5 | Night lows on dry clear nights | MAE 3.2 °C on the coastal plain, 2.5 °C in the Negev. 25 Dec: calm nights in open country follow the humidity ([lows-2026-12-25.md](lows-2026-12-25.md)): under 50 %, 1.50 → 1.27 held out; 18–25 Dec, calm 2.75 → 2.39, but all nights on the coast 2.96 → 2.94 | Partly open: nights the models call windy while hollows lie calm need a sheltering measure of the place; coastal towns need a thermometer away from the shore |
| 6 | Today's low after the night is over | Forecast shown, up to 5.7 °C from the measured one. 25 Dec: at a place on a station, the measured low and the hours ahead ([lows-2026-12-25.md](lows-2026-12-25.md)): 1.16 → 0.19 at 10:00 | Needs a Worker deploy, then a live check. Places over 2 km from a station keep the forecast: a neighbour's low was mostly worse |
| 7 | Never checked live | Afternoons, cloudy and wet days, feels-like, today's high | Repeat the live check on such a day |

Raw evidence is in `shamayim-data`: `forecast_log/` (every issue from 23 Nov), `scorecard_log/`, `rain_timing/`.

## Open

- From 25 Dec ([forecast-2026-12-25.md](forecast-2026-12-25.md)): the IMS temperature and humidity shares did not help in the dry week of 18–25 Dec; re-check them after the winter. Lows on dry clear nights in the Negev and on the coastal plain are the largest error left (row 5 above).
- Scene: the cold model, scrub model and animated frame are still above the plan's targets (ceilings are set at today's cost). Done 20 Dec (owner chose this over coarser clouds): the next scrub positions' worlds are built and their cloud sheets run while the page is idle (`scene/react/worldPrefetch.ts`), pixel-identical; with 150 ms idle between frames a frame's world 8–20 → ~0 ms and its model p50 −35 to −50 % (`docs/design/qa/canvas/perf.md`, "Idle prefetch"). A back-to-back drag (no idle), the rewind to now and the live minute tick are not helped. Open: the outside view and the planes' light could be run ahead the same way; moving the model into the worker. The main-thread painter split was done 25 Dec (scene chunk 336 → 206 kB gz).
- Radar timing scored (19 Dec, `shamayim-data` `rain_timing/RESULTS.md`, 7–19 Dec, 90 gauges, ~7 rain events): "starts in about N" came true at the gauge 39 % of the time (light rain 34 %, moderate 60 %, heavy 69 %; 3 % without it), timing MAE ~23 min; "stops in N" ran about twice too long, so it is now halved (`STOP_SCALE`, held-out MAE 34 → 26 and 32 → 21 min) and "longer than an hour and a half" (true 33 %) reads "עוד זמן מה"; the dry window now ends 20 min before the radar's arrival (`ARRIVAL_MARGIN_MIN`, held 70 % → 81–86 %); the 60-minute no-rain-near window held 98 %. Light rain on its way now reads "ייתכן גשם קל בעוד…" (owner, 19 Dec). Open: re-score after more wet weeks (`scripts/rain_timing/run.sh`). `minutely_15` is no longer read by the text; dropping it from the request would trim each answer.
- Hourly rain chance in a wet month: re-check at the end of winter (`rain_regime_check.py` on the forecast log).
- Gusts a day ahead: re-fit from the forecast log after a full season (bias flips sign between months).
- Confidence from ensemble spread: log the spread for a season first.
- CAMS PM10 misses dust plume peaks: a correction from the Ministry's stations on dust days.
- R2 is kept whole (89 MB, a few MB a day; the account's 10 GB is shared by every bucket): revisit past ~7 GB.
- Re-run `build_live_tables.py` when station 508 has a season of its own data.
