# Shamayim live accuracy check — 2026-12-18, ~13:00 Israel time (11:00Z)

Method: the app's own pipeline (`src/data/openMeteo/provider.ts` → `mapForecast` → `applyLive` → `applyImsBlend` → `rollForward` → `composeSummary`) run under Node (tsx, with `import.meta.env` rewritten to `process.env`, `VITE_WEATHER_API_BASE=/` → production Worker, `Origin` header added). The places sit on IMS stations (0 km); Shadmot Mehola is 9 km from its nearest station (Sede Eliyyahu). IMS observations come from `/envista/stations/<id>/data/latest` (12:30/12:40 local) and `/data/daily` (extremes since 00:00). IMS forecasts come from `isr_cities.xml` (issued 04:48). Scripts and raw output are in `(session scratch, not kept)`.
The day was dry and partly cloudy, with no rain at any station.

## 1. App vs observed vs IMS forecast

App = hero "now" (Open-Meteo `current` at 13:00 + live anomaly). Observed = IMS latest (12:30–12:40). Max/min observed = 00:00–12:40 extremes. Wind is in km/h, converted from IMS m/s.

| Place (station) | elev m | T app / obs | RH app / obs | wind app / obs | gust app / obs (10-min max) | today max/min app | obs so far max/min | IMS fcst today | tomorrow app | IMS fcst tomorrow |
|---|---|---|---|---|---|---|---|---|---|---|
| Shadmot Mehola (no stn <9 km) | -153 | 18.4 / (18.7 Sede El.) | 52 / (51) | 3.4 / – | 9.4 / – | 19.2 / 8.8 | (18.7 / 6.0) | Bet Shean 17/9 | 17.8/8.3 | 16/8 |
| Sede Eliyyahu (366) | -182 | 18.9 / 18.7 | 54 / 51 | 5.2 / – | 9.4 / – | 19.1 / **7.6** | 18.7 / **6.0** | Bet Shean 17/9 | 17.5/6.6 | 16/8 |
| Haifa Technion (43) | 239 | 15.5 / 15.1 | 50 / 52 | 13.8 / 10.1 | 29.5 / 22.3 | 15.7 / **10.5** | 15.1 / **8.7** | Haifa 16/10 | 15.4/7.8 | 16/10 |
| Tel Aviv coast (178) | 5 | 18.5 / 18.5 | 50 / 46 | 8.6 / 15.8 | 19.4 / 22.7 | 18.3 / 11.1 | 18.7 / 11.2 | 17/9 | 18.6/9.1 | 18/8 |
| Bet Dagan (54) | 34 | 18.3 / 18.3 | 49 / 42 | 8.4 / 10.1 | 21.2 / 19.4 | 18.0 / 8.1 | 18.8 / 8.1 | Lod 17/8 | 18.9/8.2 | 18/8 |
| Jerusalem Givat Ram (22) | 763 | **12.0 / 10.4** (10.8 at 12:40) | 62 / 61 | 18.7 / 18.4 | 36.7 / 31.7 | 12.1 / 5.9 | 10.8 / 6.4 | 12/5 | 11.6/4.9 | 11/5 |
| Beer Sheva BGU (411) | 301 | 15.8 / 16.0 | 59 / 54 | 13.2 / 8.6 | 21.2 / 15.5 | 16.5 / 5.9 | 16.8 / 6.2 | 15/5 | 16.6/5.6 | 16/7 |
| Eilat (508) | 48 | 18.5 / 18.0 | 46 / 40 | 15.7 / – | 28.4 / – | 19.3 / 13.7 | 18.4 / 13.5 | 19/12 | 21.0/12.4 | 21/12 |
| Zefat Har Kenaan (62) | 928 | **10.0 / 8.9** | 61 / 64 | 22.3 / – | 44.3 / – | 10.3 / 4.0 | 9.3 / 4.2 | 10/5 | 10.4/3.9 | 11/5 |
| Merom Golan (10) | 940 | 9.2 / station dead since 14 Dec | 65 / – | 29.9 / – | **64.4** / – | 9.4 / 2.4 | – | Qazrin 13/6 (lower) | 11.1/2.5 | – |
| Ariel (21) | 666 | **12.4 / 11.0** | 57 / 64 | 17.3 / 21.6 | 33.8 / 33.8 | | | | | |
| Jerusalem Centre (23) | 799 | 11.8 / 11.7 | 62 / 60 | 18.7 / 11.2 | 36.7 / 22.0 | | | | | |
| Har Harasha (24) | 767 | 11.3 / 12.1 | 64 / 61 | 17.7 / 17.6 | 38.2 / 30.2 | | | | | |
| Afeq (78) | 16 | 17.0 / 16.7 | 55 / 48 | 14.6 / 12.2 | 26.3 / 20.9 | | | | | |
| Eshhar (205) | 372 | 13.9 / 13.2 | 58 / 52 | 21.3 / 19.4 | 38.2 / 34.9 | | | | | |
| Nevatim (349) | 350 | 15.0 / 15.7 | 62 / 55 | 14.1 / 10.8 | 21.6 / 23.0 | | | | | |
| Gilgal (30) | -253 | **18.7 / 20.1** | 53 / 47 | 11.8 / 3.2 | 18.0 / 7.2 | | | | | |
| Zemah (8) | -200 | 19.5 / 19.3 | 46 / 45 | 12.2 / 9.7 | 20.9 / 20.5 | | | | | |

Summary (16 stations with data):
- **Temperature now:** mean absolute error 0.6 °C, bias +0.2 °C. Errors above 1 °C: Jerusalem Givat Ram +1.2…+1.6, Ariel +1.4, Zefat +1.1 (all warm, all in the mountains), Gilgal −1.4.
- **Humidity now:** bias about +3 points. In the lowlands it is +5…+7 (Bet Dagan, Afeq, Nevatim, Gilgal, Eilat, Beer Sheva). The app's air reads damper than measured.
- **Mean wind:** the app is mostly too strong at sheltered stations: Gilgal 11.8 vs 3.2, Jerusalem Centre 18.7 vs 11.2, Beer Sheva 13.2 vs 8.6. Tel Aviv is the opposite, 8.6 vs 15.8.
- **Today's max:** within ±1 °C of observed and of IMS everywhere, and often better than IMS (Tel Aviv: IMS 17, observed 18.7, app 18.3).
- **Today's min:** too warm by 1.6–1.8 °C at Sede Eliyyahu and Haifa Technion. Elsewhere it is within 0.5 °C.
- **Tomorrow vs IMS:** within 1 °C, except Haifa Technion's min (7.8 vs IMS Haifa 10; the station is 239 m up) and Sede Eliyyahu vs Bet Shean (min 6.6 vs 8).
- **Sunrise/sunset** (Open-Meteo, shown) match the NOAA algorithm within 1 minute at all 8 places. Offset is +2 h (`utc_offset_seconds` 7200).
- **Freshness:** `/v1/forecast` HIT with `X-Fetched-At` 6.5 min old. `/v1/live` observedAt about 70 min old (hourly cron, IMS lag). `/v1/ims` city issued 11:26 and INCA 11:34. `/v1/air-quality` HIT. `/v1/sky-now` slot 10:45Z. All are fresh.
- **Blend flags:** IMS blend applied at 9 of 10 places (not at Shadmot, which has no IMS point within 12 km, or Merom Golan). Live correction applied at 9 of 10 (not at Eilat, see B2).

## 2. Discrepancies and bugs

### Observed in production

**B1. The hero "now" skips every correction the hours get.**
- Observed: Sede Eliyyahu now shows 18.9 °C / 5.2 / 9.4 km/h, but its 13:00 hour row shows 18.7 / 7.0 / 14.1. Beer Sheva now shows wind 13.2, its hour row 8.3 (observed 8.6). Jerusalem Centre now shows wind 18.7, its hour row 12.3 (observed 11.2).
- Code: `src/data/openMeteo/mapCurrent.ts:30-50` takes the raw ICON `current.*` values: temperature, apparent temperature, gusts, humidity. It applies no ECMWF blend, no national bias (`hourlyTemperatureAdd`), no `correctGust`, no `correctHumidity`, and no IMS blend (`applyImsBlend` only touches hours/days, `provider.ts:79-82`). Only `applyLive` reaches `current` (`correction/live.ts:42-44`).
- Effect: the first hour on screen is the least-corrected number in the app, and it jumps at the next hour when `rollForward` (`src/domain/now.ts:23`) switches to the corrected row.
- A second mismatch: the live anomaly is measured against the 0.8/0.2 blend minus each station's usual error (`worker/src/live.ts`), then added to raw ICON.

**B2. Eilat gets no live correction and no ground gauge: the station changed ID.**
- IMS retired station 64 (`ELAT_20261208`, last record 13 Dec). Its successor is **508 `ELAT`**, which reports live data, although its monitors are flagged inactive in `/stations`.
- `worker/src/stations.ts` (live) and `worker/src/ground.ts:60` (`RAIN_STATIONS`) still list 64 and not 508.
- Production: `/v1/live?29.5541,34.9491` returns `anomaly:null`; `/v1/ground` returns `{"stations":[]}`; logs show `[ground]` rejections at Eilat. Rain-now at Eilat falls back to the model's humidity.
- (`/v1/rainfall` does find "אילת", so that route reads the network differently.)

**B3. Dead gauges take `/v1/ground` slots (`MAX_STATIONS = 2`).**
- These `RAIN_STATIONS` entries have no recent data:
  - 504 MIZPE MIDRAG (last record Feb 2026)
  - 59 BEER SHEVA_20250506 (Jun 2025)
  - 35 PARAN (2011)
  - 265 MIZPE RAMON 20120927 (2012)
  - 348 DAFNA 20191106 (2019)
  - 64 ELAT (13 Dec)
  - 10 MEROM GOLAN (14 Dec, temporarily dead)
  - 36 YOTVATA (15 Dec, temporarily dead)
- 504 throws for every request near Shani/Yatir: 15 of the 20 `[ground]` warnings in 7 days are at 31.3919,35.1135. Beer Sheva gets only 1 gauge because 59 takes a slot.
- `groundFor` (`ground.ts:222-230`) takes the nearest 2 before it knows whether they answer. Better: pick the nearest 2 that answered recently.
- Logging bug: `console.warn('[ground]', f.reason)` (`ground.ts:227`) is stored as the stack only; the message (`IMS station N: <status>`) is lost in Workers Logs.

**B4. The live anomaly can push mountain stations the wrong way.**
- Jerusalem Givat Ram: the app shows 12.0 vs 10.4–10.8 observed. Zefat: 10.0 vs 8.9.
- My recomputation at 09:50Z, using fresh Open-Meteo: Givat Ram's own anomaly is about +0.5 (forecast warm) and Zefat's about +0.5. `/v1/live` returns −0.63 and −0.89 (neighbours say the forecast is cold), so the app adds about +0.5…+0.7 °C where it should subtract about 0.4.
- Cause: with a Gaussian σ = 20 km and no height term (`worker/src/live.ts` `liveFor`), the station on the spot weighs 1 out of about 6–9 total. Jerusalem's sum includes lowland and Shephelah stations; Zefat's includes Hula Valley stations (Ayyelet HaShahar, Ammiad).
- Suspected, since the Worker's own run may hold an older model run: weight by height difference, as `imsBlend.placeFactor` does, or give near stations much more weight.

**B5. "מרגיש כמו" shows at most places on a mild sunny noon.**
- Feels-like values: Jerusalem 12 → "8°", Zefat 10 → "5°", Haifa 15.5 → "12°", Beer Sheva 16 → "13°", Eilat 18.5 → "15°", Merom Golan 9 → "3°".
- It is Open-Meteo's `apparent_temperature` (Steadman shade formula, about −4 °C built in), uncorrected (`mapCurrent.ts:33`), shown when |Δ| ≥ 3 (`Hero.tsx:17`, `thresholds.ts:21`).
- Suspected misleading in December sun. `rollForward` also sets `feelsLike = row.temperature`, so the line vanishes after the hour rolls (`now.ts:38`).

**B6. Dev warning fires for every non-Jordan-Valley place.** `mapForecast.ts:27-29` logs "unexpected elevation … for a Jordan Valley point" for every other place (seen for 8 of 10). Harmless but noisy, and it would end up in any console-based telemetry.

**B7. `/v1/normals` returns 504 after 10 s on a cache miss.**
- 21 `[fallback] none /v1/normals` in 7 days, plus 502/504 error events, including my 7 new places today.
- A first visit to a new place gets no "relative to normal" clause. The retry later succeeds; the answer is then cached for a year.

### Production log findings (Workers Logs, last 7 days)

- **No `/v1/forecast` fallbacks** (no `[fallback] stale|backup|metno` at all).
- **The `:25` cron hit `exceededCpu` 14 times (11–16 Dec).** Up to 5 `[live]`/`[ims]` hourly runs a day were missed (e.g. 19 of 24 on 14 Dec). There has been none since 16 Dec 12:25Z, and 17 Dec had 24/24 runs.
- **Cabri "Invalid redirect value"**: 17 warnings, 06:37–07:37Z today, all on version dbd1dee5. This is fixed by commit 00e8632 (`redirect:'manual'`) and has not recurred on the current version.
- **`[live]` region fetch failures** (14 Dec 04:25Z, 9 regions at once; 14 Dec 23:25Z): a transient IMS outage. Station count per run is 79–82 of 84.
- `[ims] 185 points` every hour; `[radar-archive]` and `[ims-radar]` have no failures.

## 3. Not checked
- The rain-now verdict and radar path (RainViewer). Every station was dry today, so there was nothing to test.
- Rain probability and amounts: dry day, so not checked.
- Merom Golan: its station has been dead since 14 Dec, so the 64 km/h gust shown there could not be verified.
