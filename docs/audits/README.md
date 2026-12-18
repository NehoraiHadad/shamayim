# Accuracy and optimization audit, 18 Dec 2026

Three reviews ran in parallel, then the fixes:
- [live-check-2026-12-18.md](live-check-2026-12-18.md): the production app's own pipeline, against IMS observations and the IMS city forecast at 18 places (a dry day, ~13:00).
- [code-audit-2026-12-18.md](code-audit-2026-12-18.md): the forecast, correction and wording code, each bug reproduced.
- [optimization-2026-12-18.md](optimization-2026-12-18.md): load, network, quota, battery and the Worker's budgets, measured.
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

## Open

- Deploy (merge to main): Eilat, ground, live, normals and the cron only change in production after the Worker deploys.
- Scene model cost grew gradually from 24 ms to 105–115 ms cold since 20 Nov (`cloudSheetOf` ~40 %); no single bad commit, `test:perf` fails its budget; `docs/design/qa/canvas/perf.md` is stale.
- 11 MB of Sentinel-2 imagery per new place (a small grid made server-side would be ~30 kB).
- R2 grows ~1 GB a month with no retention (free 10 GB fills around Oct 2027).
- Dust wording uses CAMS hourly peaks, not Israel's 24-h PM10 values (45 / 130 / 300 µg/m³).
- Score the radar-timed "starts in about N minutes" (POD/FAR within 30 min) on the R2 radar archive against IMS 10-minute gauges (`shamayim-data` `scripts/rain_now/`); needs R2 read access. The app no longer reads Open-Meteo's `minutely_15`; dropping it from the request (and the Worker's allowlist) would trim each answer, at one cache miss per place.
- Hourly rain chance in a wet month: re-check at the end of winter (`rain_regime_check.py` against the forecast log); a day-regime table did not hold up held out on 18 Dec.
- Re-run `build_live_tables.py` when station 508 has a season of its own data.
