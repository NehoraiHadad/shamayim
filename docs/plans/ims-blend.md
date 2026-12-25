# Plan: blend the IMS forecasts into the app

Status 2026-11-29: built (steps 1–4 below), on branch `claude/brave-ritchie-pdqqq2`, not yet merged or deployed. The
Worker needs a deploy for `/v1/ims`; until then the app finds no endpoint and shows its own blend. On the log, with the
shipped shares at stations within 3 km of an IMS point ("+ IMS" in the scorecard): temperature today 1.15 → 1.09 °C,
the day after 1.42 → 1.32; humidity 6.19 → 5.92 %; wind 4.36 → 3.79 km/h. In-sample (one week), so a first sign only.
Open: the city file's times are read as Israel civil time (with summer time); check that in the first summer week. The owner asked for it ("do what you think is right"). Work on branch
`claude/brave-ritchie-pdqqq2` (shamayim and shamayim-data). No PR without the owner asking.

## Why

The Worker has logged the IMS forecasts since 2026-11-23 (`worker/src/forecastLog.ts`):
- **City forecasts:** 175 cities, 6-hourly, 8 days. A forecaster writes the first 3 days.
- **INCA:** hourly, 72 h, 10 stations. It is ECMWF-based and corrected with the IMS stations.

`research/verification/scorecard_log.py` scores them against IMS stations at the same hours as the app. In the first
week (dry, 22 issues, 32 stations), a weight chosen on the first half of the week and tested on the second half gave:

| variable | source | best weight | app → blend, mean absolute error |
|---|---|---:|---|
| temperature | INCA | 0.7 | today 1.10 → 0.90 °C; tomorrow 1.17 → 1.12 |
| temperature | city | 0.4–0.6 | tomorrow 1.49 → 1.34 |
| wind | INCA | 0.8–0.9 | 5.6 → 4.5–4.7 km/h |
| wind | city | 0.7–1.0 | 4.9 → 4.1 km/h |
| humidity | INCA | 0.1 | no change |
| humidity | city | 0.5–0.6 | small gain |

The gain is consistent across leads and sources, but it comes from one week. So start at about half these weights and
let the monthly scorecard move them.

## Terms (checked 2026-11-29, https://ims.gov.il/he/termOfuse)

- **Allowed:** the information may be copied, distributed, made public and used in derivative works.
- **Credit:** a prominent, visible note that the source is the IMS, and that the IMS is not responsible for the
  information and is not a party to its publication. Credit is not required for processing that cannot be undone
  without considerable technical effort, but we credit anyway.
- **Not misleading:** the use must not mislead or harm the IMS's name.
- **Continuity:** the IMS does not commit to continuity. A service built on it must monitor the feed and have a
  fallback. Ours: the current blend.
- **Not relevant:** `/he/HISDisclaimer` is the Flood Forecasting Center's (restrictive) and does not apply.
- **Consequence:** this also settles the brief's "IMS redistribution terms unchecked". The private data repo stays as
  it is anyway.

## Design

**Starting weights.** The IMS share, applied after the app's own corrections:

| variable | city forecast | INCA |
|---|---:|---:|
| temperature | 0.3 | 0.3 |
| wind (mean) | 0.4 | 0.4 |
| humidity | 0.2 | 0 |

**Shipped now** (`IMS_SHARE`): INCA wind 0.7 since 8 Dec 2026; on 18 Dec 2026, on the log 23 Nov–18 Dec (split-half,
`shamayim-data/scorecard_log/ims_weights.txt`): temperature city 0.4 / INCA 0.5, humidity city 0.3 / INCA 0.2, wind
city 0.5 / INCA 0.7.

- **Where** (measured, `results/ims_blend_choices.md`): the full weight up to 3 km from the IMS point, then linearly
  to 0 at a distance per variable. The gain falls off fast, and far points make things worse:
  - temperature: 0 at 7 km (the city forecast gains +0.09 °C under 3 km, nothing at 3–7, −0.06 to −0.13 beyond; INCA
    is already worse at 7–12);
  - humidity and wind: 0 at 12 km (the city forecast still gains +0.06 % and +0.14 km/h at 7–12, loses beyond).
  - Height, temperature only: the full weight up to 100 m of difference, 0 at 300 m (points over 250–400 m higher or
    lower lose 0.2–0.4 °C). Humidity and wind show no height effect.
- **Order** (measured): blending after the live correction and before it score the same (0.814 and 0.813 °C in the
  first 18 h, with a strong own-station stand-in for the live anomaly). Blend after it, as planned: the live shift then
  touches only the Open-Meteo share, and INCA is already station-corrected. The blend still helps with the live
  correction on (0.898 → 0.814).
- **When:** today to the day after only (INCA covers 72 h; the forecaster writes the first 3 days).
- **INCA and a city together** (measured, 7 stations near both): average the two, then blend the average at the
  same weight. The mean of both beats either alone for temperature (0.85 against 1.01 and 1.09 °C), humidity and
  wind; blended into the app it is best or near-best for each. Where only one is near, use it.
- **City forecast times:** the 6-hourly steps are interpolated linearly to hours; since 25 Dec 2026 the temperature
  at local hours 08–17 follows the app's own curve between steps (the difference is what is interpolated). The steps are local time; check the
  file. INCA is UTC.
- **Gusts** (since 25 Dec 2026): moved by half the wind's shift (`GUST_FOLLOW`; docs/audits/forecast-2026-12-25.md).
- **Not blended for now:** rain and sky. The city file's rain is a 6-hour amount, and nothing in it is a chance
  of rain by hour. Revisit once a rainy month is logged.

**Data path.** It follows the live correction (`/v1/live`, `src/data/live.ts`, `applyLive` in
`src/data/openMeteo/provider.ts`):

1. **Worker, `worker/src/imsForecast.ts` with route `/v1/ims?latitude=&longitude=`.**
   - Fetch the two XML files, reusing `parseCities` and `parseInca` from `forecastLog.ts`, at most once an hour.
     Cache in KV or the Cache API.
   - Answer with the points within 12 km (id, lat, lon, height if known, steps) and the issue times.
   - Empty when none are near.
   - Add tests like the other Worker modules.
2. **App, `src/data/imsForecast.ts`.** Fetch alongside the forecast, the same way as `live.ts`. A failure or timeout
   means no blend (the terms' fallback).
3. **Domain, `src/domain/correction/imsBlend.ts`.**
   - A pure function `(hours, ims, place, now) → hours`. Weights in one table with the numbers above, and a comment
     pointing to the results.
   - Apply after `applyLive`. Check the order on the log: the live anomaly is measured against the Open-Meteo blend.
   - Israel only (`isInIsrael`), like the other calibrations.
   - Mark the hours it changed, for example `HourPoint.imsWeight`, so the replay and the scorecard can see it.
4. **Credit, `src/ui/Attribution.tsx`.** When the blend was used, add:
   `חלק מנתוני התחזית: השירות המטאורולוגי (התחזית העירונית ו־INCA). השירות אינו אחראי למידע ואינו צד לפרסומו.`
   ("Part of the forecast data: the IMS (the city forecast and INCA). The service is not responsible for the
   information and is not a party to its publication.")
   The footer already credits the IMS for calibration observations.
5. **Scorecard.**
   - `scorecard_log_app.ts` / `scorecard_log.py`: add a variant "app + IMS blend" with the shipped weights, and print
     the best weight per variable, source and lead for the month. That is how the weights get tuned.
   - The monthly session (scheduled task "Monthly forecast-log scorecard", trigger `trig_01G7j2AyR5HdLRvmpBn5Huww`,
     on the 2nd of each month at 07:23 Israel time) then reports it.
   - Change the shipped weights only after at least a month and a rainy spell, and only if the held-out half agrees.

**Tests.**
- Unit tests:
  - weight taper by distance and height;
  - interpolation of the city steps;
  - no blend outside Israel, after 72 h, or without data;
  - credit shown only when used.
- Run `npm test`, `npm run typecheck`, `npm run lint`, and the Worker tests in `worker/`.

## Order of work

1. Done (`ims_blend_choices.py`). Measure the remaining choices on the log, offline:
   - the distance and height tapers;
   - INCA against the city forecast where both exist;
   - blend before or after the live anomaly.
2. Done. Worker endpoint and its tests (`worker/src/imsForecast.ts`).
3. Done. App fetch, blend and credit, with their tests (`src/data/imsForecast.ts`, `src/domain/correction/imsBlend.ts`).
4. Done. Scorecard variant (`scorecard_log_ims.ts`) and weight report (`ims_weights.txt` from the monthly run).
5. Commit and push. Tell the owner, in Hebrew, what changes for users. PR only if asked.

## State of things elsewhere (2026-11-29)

- **PR [NehoraiHadad/shamayim#15](https://github.com/NehoraiHadad/shamayim/pull/15)** was merged on 2026-11-29. It contained:
  - "rain within three hours" read from the calibrated chance (≥ 30 %);
  - "רוחות חזקות" ("strong winds") from a forecast of 30 km/h;
  - the scene-harness fix for the red 06:20 land-light check;
  - `scorecard_log.py` and its scripts;
  - research files: `weaknesses.py`, `rain_wording.py`.

- **Rejected, do not retry without new data:**
  - regional temperature or humidity switches;
  - wind speed scaling for the displayed number;
  - ECMWF alone for night clouds;
  - commit b4432a3.
  - The text's rain phrases are already honest (`results/rain_wording.md`).
- **The forecast log:**
  - Copied to `shamayim-data/forecast_log/`, and the first scorecard is in `scorecard_log/2026-11.md`.
  - Cloudflare is read through the REST API (`research/verification/fetch_forecast_log.py`). The token is a network
    credential on the cloud environment, injected by the proxy, never in a variable or a file.
  - The IMS token is `$API_IMS` (run with `IMS_TOKEN="$API_IMS"`, never print it).
  - GitHub Actions in the private repo needs billing, which the owner does not have, so its workflow is manual only.
- **Data rule:** raw IMS data stays in the private repo `shamayim-data`. Scripts and aggregate results go in this repo.
