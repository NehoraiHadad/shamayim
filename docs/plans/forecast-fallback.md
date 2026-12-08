# Plan: a forecast when Open-Meteo is down

Owner, 1 Dec 2026: the app stopped updating. Find the cause, look at every alternative, decide, and write the plan.
Work on branch `ccr-c0366ac3-oxzu26`. No PR without the owner asking.

## What happened

- From 30 Nov 2026, `api.open-meteo.com` answered most requests with `503 {"error":true,"reason":"The service is overloaded"}`.
  On 1 Dec at 13:20 UTC, 15 of 16 test requests failed. Some requests still got through:
  - The Worker's 6-hourly forecast log timed out at 12:40 UTC on 30 Nov and at 00:40 UTC on 1 Dec.
  - The other runs got data, including the 12:40 UTC run on 1 Dec.
- StatusGator logged incidents on both days (https://statusgator.com/services/open-meteo). No announcement was found.
- Related history:
  - In October the maintainer said the free cluster "only drops API requests during peak loads at every full hour" ([#2220](https://github.com/open-meteo/open-meteo/issues/2220)).
  - Paying customers run on separate clusters ([#2219](https://github.com/open-meteo/open-meteo/issues/2219)).
  - Neither statement is checked here beyond the issues themselves.
- The Worker passed the 503 through, because it had nothing usable to answer with:
  - Its stale-if-error copy is in the Cache API.
  - That copy is per data centre, may be evicted, and is served only up to 12 h.
  - The app showed "אין תחזית כרגע · השירות עמוס".
- Everything except the IMS correction depends on Open-Meteo:
  - the forecast (ICON + ECMWF);
  - air quality (CAMS), the normals (archive API) and the place search (geocoding);
  - `/v1/sky-ahead` and `/v1/land-weather`.

  Only the forecast stops the app; the rest degrade quietly.

## What the app needs from a forecast

The app reads one Open-Meteo answer (`src/data/openMeteo/request.ts`):
- an unsuffixed `current` block;
- `hourly` and `daily` columns with the suffixes `_icon_seamless` and `_ecmwf_ifs025`;
- `minutely_15` precipitation.

The mapper takes a missing model column as null, and `blendNumber` then uses the other model. So **a single-model answer in this shape works without any change to the app**. What the app cannot do without, in order of weight:

1. Temperature, the weather code, rain amount and **hourly rain chance**. The rain chance is the umbrella decision, and it is calibrated against IMS gauges.
2. Cloud cover, total and by layer (low/mid/high). The scene, the cloud correction and the dry-sky words use it.
3. Wind and gusts, humidity, sunrise and sunset.
4. Scene extras: visibility, winds at 850/700/300 hPa, 250 hPa air, CAPE and the freezing level. Without them the scene already falls back to climatology or to the weather code (`src/world/`).

## Sources examined

### Side by side, 1 Dec 2026, Bet Shean (IMS city 75, 17 km from Shadmot Mehola)

Sources compared:
- Open-Meteo from the Worker's 12:40 UTC log run;
- MET Norway at 13:20 UTC;
- IMS `city_portal` at 14:02 local.

Times are UTC. A dash means the source does not give the value.

| UTC | T ICON / ECMWF / MET / IMS | rain chance ICON / ECMWF / IMS | cloud ICON / ECMWF / MET | gust ICON / ECMWF / IMS |
|---|---|---|---|---|
| 12-01 18 | 16.8 / 15.7 / 15.6 / 16.8 | 0 / 0 / 0 | 46 / 0 / 0 | 13 / 8 / 9 |
| 12-02 02 | 16.4 / 13.8 / 14.3 / 14.0 | 0 / 26 / 30 | 100 / 81 / 95 | 6 / 8 / 8 |
| 12-02 06 | 16.9 / 15.1 / 15.4 / 14.8 | 13 / 84 / 75 | 100 / 98 / 95 | 8 / 13 / 9 |
| 12-02 10 | 20.7 / 18.0 / 18.4 / 17.3 | 58 / 98 / 90 | 100 / 98 / 100 | 34 / 36 / 18 |
| 12-02 14 | 18.9 / 16.3 / 17.1 / 19.6 | 43 / 100 / 95 | 84 / 75 / 45 | 26 / 21 / 27 |
| 12-03 02 | 15.2 / 13.0 / 13.3 / 16.0 | 28 / 92 / 85 | 90 / 54 / 52 | 17 / 14 / 28 |
| 12-03 10 | 19.3 / 18.8 / 18.8 / 18.9 | 41 / 89 / 35 | 100 / 46 / 62 | 46 / 42 / 32 |

How to read it:
- **MET Norway is ECMWF.** It runs ECMWF at about 9 km outside the Nordics ([data model](https://docs.api.met.no/doc/locationforecast/datamodel)), and its numbers follow ECMWF to about 0.5 °C.
- **IMS rain chance follows ECMWF's probability closely.** The IMS gust units look like km/h; confirm this before use.
- One case decides nothing about skill. Skill is step 2 below.

### Every alternative

| Source | Gives | Lacks | Terms and limits | Verdict |
|---|---|---|---|---|
| **MET Norway Locationforecast 2.0** | ECMWF ~9 km, 10 days (hourly to ~65 h, then 6-hourly): temperature, cloud total/low/mid/high, rain amount, humidity, wind and direction, UV, fog, a weather symbol | Rain chance, gusts, visibility, aloft winds and CAPE (outside the Nordics) | Free, no key, NLOD/CC BY 4.0 with credit "Data from MET Norway". Under 20 req/s; the User-Agent must name the app and a contact; honour `Expires` and send `If-Modified-Since`; at most 4 decimals in coordinates. A caching proxy is expected ([ToS](https://api.met.no/doc/TermsOfService)) | **Fallback forecast** |
| **IMS `city_portal/<id>`** (the IMS site's own JSON) | 175 cities, hourly for 7 days: temperature, **rain chance**, rain, gusts, wind and direction, humidity, UV, PM10, an IMS weather code. Also the official warnings and the forecaster's daily text | Cloud cover beyond the code. Points, not a grid. Updated about twice a day (08, 20 local) | Undocumented: it may change without notice, and the IMS promises no continuity. The terms (checked 29 Nov, `ims-blend.md`) allow use with a visible credit. No HTTP caching (Drupal `no-cache`), so the Worker must cache it | **Rain chance and gusts for the fallback; worth scoring for the main blend** |
| IMS XML files (in use) | City forecasts 6-hourly, INCA hourly 72 h at 10 points | No hourly rain chance | As above | Keep as is |
| Open-Meteo paid (`customer-api.open-meteo.com`) | The same API on separate clusters: no change to the code but a key | — | Standard 1M calls a month; Professional (needed for the archive API) 5M. Prices not verified: $29 and $99 a month in June 2023 | **Owner decision, gate below.** Also needed for any store release or commercial use |
| Self-hosted Open-Meteo (its open data on S3 and its Docker image) or ECMWF open data (GRIB, 0.1° since 20 Oct 2026, CC BY 4.0) | Everything, including layers and gusts | — | A server to run and maintain. ECMWF has no point API. Days of work | Deferred: only if the paid plan is refused and the outages recur |
| OpenWeather, Tomorrow.io, WeatherAPI, Visual Crossing, Pirate Weather, Google Weather, Weatherbit, Meteosource, AccuWeather, Meteomatics, Stormglass | Varies | No confirmed cloud by layer; free tiers of 50–1,000 calls a day, against an estimated 10k–30k a day for the app (100–300 places every 15 min); keys; some forbid redistribution or need non-commercial use | — | Rejected |

The prices and limits in the last two rows were seen on 1 Dec 2026, through the vendors' pages; several prices did
not render. They are not re-checked here.

## Decision

The protection comes in layers, each used only when the one before it has nothing:

1. **Cache API copy**, up to 12 h. Already there.
2. **The durable copy in R2**, up to 24 h. Built.
3. **MET Norway, adapted to the app's shape**, with rain chance, gusts and (since 8 Dec) the mean wind from the
   nearest IMS city when in Israel.
4. **The R2 copy from 24 to 48 h old**, only if MET fails too.
5. "אין תחזית" only when all of them fail.

The order changed on 8 Dec 2026, owner's decision, after the storm re-score (step 2): a 24 h old app forecast still
beat fresh MET on temperature and wind, a 48 h old one no longer did, and MET was better on rain throughout.

Separately, start scoring MET Norway and the IMS hourly rain chance against the gauges. The IMS hourly rain chance
may be worth blending even when Open-Meteo is up; rain is the first open item of the scorecard.

The paid Open-Meteo plan is the simplest real fix, but it costs money each month. It is the owner's call, at the
gate in step 4.

## Steps

### 0. Built on this branch (not deployed)

- `worker/src/backup.ts`, R2 bucket `shamayim-backup` (created 1 Dec): `/v1/forecast` keeps each place's last good
  answer, written at most once per place an hour.
  - It is served marked `STALE` up to 48 h old, when the Cache API has nothing usable.
  - R2, not KV: KV's free plan allows 1,000 writes a day for the account. Places come from GPS, and the live
    correction and the log write to the same namespace.
- An overload answered with `200` and Open-Meteo's error body is read as a 503: never cached, never backed up.
  This was reported once; it was not reproduced here.
- Verify after deploy: `X-Cache: STALE` with `X-Stale-Reason` during the next outage, and objects in the bucket.

### 1. MET Norway fallback: built, Worker and app (not deployed)

Built on 1 Dec 2026 on top of step 0, Worker and app; checked end to end under `wrangler dev` with `FORCE_FALLBACK`
(MET + Bet Shean, 90 % chance for 2 Dec 12:00). The original plan follows this summary.

- `worker/src/metno.ts`: the route's last resort (`lastResort: 'metno'` in `routes.ts`), asked by `proxy.ts` only when
  Open-Meteo failed (429, 5xx, timeout, unreachable, invalid) and neither the Cache API copy nor the R2 backup is usable.
  - `locationforecast/2.0/complete`, the place rounded to 4 decimals, the User-Agent below, a 3 s limit (MET and the
    IMS page together). The forecast route's own Open-Meteo timeout is 4 s, so a fallback after a timeout still lands
    inside the app's 8 s.
  - The raw answer is kept in the Cache API per point until its `Expires` (at least 10 min), then revalidated with
    `If-Modified-Since`; kept 6 h past that, and served if MET itself fails. One MET request per place per window.
  - Any failure gives null and the refusal passes through as before. Nothing of the fallback is written to the
    forecast's Cache API key or to R2.
- `worker/src/metnoAdapter.ts`: Open-Meteo's shape, `_ecmwf_ifs025` columns only, no `_icon_seamless`, no `minutely_15`.
  - Hourly: temperature, rain, code, cloud and its layers, wind (km/h) and direction, humidity; with an IMS city also
    rain chance and gusts. Left out: visibility, snow depth, the winds aloft, the 250 hPa air, CAPE, freezing level.
  - An hour's rain and code are those of the hour ending at it, as in Open-Meteo. The 6-hourly tail is spread over its
    hours (instants linear in time, directions along the shorter arc).
  - Daily: the worst hour's code; max/min from the hours and MET's 6-hour extremes inside the day; the sum of the hours;
    sunrise and sunset from NOAA's formula (`worker/src/sun.ts`, within 2 min of Open-Meteo's on every day of 3
    recorded answers at 2 places). Chance and gust maxima only with IMS.
  - `current`: the instants interpolated to now; `apparent_temperature` is MET's own (the BoM formula if absent);
    `is_day` from the sun's elevation; no visibility. The app requires a gust: the IMS gust of the hour, never below
    the mean wind, or the mean wind itself when there is no IMS city (a stand-in, said so in the code).
- `worker/src/imsCityPortal.ts` and `imsCities.ts` (the 175 cities, copied from one fetch): the nearest city within
  20 km and 300 m of MET's height, inside a box round Israel. It reads `full_forecast_data/<lid>` (the same days as
  `city_portal/<lid>` without the page: ~1.2 s and 70 KB against ~2 s and 180 KB, which timed out under 3 s), asked
  for alongside MET, and kept an hour in the Cache API. Gusts are read
  as km/h (the page marks wind km/h, and gusts run 1.5–3 times it); an IMS gust below MET's mean wind is raised to it.
- Marked: body `"source":"met-norway"` and, with IMS, `"sourceIms":{"id","name","km"}`; headers `X-Source: met-norway`
  (exposed to CORS), `X-Cache: FALLBACK`, `X-Fetched-At` = MET's `updated_at`, `Cache-Control: public, max-age=300`.
- Local check: `FORCE_FALLBACK=1` in `worker/.dev.vars` makes `/v1/forecast` answer from MET straight away, only for
  requests to localhost. It is not a request parameter or header, and wrangler.toml must not set it (a test checks).
- Tests: recorded MET (Shadmot Mehola, Eilat) and IMS (75 Bet Shean, 31 Eilat) answers in `worker/test/fixtures/`. The
  adapter's output for them is `src/test/fixtures/forecast-fallback-*.json`, read by the app's `mapForecast` and
  provider in `src/data/openMeteo/fallbackContract.test.ts`.

**The app side** (`src/data/openMeteo/mapFallback.ts`, `provider.ts`, `StatusLine.tsx`, `Attribution.tsx` and others):
- A pill "מקור חלופי" in the status line ("MET Norway" is read aloud and in the footer, not in the pill, which
  squeezed the place name at 390 px); the footer credits "נתונים: MET Norway (ECMWF, CC BY 4.0)" and, with an IMS city,
  the IMS credit, with a note on what the backup gives.
- Data 3 h old or more says so in the warning colour ("עודכן לפני 9 שעות"), for the R2 copy too.
- One model: the confidence line is hidden for days 0–4, not "תחזית יציבה".
- Unknown chance and gusts show as unknown ("· גשם" without a number, "?" in the strip, "אין נתון על המשבים"); rain
  the model forecasts still reads as "ייתכן גשם".
- The IMS chance is shown as given, not through the calibration fitted on Open-Meteo's blend.
- Stills: `docs/design/qa/fallback/`.

**What differs from the plan, and what the app loses** (as found by the Worker build; the app side above answers the
confidence, gusts and chance points, and the timeouts were fitted after).
- No past day, and today starts at the current hour: MET has nothing earlier. Today's max/min cover only the rest of
  the day. The morning "warmer/cooler than yesterday" sentence and the night sky's dusk of the evening before are
  missing; the app already tolerates both.
- One model: the day's spread is 0, so the confidence tag reads as if the models agreed (`confidenceFor`).
- Without an IMS city (outside Israel, or none within 20 km and 300 m), hourly and daily gusts read 0 in the app
  (`windGusts` 0, "משבים עד 0 קמ״ש" in a day's sheet). The chance is unknown: the sheet says "אין נתון על הסיכוי", the
  row and the hours show none.
- The app gives up after 8 s, but the Worker waits 10 s for Open-Meteo, so after an upstream timeout MET answers too
  late. The overloads seen (fast 503s) are covered.
- `?forceFallback=1` became the `FORCE_FALLBACK` variable, so no request can switch it on.

**Plan as written.**

**Fetch.** In `worker/src/metno.ts`, on `/v1/forecast` when the upstream fails and layers 1–2 have nothing:
- Fetch `locationforecast/2.0/complete` with the place rounded to 4 decimals.
- Send the User-Agent `shamayim-weather/1.0 github.com/NehoraiHadad/shamayim`.
- Keep the answer in the Cache API until its `Expires`.

**Map it to the forecast route's answer.** Fill only the `_ecmwf_ifs025` columns, since MET is ECMWF; the ICON columns
are left out, so the app's blend uses ECMWF alone.
- Rain amount, cloud layers, humidity and wind (m/s → km/h) map hour for hour.
- MET's 6-hourly tail becomes hourly steps. The 6-hour amount is spread over its hours, and the instant values are
  interpolated.
- The `symbol_code` becomes a WMO weather code (a fixed table, tested).
- `current` comes from the hour nearest now.
- The daily max/min, sum and code are computed from the hours.
- Sunrise and sunset come from a solar formula (NOAA), checked against Open-Meteo's for 3 places.
- No `minutely_15`; the nowcast already skips it when absent.

**Rain chance and gusts.** Take them from the nearest IMS `city_portal` city within 20 km and 300 m of height. Cache it in
the Cache API for an hour, so one request per city an hour at most. Outside that radius, leave them null; the app shows
"—" for an unknown chance (check this).

**Mark it.** Add the header `X-Source: met-norway` and a top-level `"source":"met-norway"` in the body.
- The app shows "מקור חלופי · MET Norway" in the status line and credits "נתונים: MET Norway", plus "השירות המטאורולוגי"
  when IMS was used.
- The temperature, cloud and rain-chance corrections stay on. They were fit on ECMWF-like input.

**Tests.** A recorded MET answer for Shadmot Mehola and Eilat goes through the adapter and then through the app's
`mapForecast`. The checks: no `DataError`; hours, days, sunrise and sunset present; codes sane.

**Verify.**
- In the app at `?forceFallback=1` (dev-only Worker header), with stills of the main screen and of a day's sheet.
- After deploy, one real outage: the status line and the data.

### 2. Score the sources against the IMS stations: ranked 1 Dec, re-scored after the storm 8 Dec

**Ranking, 1 Dec** (`research/verification/results/source_ranking.md`, `source_ranking.py`).
- **Data:** 23 Nov – 1 Dec 2026, 33 log issues, 32 stations, every source on the same station-hours.
- **"Consistent" means both:** the 95 % interval from resampling days excludes zero, and both halves of the period
  agree.

| variable | who is best | how sure |
|---|---|---|
| wind | **IMS** (city and INCA): 0.5–1.1 km/h better than the app, and still better after removing the app's too-weak bias | consistent |
| temperature | **50/50 app and IMS** (−0.11 to −0.17 °C); IMS alone only ties the app | consistent |
| humidity | **50/50 app and IMS city** (−0.7 to −0.9 %); INCA alone is worse | consistent |
| gusts | **the app**; no IMS gust was logged before 1 Dec | consistent, but IMS untested |
| chance of rain | **the app's calibrated number**; it still overstates 40–60 % hours | about 4 rain days: low |
| cloud | no ground truth for the period; long-term, the app's blend | unknown |

ECMWF alone is last on every variable, and ICON alone is a little behind the app; both orders match the long-term
held-out scores. The owner's guess (IMS closest to the truth) holds for wind, ties for temperature and humidity (where
the average of the two is best), and cannot be judged yet for rain.

**Logging, built 1 Dec** (`worker/src/logExtras.ts`). It covers the 39 IMS cities within 3 km of a station:
- IMS `full_forecast_data` (hourly chance of rain, gusts, temperature, humidity, wind, rain, code and each row's
  `created`), on the 06 and 18 UTC issues;
- MET Norway, on the 00 and 12 UTC issues.

Each issue makes at most 42 requests, within 50.

**Done on 8 Dec 2026** (once the 2–7 Dec storm was in the station data): the monthly run for 2026-12, `imsCity` and
`metno` added to `scorecard_log.py` and `source_ranking.py`, and the re-score below.

**Then, on the 2 Jan run, move the IMS shares in `imsBlend.ts`** (proposed, only if the held-out half agrees):

| variable | city | INCA |
|---|---|---|
| wind | 0.4 → 0.7 | 0.4 → 0.7 |
| temperature | 0.3 → 0.5 | 0.3 → 0.6 |
| humidity | 0.2 → 0.4 | stays 0 |

Rain needs about 20 rain days: mid-to-late January 2027. Decide then whether the IMS hourly chance joins the main
blend.

**Re-score after the storm, 8 Dec 2026** (`source_ranking.md`, section "Storm re-score, 8 Dec 2026").
- **Data:** 23 Nov – 8 Dec, 60 issues, 32 stations. The two new sources are scored on their own issues against the
  app of the same issue: IMS hourly on 06/18 UTC, MET on 00/12 UTC, both 2–8 Dec only. That is 6–7 days, nearly all
  stormy.
- The storm at these stations: a median of 92 mm over 2–7 Dec (max 252 mm, Zova). On 2 Dec the central coast had
  15–32 mm; the warning's 75–100 mm fell over the whole spell.

| question | finding | how sure |
|---|---|---|
| a. IMS on wind in the storm | **INCA yes, more than before:** −2.27 km/h in the storm, −1.51 over the period, every lead. The **city forecast no longer** (+0.29 in the storm, −0.22 overall, both spanning zero; −0.61 before). The shipped blend beats the app in every period | consistent; medium |
| b. 2 Dec totals, all stations (observed 14.6 mm) | a day ahead: app 7.6–8.4, ICON 5.1–6.0, ECMWF 11.3–12.4, city file 1.0–2.9, IMS hourly 13.7 (1 Dec 18 UTC), MET 13.5 (2 Dec 00 UTC). Central coast (16 mm): app 19, ECMWF 22–28, IMS hourly 16, MET 29 | one day; low |
| c. IMS hourly chance against the app's shown chance | Brier, app / IMS / 50/50: 0.200 / 0.177 / 0.161 today, 0.210 / 0.177 / 0.169 tomorrow, 0.208 / 0.185 / 0.175 day after (n 3,332–8,460; 45 % of hours wet). IMS is sharper and better-resolving but overstates its middle; the calibrated app understates in the storm; their **mean is best**, consistent at 24–25 of 30 stations. IMS's chance updates once a day (the 06 UTC rows repeat the evening's) | one storm; low–medium |
| d. Proposed shares, held out (after 1 Dec 13 UTC) | **holds:** INCA wind 0.4 → 0.7 (−0.67 km/h, consistent, best 0.9–1.0). **Does not hold:** city wind 0.4 → 0.7 (+0.12, best 0.4–0.5), city temperature 0.3 → 0.5 (+0.016 °C, best 0.2–0.3), city humidity 0.2 → 0.4 (+0.24 %, worse, consistent). **Weak:** INCA temperature 0.3 → 0.6 (−0.014 overall, −0.053 today). INCA humidity 0 → 0.2 is better (−0.26 %, consistent) | 7–8 days of the storm; medium |
| e. Fresh MET against an old app copy | A 24 h old app beats fresh MET on temperature (−0.10 to −0.13 °C, consistent) and wind (MET is 4.5–5.3 km/h too strong). It loses on humidity tomorrow (+0.66 %) and on rain ≥ 1 mm per 6 h (ETS 0.35 against 0.47–0.54). At 48 h the temperature edge is gone and humidity is worse (+1.04 %, consistent) | 6–7 days; low–medium |

Other findings:
- The IMS hourly gust ties the app's (−0.3 to +0.1 km/h).
- IMS hourly humidity is too dry (bias −5 %).
- Every source was too dry on 6-hour rain totals. The app's blend gave 54–58 %, ICON ~40 %, ECMWF, MET and IMS hourly
  76–88 %.

**Recommended next actions** (recommendations of the re-score; 1 and the INCA wind of 2 were built on 8 Dec 2026, at
the owner's word):
1. **Fallback order: built.** R2 copy ≤ 24 h → MET + IMS → R2 copy 24–48 h → none (`preferCopyMs` in `routes.ts`,
   `proxy.ts`). In the MET fallback the mean wind is the IMS hourly city forecast's where there is one
   (`metnoAdapter.ts`).
2. **INCA wind 0.4 → 0.7: built** (`imsBlend.ts`), not left for the 2 Jan run: it held on the held-out issues in both
   the dry week and the storm. **2 Jan run:**
   - check the INCA wind change on December as a whole;
   - leave the city shares (wind 0.4, temperature 0.3, humidity 0.2) where they are;
   - move INCA temperature 0.3 → 0.5 and INCA humidity 0 → 0.2 only if December as a whole confirms them.
3. **Chance of rain:**
   - keep the fallback showing the IMS chance raw;
   - on the 2 Jan and 2 Feb runs, retest the 50/50 app & IMS chance and the calibration table (it understated
     throughout the storm), aiming at ~20 rain days;
   - if both agree, plan the Worker to serve the nearest IMS city's hourly chance to the main app.
4. **Rain amounts** are a separate item for the rain plan: the app's blend is too dry in heavy rain.

### 3. Know how often each layer answers

- Built with step 1: `proxy.ts` logs one line per failed upstream request, `[fallback] stale|backup|metno|none /v1/<route>`
  (`stale` the Cache API copy, `backup` R2, `metno` MET Norway, `none` the refusal passed through). Every proxied route
  logs; only the forecast has `backup` and `metno`. A 400 is not a fallback and is not logged.
- The owner can read them in the dashboard: Workers & Pages → shamayim-weather → Logs.
- Add the counts to the monthly scorecard note. A KV counter would spend the write budget, so the logs are used
  instead.

### 4. Gate: the paid Open-Meteo plan

**Ask the owner** if either of these happens:
- outages recur, with more than 1 % of `/v1/forecast` answers from `backup`, `metno` or `none` over two weeks;
- the app is to go to a store or carry anything commercial (the free tier forbids it).

**Before asking, check:**
- the current price of Standard;
- whether Standard covers the archive route (`/v1/normals`; the research says the archive needs Professional, and the
  route is cached a year, so it may stay on the free API).

**If the owner says yes:**
- add the key as a Worker secret and send it to `customer-api.open-meteo.com`;
- keep the free API as one more layer.

### 5. Deferred

- **IMS warnings in the app.** `city_portal` carries the official warnings by region, for example the red rain warning
  for 2 Dec. They are useful whatever the source; plan them separately.
- **Self-hosting Open-Meteo, or ECMWF open data:** only if the gate in step 4 says no and the outages continue.

## Open

- IMS `city_portal` is undocumented. If it changes, step 1 loses rain chance and gusts, but MET still answers.
- IMS gust units and the hourly rain chance definition (the chance in the hour, or of at least x mm?) are unconfirmed.
- MET asks clients not to re-request a point more often than its `Expires`. With places from GPS, an outage could bring
  many new points at once. Spread the load by honouring `Expires` and, if needed, rounding fallback coordinates to
  0.05° (about 5 km).
