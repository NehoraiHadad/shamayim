# Forecast verification – observation side (IMS stations)

Goal of the study: measure how the forecasts Shamayim shows (Open-Meteo
`icon_seamless` / `ecmwf_ifs025`) err against real station measurements across
Israel – by place, hour of day, season and lead time – so they can be corrected.
This folder holds the observation half: 10-minute data from the Israel
Meteorological Service (IMS) API, reduced to hourly UTC tables.

Everything under `data/` is git-ignored (raw cache ≈ 1.5 GB, processed ≈ 0.1 GB).

## Requirements

Python ≥ 3.11 with `requests`, `pandas`, `numpy`; `pyarrow` optional (without it the
tables are written as `.csv.gz` instead of `.parquet`). An IMS API token
(free, request from IMS) in the `IMS_TOKEN` environment variable – never put it in a file.

## 1. Download – `ims_fetch.py`

```sh
export IMS_TOKEN=...            # your token
python3 ims_fetch.py            # everything; safe to interrupt and rerun
python3 ims_fetch.py --stations 22 178 64     # just a few stations
python3 ims_fetch.py --refresh-current        # re-download the running year
```

* One request per station × channel × calendar year, cached as
  `data/raw/ims/<stationId>/<channel>_<year>.json.gz` (raw API response, gzipped;
  `<channel>_<year>.empty` marks "no data"). Finished pieces are skipped on reruns,
  files are written atomically. The current year is cached like any other –
  use `--refresh-current` to extend it later.
* Channels: `TD`, `TDmax`, `TDmin` from 2016; `RH`, `WS`, `WSmax`, `WD`, `Rain`,
  `Grad` from 2022. `*_1m` one-minute rain gauges are skipped.
* Politeness: ≤ 4 concurrent requests, 120 s timeout, exponential backoff, a 429
  pauses all workers (and aborts after 6 in a row).
* The API serves ~1 MB/s of uncompressed JSON (a station-channel-year is ~7.5 MB),
  so the full download takes roughly 10 hours. Order: TD first, then the 2022+
  channels, then pre-2022 TDmax/TDmin – an interrupted run is still useful.

## 2. Hourly tables – `ims_hourly.py`

```sh
python3 ims_hourly.py           # needs no token; ~ a few minutes
```

Writes

| file | content |
| --- | --- |
| `data/processed/ims_hourly/<stationId>.parquet` | hourly table per station |
| `data/processed/ims_hourly.parquet` | all stations combined |
| `data/processed/ims_qa.csv` | QA counts per station × channel |
| `stations.csv` (committed) | id, name, lat, lon, active, first/last TD date, % TD coverage per year |

Hourly columns (row = hour `H`, UTC; aggregates cover the hour *ending* at `H`,
records `H-1:10 … H:00`, like Open-Meteo's precipitation/radiation/gusts):

| column | definition | Open-Meteo counterpart |
| --- | --- | --- |
| `time`, `station_id` | hour (UTC), IMS station id | |
| `td` | TD at `H:00`, °C | `temperature_2m` |
| `td_max`, `td_min` | max of TDmax / min of TDmin over the hour | |
| `rh` | RH at `H:00`, % | `relative_humidity_2m` |
| `ws` | mean WS over the hour, m/s | |
| `ws_at_hour` | WS record at `H:00` (10-min mean), m/s | `wind_speed_10m` (mind the units) |
| `ws_gust` | max WSmax over the hour, m/s | `wind_gusts_10m` |
| `wd` | WD at `H:00`, ° | `wind_direction_10m` |
| `rain` | sum of Rain over the hour, mm | `precipitation` |
| `grad` | mean global radiation over the hour, W/m² | `shortwave_radiation` |

QA applied to the 10-minute records before aggregating (counts in `ims_qa.csv`):
`valid=false` dropped; out-of-range dropped (TD −15…52 °C, RH 0–100 %, WS 0–60,
WSmax 0–90 m/s, WD 0–360°, Rain 0–60 mm/10 min, Grad −20…1500 W/m², negatives
clipped to 0); stuck sensors dropped (same value for > 6 h on TD/TDmax/TDmin, RH
below 95 %, wind above 0.2 m/s). Hourly aggregates need ≥ 4 of 6 values, else NaN.

## IMS API notes

* Base `https://api.ims.gov.il/v1/envista`, header `Authorization: ApiToken <token>`.
* **Timestamps are Israel standard time (UTC+2) all year.** The API appends
  `+03:00` during civil DST, but the wall clock never jumps (no gap at the DST
  switch; solar noon stays ≈ 11:45). `ims_hourly.py` ignores the offset and
  subtracts 2 h. Trusting the offset would shift every summer observation by 1 h.
* A timestamp labels the end of its 10-minute interval.
* `to=` is exclusive (`from=2023/01/01&to=2024/01/01` is exactly the year 2023).
* Channel ids differ per station; map by monitor name. No gzip transfer encoding.
* HTTP 204 = no data in the range.
* `/stations` keeps retired stations listed `active`: check each one's
  `data/latest`. On 8 Dec 2026 IMS renumbered Eilat 64 → 508 (same site,
  0.3 km; 64 renamed `ELAT_20261208`, last record 13 Dec) and listed 508's
  monitors inactive although it reports. `build_live_tables.py` gives 508 the
  usual-error table of 64 (`SUCCESSOR`). Other retired ids still listed active
  (18 Dec 2026): 35, 59, 265, 348 (renamed with a date) and 504 (silent since
  Feb 2026).

## Live correction weighting – `live_weighting.py`

How `/v1/live` weighs the stations' current anomalies (worker/src/live.ts).
Same set-up as `live_lapse.py` (day-ahead blend, own season × hour table from
the training years, error after the national table, test from Nov 2025), scored
at a place without a station (`loso`) and at a place on one (`own`, the station
in the mean). Gain in mean absolute error, with the app's decay:

| Weights | no station, now / +1 h | on a station, now / +1 h |
|---|---|---|
| Gaussian σ 20 km (until Dec 2026) | −10.3 / −8.0 % | −16.6 / −12.1 % |
| + a station within 3 km ×10 | −10.6 / −8.3 % | −27.7 / −18.1 % |
| + height taper 100–300 m, floor 0.1 | −12.5 / −9.8 % | −30.0 / −19.1 % |

The taper alone helps mountain places most (no station: −9.4 → −12.6 %).
Results in `results/live_weighting.json`.

## Region corrections – `build_correction_region.py`

Errors whose sign changes with the kind of place, so the national tables
cannot fix them (src/domain/correction/region.ts, `regionTables.ts`; full
tables in `results/region_correction.md`). Held-out year, leave-one-station-out,
95 % bootstrap over days:

| Correction | Where | Before → after | Interval |
|---|---|---|---|
| Daily low, region × season × calm clear night | villages and open country in the Arava, coastal plain, Golan, Jordan Valley and Negev | 1.92 → 1.41 °C a day ahead | −0.55 … −0.47 |
| Same, calm nights: slope on the night's humidity | the same but the Jordan Valley; shown for nights under 50 % | 1.50 → 1.27 °C a day ahead | −0.28 … −0.17 |
| Same, December 2026 forecast log (after the archive ends; no cloud in the log, so the non-calm cell) | 10 rural stations | 1.82 → 1.22 °C | −0.77 … −0.41 |
| Hourly temperature, season × hour | towns above 450 m (Jerusalem, Zefat, Ariel, Maale Adummim, the Carmel; 6 stations) | 1.12 → 0.96 °C a day ahead | −0.17 … −0.15 |
| Daily low, lead × calm clear night | the same towns | 1.19 → 0.90 °C a day ahead | −0.32 … −0.25 |
| Mean wind, `a + b × blend` per lead and hour | Dead Sea shore below 100 m | 6.54 → 4.87 km/h a day ahead (bias −5.4 → +0.1) | −1.76 … −1.59 |

The low is fitted on, and applied to, places that are not towns: inside towns
the blend's low is already right or cold (Beer Sheva, Tiberias, Arad, the city
ports), and the correction made them 0.3–1.4 °C worse. A place whose kind is
not known (no settlement type or population) keeps the low as it was. Regions
were chosen on a validation year (2025-01..10, fitted on 2024); the
Lowlands, mountains and Dead Sea did not improve.

Mountain towns stand on hilltops above the cold air: the national table leaves
their nights ~1 °C cold and their afternoons ~0.4 °C warm. A table for their
daily high also gained on the archive (1.03 → 0.97) but lost on the December
2026 log under the IMS blend (1.13 → 1.22), so it is not shipped. The same
fit for other towns, and a station's own table given to its neighbours, made
places worse (docs/audits/forecast-2026-12-25.md).

Mean wind elsewhere is left alone. A region × hour-band table cut the error on
average (4.34 → 4.13 km/h) but made 16 stations worse by more than 0.3 km/h,
Jerusalem's among them (Givat Ram 3.7 → 4.7, Maale Adummim 3.6 → 5.6): it lifts
exposed hilltop and port masts, and towns are sheltered. Terrain position
(TPI, height above the surroundings) did not tell them apart either (scaling
the wind by it: +0.06 … +0.10 km/h worse).

Checked in the same round (December 2026) and not changed:

- Humidity: a region × season × hour table gains 0.02 points (5.99 → 5.97
  today, 7.00 → 6.98 a day ahead); a table by forecast humidity is worse
  (+0.03). Regional mean errors are small (−1.8 … +2.6) beside the error itself
  (6–7); the damp lowlands of the 18 Dec live check were one dry spell.
- Gusts a day ahead: +0.73 km/h in the December log but −1.08 in November, so a
  weather regime, not a table error. Re-fit lead 1 from the forecast log (which,
  unlike the archive, keeps ECMWF's day-ahead gusts) after a full season.
- Confidence: the two models' spread of the daily high already sorts the error
  (a day ahead, bias removed: high 0.97, medium 1.24, low 1.81 °C). Open-Meteo
  keeps no past ensemble runs to score its spread against, so an ensemble
  measure would first have to be logged for a season.

## Cloud cover verification

On 24 November 2026 at 17:00 and 18:00 Israel time, Meteosat's cloud mask showed
0% around Shadmot Mehola. The corresponding Open-Meteo archive values were 47%
and 46% from ICON-EU, entirely low cloud, and 0% at both hours from ECMWF IFS.
ICON Global gave 6% and 11%. The app's old 60% ICON blend yielded 28.2% and
27.6%, while the hourly strip took the partly cloudy code from ICON. The
current snapshot in a multi-model response came from the first model, so it
also exposed the full ICON cloud estimate before satellite adjustment.

Run the seasonal comparison from this directory with Python and Pillow.

```sh
python3 verify_cloud.py 2026-01 2026-04 2026-07 2026-10 2026-11 --through 2026-11-25
```

The script samples seven places at 08:00, 11:00 and 18:00 UTC every fourth day
starting on the second day of each month. It compares cloudy pixel share in
the central 30 km of the MSG cloud mask with Open-Meteo's Previous Runs series
at the same valid UTC hour. The CSV records one row per place, valid hour and
lead with both forecasts available. Three requested satellite frames were
missing, and model coverage varies with lead.

| Previous Runs lead | Paired place-hours | Mean absolute error with 60% ICON | Mean absolute error with 40% ICON |
|---:|---:|---:|---:|
| Latest run for each hour | 777 | 16.7 pp | 15.8 pp |
| 24 h | 777 | 19.9 pp | 18.8 pp |
| 48 h | 714 | 21.2 pp | 19.8 pp |
| 72 h | 735 | 22.0 pp | 21.2 pp |
| 96 h | 756 | 23.5 pp | 22.3 pp |

At 120 and 144 hours the previous weighting was already 40% ICON. At 24 hours
the new weight reduced false cloud classifications from 149 to 118 and
increased missed clouds from 31 to 38 at a 30% cover threshold. November on its
own shows a 24-hour mean absolute error of 22.1 → 19.2 pp. January takes a
small loss at 24 hours, from 24.6 to 24.9 pp.

The satellite measures area cover from above. A person sees a different
footprint, and the mask is sensitive to low sun, cold land and fog. The
comparison measures total cloud agreement and provides limited information on
each cloud layer. The 40% ICON weight applies to the layers as well so they
use the same model mix as the total. This comparison provides no calibration
for precipitation or other forecast variables. The scene uses the layers for
mist, light and the visibility of the moon, so those effects use the revised
inputs as well.

[Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) ·
[EUMETSAT EUMETView](https://view.eumetsat.int/)

### Shadmot Mehola case and short-range verification

The model runs initialized at 06:00 UTC on 24 November 2026 already disagreed
for 17:00 Israel time. Cloud totals in the Single Runs API were identical
with Open-Meteo's default elevation and with `elevation=nan`, which exposes
the models' own grid elevations.

| Model | Native grid point | Native elevation | Low cloud at 17:00 | RH at 925 hPa |
|---|---|---:|---:|---:|
| ICON-EU | 32.375°N, 35.5625°E | −223 m | 53% | 74% |
| ICON Global | 32.375°N, 35.5000°E | −59 m | 0% | 59% |
| ECMWF IFS | 32.250°N, 35.5000°E | −99 m | 0% | 72% |

The difference is present in ICON-EU's low-cloud output before the app
renders it. The models represent the valley with different cells and
elevations. The archived humidity values at these pressure levels do not
identify the internal cloud-formation process that produced the difference.

A short-range forecast can estimate that the recent observed cover will
persist and blend that estimate with the existing correction to the weather
model. Shamayim now does this inside Israel when it has three consecutive
Meteosat masks. Agreement between the masks strengthens the estimate. Fast
changes in the model and large model-mask discrepancies in low light weaken
it. The same correction limit still applies. The extra weight vanishes
105 minutes after the newest image. A preliminary experiment advecting
the masks by the measured translation of nearby cloud did not consistently
improve on the existing method over 45–75 minutes.

Run `python3 research/verification/verify_cloud_nowcast.py` from the repo
root. The script compares both versions of the app's correction against
later Meteosat masks. It uses the 00:00 UTC archived model runs and three
satellite frames at or before each reference time. At the typical 15-minute
publication lag, a target 60 minutes after the last photo is approximately
45 minutes ahead of the app. The archive supplies hourly model fields for
interpolation. The app can also use the provider's quarter-hour current
reading.

| Lead from the latest image | Place-times on eight held-out dates | Model MAE | Previous correction MAE | New correction MAE |
|---:|---:|---:|---:|---:|
| 30 min | 168 | 16.00 pp | 5.08 pp | 4.53 pp |
| 45 min | 168 | 15.48 pp | 6.90 pp | 5.89 pp |
| 60 min | 168 | 15.87 pp | 9.21 pp | 7.92 pp |
| 75 min | 168 | 15.94 pp | 10.57 pp | 9.36 pp |
| 90 min | 168 | 15.87 pp | 11.47 pp | 10.95 pp |

At 60 minutes with a 30% cover threshold, false cloud classifications
fell from 10 to 8, while missed clouds went from 5 to 6. The dates span
June to November and the seven places listed in the script. Adjacent
places and hours share weather and satellite frames. The results measure
agreement with the cloud mask over 30 km and leave errors common to the
satellite algorithm unresolved. For the 16:30 frame in the Shadmot Mehola
case, the 17:30 forecast goes from 2.86% to 0.93% cover. The 17:30 mask
shows 0% at the same sampling scale.

[Open-Meteo Single Runs](https://open-meteo.com/en/docs/single-runs-api) ·
[Reproducible replay](verify_cloud_nowcast.py)

### Observed cloud map by direction

The app spreads one number over the sky: the cover of the middle 30 km of
the newest Meteosat mask, held and blended with the model. This replay asks
whether the mask itself, kept as a map by direction and distance and
optionally moved by measured motion, places the cloud better 15–120 minutes
later.

At a reference time T the method may use only slots published by T. The
newest slot is T−30 min (15 min lag plus the scan); T−15 min was also run.
The targets are the masks at T, T+15, T+30, T+60, T+90 and T+120 min.
Reference times are 08, 10, 12 and 14 Israel time (day) and 21 and 01
(night), scored separately. The places are the seven of
`verify_cloud_nowcast.py`, Shadmot Mehola included. Development dates are
that script's development dates, 6, 14 and 22 November 2026, and seven
winter days; holdout dates are its holdout dates, 10, 18 and 24 November,
29 November 2026 and seven other winter days. The winter days, December
2025 to March 2026, had 40–90% cover over the Israel box at 10:00 UTC
(`pick-days`). Development has 1,344 place-time-lag cases on 16 dates and
holdout 1,582 on 19 dates, each scored at six leads.

The map is read from a 160 km box around the place on the 2,500 m
Web-Mercator grid (about 2.1 km of ground over Israel), as the app's Worker
would read it. Where a moved map needs cloud from outside the box, the
uniform cover fills in. Predictors:

* **uniform**: the middle 30 km cover of the newest slot, the same in every
  direction. This is the app's number without the model; the Open-Meteo
  archive could not be read for this replay (daily quota), so the model and
  the model wind were not scored.
* **still**: the newest mask as it is.
* **mask**: moved by `motionBetween` (`src/domain/rainNowcast.ts`, overlap
  of cloud pixels) between the slots 30 minutes apart.
* **agree**: moved by the shift that makes the most pixels agree, cloud and
  clear alike, between the same two slots; ×0.75 is the same motion at
  three quarters of its speed.
* **layers**: each layer (cloud-top height from `msg_fes:cth` below 2.5 km,
  2.5–6 km, above 6 km) moved by its own agreement motion.
* **IR**: moved by the cross-correlation of the cold part of two MTG
  10.5 µm frames (`mtg_fd:ir105_hrfi`, 1.25 km grid) 30 minutes apart.
* **blend**: the map weighted against the uniform cover by lead.

Scores: the mean absolute error of the cover in 8 compass sectors × 3 rings
(0–10, 10–30, 30–60 km); the error of the cover seen from the place, with
each ring weighted by its solid angle for a cloud layer at 2 km (0–10 km
83%, 10–30 km 13%, 30–60 km 3%); and pixel detection within 30 km. "Mixed
skies" are cases where the newest map was neither all clear nor all cloudy
within 60 km.

Holdout, day, newest slot T−30, mixed skies (285 cases per lead), sector
MAE in percentage points:

| Lead from T | Uniform | Still | mask | agree | agree ×0.75 | layers | IR | IR ×0.75 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| +0 min | 24.0 | 16.8 | 16.2 | 15.7 | 15.7 | 17.6 | 15.2 | 15.2 |
| +15 min | 25.6 | 20.4 | 19.5 | 18.4 | 18.2 | 20.3 | 18.5 | 18.1 |
| +30 min | 26.8 | 22.7 | 22.0 | 20.3 | 20.7 | 23.4 | 21.1 | 20.5 |
| +60 min | 28.2 | 25.6 | 25.1 | 23.6 | 23.5 | 26.1 | 24.7 | 24.3 |
| +90 min | 28.9 | 26.4 | 26.3 | 25.7 | 25.3 | 27.2 | 26.8 | 26.1 |
| +120 min | 29.5 | 27.7 | 27.7 | 26.6 | 26.6 | 28.3 | 28.5 | 27.7 |

The same cases, error of the dome-weighted cover:

| Lead from T | Uniform | Still | mask | agree | agree ×0.75 | layers | IR | IR ×0.75 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| +0 min | 17.6 | 17.5 | 17.0 | 15.3 | 15.5 | 15.6 | 13.5 | 14.1 |
| +15 min | 20.2 | 20.5 | 19.2 | 16.5 | 16.9 | 17.1 | 16.6 | 16.5 |
| +30 min | 23.0 | 22.6 | 21.6 | 18.1 | 19.3 | 22.0 | 19.6 | 18.7 |
| +60 min | 24.1 | 24.3 | 23.3 | 20.8 | 20.5 | 23.4 | 22.7 | 22.3 |
| +90 min | 25.4 | 25.5 | 25.1 | 24.0 | 22.9 | 24.4 | 25.5 | 24.3 |
| +120 min | 26.3 | 26.3 | 26.6 | 23.5 | 23.9 | 25.8 | 26.7 | 25.5 |

Within 30 km at +30 min, the uniform cover found 68% of the cloudy pixels
with 29% false alarms; the still map 72% and 29%; agreement motion 77% and
27%. Over all day cases, mixed or not (528–532 per lead), the sector MAE
at +30 min is 16.2 uniform, 14.0 still, 12.8 agree and 12.8 IR ×0.75. With
the newest slot at T−15 the order is the same and the map errors are 2–6
points lower at +0 to +30 min (mixed skies, still map: 11.0 at +0 and 19.5
at +30).

Holdout, night, newest slot T−30, mixed skies (92 cases per lead), sector
MAE / dome MAE in percentage points:

| Lead from T | Uniform | Still | mask | agree | agree ×0.75 | layers | IR ×0.75 | Still, blended |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| +0 min | 21.6 / 14.4 | 15.6 / 14.6 | 15.7 / 14.9 | 15.2 / 15.0 | 14.8 / 14.2 | 17.6 / 17.0 | 15.0 / 13.3 | 15.6 / 14.6 |
| +30 min | 23.3 / 18.8 | 20.1 / 19.7 | 20.0 / 19.9 | 18.8 / 18.1 | 20.2 / 21.4 | 20.9 / 17.5 | 20.5 / 20.4 | 20.1 / 19.7 |
| +60 min | 23.9 / 19.7 | 21.0 / 20.4 | 21.3 / 21.5 | 21.8 / 21.5 | 21.3 / 19.6 | 23.3 / 20.2 | 22.7 / 18.8 | 20.9 / 20.3 |
| +120 min | 23.3 / 19.7 | 21.6 / 19.7 | 22.5 / 21.2 | 22.9 / 20.8 | 22.5 / 20.2 | 23.3 / 20.1 | 24.2 / 21.1 | 21.3 / 19.7 |

Fitted on development only:

* The motion source and speed factor. By sector MAE over all leads (day,
  mixed skies) IR ×0.75 (22.19), IR ×0.5 (22.19) and agreement ×0.5
  (22.21) tied, ahead of agreement ×0.75 (22.44) and still (23.41).
  `motionBetween` (23.19) and the 15-minute pairs (23.34–23.38) were barely
  better than still. Per-layer motion was worse than still (24.79). At
  night, still and the 15-minute pairs led (22.00–22.20); every moved map
  was worse.
* The map weight against the uniform cover, per lead (day, IR ×0.75):
  1.00, 1.00, 1.00, 0.95, 0.90, 0.85 at +0 … +120 min. For the still map
  by day: 1.00, 0.90, 0.90, 0.80, 0.75, 0.65; at night 0.95, 0.90, 0.95,
  0.90, 0.80, 0.85. As a straight line on the age of the newest slot, the
  moved map keeps full weight until 105 minutes and would reach zero at
  360 minutes (0.82 at 150 minutes, the end of the data). The still map by
  day: full weight until 30 minutes, 0.64 at 150 minutes; at night until
  75 minutes, 0.74 at 150 minutes. On holdout the blend changed the sector
  MAE by at most 0.4 points.

Findings:

* The map places cloud much better than one number. By day the sector
  error falls by a third at +0 and, with motion, by about 3 points at
  +120 min. The dome-weighted cover of the still map is no better than the
  uniform cover, because the 0–10 km ring dominates it and that ring is
  close to the middle 30 km.
* `motionBetween` on the mask measures almost no motion: its median speed
  is 0 km/h. The pixel overlap is largest when large, slowly changing decks
  stay in place, so the cloud that moves does not decide the shift. This
  agrees with the earlier experiment on the 30 km cover.
* Motion that matches cloud and clear alike moves the map at a median
  39 km/h; IR gives 44 km/h. By day on holdout, agreement motion beat the
  still map at every lead, by 1–2 points of sector MAE and 3.5–4.5 points
  of the dome cover at +15 to +60 min. IR beat it through +60 min and was
  worse after that; at 0.75 of its speed it tied the still map at
  +120 min. Agreement motion needs no extra product.
* Per-layer motion from cloud-top height did not help. The layer masks
  change between slots as tops cross the 2.5 and 6 km limits, and the
  layer motions (median 66–89 km/h) are mostly noise.
* At night motion did not help after +30 min. In low sun (sun under 14° at
  the target, 137 holdout day cases over all leads) the moved maps were
  worse than the still one: sector MAE 16.0 agreement ×0.75, 15.5 still,
  18.0 uniform. Cold ground taken for cloud stays in place and pulls
  against the shift.

Recommended: keep the map by direction. By day, move it with the agreement
motion of the mask at 0.75 of the measured speed; IR is not required. At
night and in low sun, hold the map still. Against the uniform cover, give
the moved map full weight until the newest slot is 105 minutes old, then
fade linearly to reach zero at 360 minutes; the still map at night from 75
minutes on the same kind of line. These fade toward the uniform cover,
which is the only fallback this replay could score. The fade toward the
models' own map (plan B2) still has to be fitted once the model archive can
be read.

For Shadmot Mehola on 29 November 2026, from the 14:30 UTC slot to the
15:00 UTC mask, the IR motion was 35 km/h east and 6 km/h north, and the
agreement motion 4 km/h east. In the 10–30 km ring:

| Source | N | NE | E | SE | S | SW | W | NW | Sector MAE |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Mask 15:00 | 100 | 100 | 97 | 31 | 33 | 92 | 86 | 100 | |
| Uniform | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 32 | 47.8 |
| Still | 100 | 59 | 38 | 29 | 0 | 29 | 29 | 87 | 33.6 |
| Agreement motion | 100 | 66 | 26 | 23 | 0 | 40 | 37 | 86 | 32.6 |
| IR motion | 92 | 91 | 15 | 0 | 33 | 99 | 94 | 92 | 19.4 |

The band arrived from the west faster than the agreement motion measured.
Over the 0–10 km ring IR moved it too far (61.0 against 35.5 still); in the
30–60 km ring IR was best (8.0 against 15.4). From the 14:15 slot, 45
minutes ahead, the dome-weighted cover was 14% uniform, 7% still and 56%
with IR motion, against 63% seen; the IR map put the overhead cloud in the
wrong sectors (0–10 km sector MAE 66.9 against 61.5 still).

Caveats: the score is agreement with the same cloud mask, so errors of the
mask itself (fog and low cloud missed at night, cold ground taken for cloud
in low sun) are not measured. Adjacent places share weather and frames, and
the dates are few: about 290 mixed-sky day cases per lead. The 2.1 km grid
differs slightly from the Worker's 2.5 km nearest-pixel sampling. The model,
the model wind as a motion source and the hand-over to the models' map were
not scored.

Run `python3 research/verification/verify_sky_map.py fetch` and then
`score` from the repo root (about 3,900 frames, roughly 1–1.5 hours at two
requests at a time; scoring about 10 minutes). `example` writes the
Shadmot Mehola tables. Cases go to `data/sky_map/sky_map_cases.csv`, the
tables to `data/sky_map/sky_map_summary.md`.

[Reproducible replay](verify_sky_map.py) · [EUMETView](https://view.eumetsat.int/)

### Source of the low-cloud forecast at Shadmot Mehola

The app requests `icon_seamless` and `ecmwf_ifs025` through Open-Meteo.
For the 24 November 2026 case at 15:00 UTC (17:00 Israel time), the
archived Open-Meteo response for the 06:00 UTC ICON-EU run gives 53% low
cloud. The corresponding original DWD grid file gives 53.016% `CLCL`
at 32.375°N, 35.5625°E, the same total `CLCT`, and zero `CLCM` and
`CLCH`. The four closest grid points give 21–53% low cloud and the 24
grid centers in an approximately 30 km square around the site average
33%. The Meteosat mask gives 0% in that area. The 12:00 UTC run for the
same valid time gives 55.5% low cloud at the same grid point and 41%
over the square. Both runs already contained the cloud in DWD's output.
[06:00 run GRIB](https://data.source.coop/dynamical/dwd-icon-grib/icon-eu/regular-lat-lon/2026-11-24T06/clcl/icon-eu_europe_regular-lat-lon_single-level_2026112406_009_CLCL.grib2.bz2) ·
[12:00 run GRIB](https://data.source.coop/dynamical/dwd-icon-grib/icon-eu/regular-lat-lon/2026-11-24T12/clcl/icon-eu_europe_regular-lat-lon_single-level_2026112412_003_CLCL.grib2.bz2) ·
[Archive provenance](https://source.coop/dynamical/dwd-icon-grib)

In both runs, model level 63, between 1,018 and 1,214 m above sea level,
accounts for the strongest cloud signal in the 29 lowest model levels.
The table uses the published level fraction `CLC`, the prognostic fields
`QC` and `QI`, and relative humidity over liquid water computed from
`QV`, `T` and `P` at that grid point.

| Run initialized (UTC) | Lead | Level 63 `CLC` | Relative humidity | `QC` / `QI` |
|---|---:|---:|---:|---:|
| 06:00 | 9 h | 56.77% | 93.0% | 0 / 0 kg/kg |
| 12:00 | 3 h | 58.77% | 94.3% | 0 / 0 kg/kg |

DWD's diagnostic scheme can assign cloud to part of a model cell based
on estimated variability within it. The diagnostic liquid and ice
can differ from the prognostic grid-scale `QC` and `QI`. This explains
how the model can report substantial cloud in a layer with zero
prognostic condensate. The archived fields identify the layer and the
diagnosed cover. An observed humidity profile near the site or further
model diagnostics would be needed to distinguish an overly humid
forecast layer from an error in the cloud parameterization.
[06:00 level 63 GRIB](https://data.source.coop/dynamical/dwd-icon-grib/icon-eu/regular-lat-lon/2026-11-24T06/clc/icon-eu_europe_regular-lat-lon_model-level_2026112406_009_63_CLC.grib2.bz2) ·
[12:00 level 63 GRIB](https://data.source.coop/dynamical/dwd-icon-grib/icon-eu/regular-lat-lon/2026-11-24T12/clc/icon-eu_europe_regular-lat-lon_model-level_2026112412_003_63_CLC.grib2.bz2) ·
[DWD ICON tutorial §3.8.7](https://www.dwd.de/EN/ourservices/nwp_icon_tutorial/pdf_volume/icon_tutorial2025_en.pdf?__blob=publicationFile&v=3)

### Cross-check with Israeli Meteorological Service observations

The Worker already uses IMS station temperatures for the live correction.
The research importer also retrieves near-surface humidity and other
station measurements where available. IMS's public archive returned the
following records for 24 November at 15:00 UTC, paired with the 06:00 UTC
ICON-EU run through Open-Meteo at the coordinates of each station.

| IMS station | Distance from Shadmot Mehola | Temperature, observed / ICON-EU | Surface RH, observed / ICON-EU |
|---|---:|---:|---:|
| Sede Eliyyahu | 10.5 km | 23.6 / 23.3 °C | 57 / 55% |
| Eden Farm | 14.1 km | 23.3 / 22.9 °C | 58 / 55% |

The model was close to the surface measurements at those stations during
the incident. That check does not measure the humidity of the cloud layer.
The nearest location with a total cloud report in the 26 November hourly
XML snapshot was Zefat Har Kenaan, about 70 km away. The snapshot covers a
rolling 12-hour window and does not include the incident.
[Live temperature ingest](../../worker/src/live.ts) ·
[IMS station records](https://ims.gov.il/he/envista_station_all_data_time_range/366%26206/TD%26RH%26Grad%26Rain/202611241300/202611241610) ·
[IMS hourly observations feed](https://ims.gov.il/sites/default/files/ims_data/xml_files/observ.xml)

IMS also published a balloon profile for 24 November. The file for the
12:00 UTC cycle records a launch at 11:03 UTC from Bet Dagan, 78 km from
Shadmot Mehola. Compared with the same ICON-EU run at 11:00 UTC at the
nearest Bet Dagan grid point (32.000°N, 34.8125°E), the measured drop in
humidity near 1 km was sharper. The observed means below are vertically
averaged over the model layer bounds using linear interpolation by height.

| Height above sea level | IMS balloon RH | ICON-EU RH |
|---|---:|---:|
| 838–997 m | 81.6% | 60.2% |
| 997–1,168 m | 27.1% | 37.5% |

Meanwhile at the Shadmot grid point, the same run's 1,018–1,214 m layer
went from 46% RH at 11:00 UTC to 93% at 15:00 UTC. The forecast specific
humidity rose from 5.73 to 9.46 g/kg and temperature fell from 15.7 to
12.5 °C. The Bet Dagan comparison shows a vertical-profile error at the
coastal station. It leaves the size of any humidity error in the valley
unresolved because the observation is from a different place and time.
[IMS balloon measurement](https://ims.gov.il/sites/default/files/ims_data/map_images/physical/physical_202611241200_202611241441.txt) ·
[IMS upper-level observing program](https://ims.gov.il/en/UpperLevelObservations)

The existing forecast log is a separate source. The six-hour IMS city
file includes a weather code and its closest location is Bet Shean,
about 17 km away. The IMS hourly INCA file covers Eden Farm with
temperature, surface humidity and wind, and provides no cloud cover
field. The city codes can be tested against observations for the
locations and valid times they cover. The production forecast archive
requires Cloudflare KV access and was unavailable in this workspace.
[Forecast logging code](../../worker/src/forecastLog.ts) ·
[IMS XML product descriptions](https://ims.gov.il/he/CurrentDataXML)

### Comparison of forecast sources

Fixed 00:00 UTC runs from the valid day and the preceding day were sampled
at 09:00, 14:00 and 18:00 UTC at the seven sites in `verify_cloud.py`. The
reference is the 30 km Meteosat cloud mask at the same place and time.
Seventeen dates from April to November 2026 had complete matching data for
all sources in the table. Each lead range has 357 matched place-hours, of
which 51 are at Shadmot Mehola. The `icon_seamless` and `icon_eu` values
were identical on these cases. Scores are mean absolute error in percentage
points for total cloud cover. The app blend is evaluated before local
satellite correction.

The matched dates are 04-10, 04-18, 07-10, 07-18, 07-22, 08-08, 09-03,
10-10, 10-14, 10-22, 10-28, 11-03, 11-06, 11-10, 11-18, 11-20 and
11-22. June 12 and November 14 and 24 had incomplete model data.

| Forecast | Seven sites, 9–18 h | Seven sites, 33–42 h | Shadmot, 9–18 h | Shadmot, 33–42 h |
|---|---:|---:|---:|---:|
| ECMWF IFS 0.25° | 15.65 | 17.39 | 17.52 | 19.49 |
| ECMWF IFS 0.1° | 16.02 | 17.81 | 15.93 | 17.23 |
| UK Met Office global 10 km | 16.09 | 17.16 | 12.30 | 13.63 |
| App blend, 40% ICON-EU / 60% IFS 0.25° | 15.87 | 18.75 | 15.86 | 19.94 |
| ICON-EU | 19.92 | 23.76 | 17.60 | 22.80 |
| ICON Global | 19.49 | 22.97 | 15.61 | 20.91 |
| GFS Seamless | 19.97 | 20.00 | 16.78 | 21.29 |

Using 30% as the threshold for both forecast and reference, 281 of the
357 place-hours were below the threshold. At 9–18 hours, ICON-EU, the
app blend and IFS 0.25° respectively crossed the threshold on 93, 34
and 22 of those cases. They missed 13, 21 and 34 of the 76 cases with
at least 30% observed cover. At 33–42 hours, false positives were 113,
50 and 31, and misses were 13, 21 and 44.

In a separate Shadmot Mehola check on eight other dates at 08:00, 11:00
and 18:00 UTC (24 cases per lead range), UKMO, IFS 0.25° and the app blend
scored 14.67, 17.25 and 16.24 pp at 8–18 hours. At 32–42 hours, the same
sources scored 23.33, 15.86 and 20.06 pp. IFS 0.25° improves on ICON-EU
across the two lead ranges in the main seven-site test. The local
results favor UKMO at the shorter leads in both samples and reverse
the ranking at the longer leads. This comparison covers total cloud and
uses Meteosat for verification. Local model archives and independent
surface reports would support verification of low-cloud performance.
[Open-Meteo ECMWF](https://open-meteo.com/en/docs/ecmwf-api) ·
[Open-Meteo UK Met Office](https://open-meteo.com/en/docs/ukmo-api) ·
[IMS model data access](https://ims.gov.il/en/node/179) ·
[IMS hourly visual observations](https://ims.gov.il/en/CurrentDataXML)

### Lowering the influence of isolated low cloud

A separate comparison used the Previous Runs API and the same seven sites,
three daily observation hours and 30 km Meteosat mask. We fitted candidate
weights on 37 dates in January, April, July, October and November 2026.
The held-out sample covers 45 dates in February, March, May, June, August
and September. Each row below uses the same 2,688 place-hour-lead pairs
with all three models available, pooling latest, 24 h and 48 h Previous
Runs offsets. Errors are computed before satellite correction. The
threshold for classifying both observed and predicted cover is 30%.

| Forecast | Cloud-cover MAE (pp) | False cloudy | Missed cloudy |
|---|---:|---:|---:|
| 40% ICON / 60% IFS baseline | 15.43 | 276 | 112 |
| 20% ICON / 80% IFS | 14.33 | 184 | 175 |
| IFS alone | 13.91 | 153 | 237 |
| UKMO alone | 16.78 | 249 | 269 |
| 10% ICON / 60% IFS / 30% UKMO | 13.92 | 207 | 171 |

Among forecasts in which ICON predicted considerably more cloud than IFS,
the largest isolated errors often coincided with ICON predicting more
low cloud. A derived candidate reduces the contribution from ICON's
excess low cloud when IFS expects nearly clear skies. It uses the same
two providers. Here `i` and `e` are ICON and IFS total cover, and `iLow`
and `eLow` are their low-cloud covers. Inputs represent percentage points.

```text
spread = i - e
lowExcess = min(max(iLow - eLow, 0), max(spread, 0))
influence = (1 - smoothstep(5, 15, e))
          * smoothstep(15, 30, spread)
          * smoothstep(0.55, 0.80, lowExcess / max(spread, 1))
cover = 0.4 * i + 0.6 * e - 0.4 * lowExcess * influence
```

`smoothstep(a, b, x)` applies the cubic `t²(3−2t)` to `t` equal to
`(x−a)/(b−a)` clamped to 0–1. The correction needs both models and both
low-cloud fields. The Shadmot Mehola case at 17:00 gives 21.2% with the
fixed blend and 0% with the candidate, before any satellite adjustment.

The candidate was then run on another 42 dates, using the 5th, 13th,
21st and 29th of each month from January through 25 November where
available. Only the latest Previous Runs forecast exposes cloud layers.
Each date contributed 21 cases at 08:00, 11:00 and 18:00 UTC. Of 882 total
cases, the candidate changed 132 by at least a percentage point.

| Confirmation sample | Cases | Baseline MAE (pp) | Candidate MAE (pp) |
|---|---:|---:|---:|
| All matched cases | 882 | 13.85 | 13.16 |
| Change of at least 1 percentage point | 132 | 14.83 | 10.25 |
| Daylight, all matched cases | 588 | 14.62 | 14.54 |
| Night, all matched cases | 294 | 12.32 | 10.41 |
| Shadmot Mehola, all matched cases | 126 | 12.69 | 11.87 |

Across all confirmation cases, false cloudy classifications fell from
98 to 96 and misses rose from 29 to 30. A paired whole-date bootstrap
gave a 95% interval of −1.01 to −0.40 pp for the difference in total
cover MAE. The largest gains were at night. The masks verify total
cover and are less certain in low light. Longer-range or layer-specific
claims require archived runs with cloud layers and validation against
local sky observations. The candidate has been evaluated offline.
[Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) ·
[Satellite sampling code](verify_cloud.py) ·
[IMS hourly visual observations](https://ims.gov.il/he/CurrentDataXML)

### Forecast verification against visual cloud observations

The official IMS historical hourly archive has `cld_ttl_cvr` and
`cld_low_cvr` for staffed stations. The 2026 download included Bet Dagan
(2520), Zefat Har Kenaan (4640) and Sede Eliyyahu (9375). Sede Eliyyahu is
about 10.5 km from Shadmot Mehola and reported at 06:00 UTC. The archive
in this check ended on 31 October. The rolling XML feed is a separate
product and did not contain the 24 November incident.

The archive was requested in UTC. Valid 0–8 cloud codes were converted
to percentage in eighths. Blank and obscured totals were excluded.
The low-cloud amount was set to zero when the low-cloud type code was
0, and otherwise checked against total cover. We matched 7,303 valid
station-hours to the latest archived forecast from all three models at
the station coordinates. The two older Previous Runs offsets had 6,796
and 6,581 matches. Site sizes differ, with Bet Dagan supplying the
majority of the sample.
[IMS historical hourly archive](https://ims.gov.il/he/data_gov) ·
[IMS archive user guide](https://ims.gov.il/sites/default/files/2022-09/short_guidebook.pdf) ·
[Example query for staffed stations and cloud fields](https://ims.gov.il/he/archive_data/T-60/9375%262520/cld_ttl_cvr%26cld_low_cvr%26cld_low_hgt%26cld_low_type%26cld_med_type%26cld_high_type/202610180000/202610222300/1/U/C/M/W)

On 239 station-hours matched to 30 km Meteosat masks, the observers
reported 35.2% mean cover and the mask detected 28.0% on average. At
the 30% threshold there were 44 cases cloudy only in the surface report
and 3 cloudy only in the mask. For the same 62 cases where the isolated
low-cloud rule changed the forecast by at least 1 pp, it reduced the
error against the mask from 15.00 to 11.32 pp and increased the error
against the observer from 14.44 to 18.51 pp. The mask samples horizontal
area and the observers estimate the visible sky from below. The paired
result makes the difference in verification target consequential for
the illustration.

At fixed 00:00 UTC model runs, the isolated low-cloud rule also reduced
error against the mask from 12.16 to 11.29 pp at 8–18 h and from 12.96
to 12.15 pp at 32–42 h. The matched test had 336 and 315 pairs at these
leads across 16 dates in May, June, August and September. The date
bootstrap interval at 32–42 h includes zero. Averaging four nearby
forecast points to represent the same 30 km footprint changed error
against the mask from 19.72 to 19.47 pp on a separate 14-date Previous
Runs sample. The effect at its latest offset was 17.36 to 17.30 pp.
[Open-Meteo Single Runs](https://open-meteo.com/en/docs/single-runs-api) ·
[EUMETSAT EUMETView](https://view.eumetsat.int/)

### Calibration for the view from the ground

The forecast blend was tested against the IMS reports, with the even
months reserved for evaluation. The residual calibration uses the cloud
layers and precipitation of ICON and IFS, their disagreement, and the
time of day. It learns observed minus blended cover from the odd months.
The regularized histogram gradient-boosting model uses absolute error,
40 iterations, five leaves per tree, depth at most three, at least 45
training samples per leaf, learning rate 0.08 and L2 penalty 15. It has
no station identifier or location features. The initial test used a
separate fit for total and low cloud.

| Latest forecast vs. IMS, 3,806 test station-hours | Total cover MAE (pp) | False cloudy ≥30% | Missed cloudy ≥30% |
|---|---:|---:|---:|
| 40% ICON / 60% IFS baseline | 15.99 | 300 | 597 |
| 20% ICON / 80% IFS | 17.21 | 189 | 828 |
| IFS alone | 19.58 | 158 | 969 |
| UKMO alone | 21.70 | 258 | 837 |
| 10% ICON / 60% IFS / 30% UKMO | 16.94 | 212 | 801 |
| Isolated low-cloud reduction | 17.31 | 280 | 634 |
| Simple median regression with cloud-cover hinges | 15.24 | 342 | 530 |
| Ground-trained residual correction | 14.30 | 369 | 455 |
| Half of the learned correction, exploratory | 14.84 | 332 | 511 |

After bounding low cover by the calibrated total, the full correction
reduced low-cloud error from 13.82 to 12.64 pp. Training only on
January–June and testing on July–October reduced total cover error
from 14.49 to 13.63 pp on 3,705 matches. Training on the other two
stations and testing on Sede Eliyyahu reduced total cover error from
14.46 to 13.88 pp on 117 matches. The date-bootstrap interval for that
station's difference was −1.88 to +0.70 pp. The direction improved
also when Bet Dagan or Zefat Har Kenaan was held out. At a fixed 30%
threshold the correction has a higher false-cloud count overall and
fewer misses. A separate train-through-June quantile calibration of
the 24 h and 48 h offsets had confidence intervals spanning zero.

The results favor testing ground-trained calibration for the illustrated
sky with the two existing forecast inputs. Recent satellite imagery
remains a local observation for the near-term forecast. A replay of the
original model input at Shadmot Mehola puts the learned raw estimate
around 18%, compared with 21% from the base blend and 0% in the mask
and the user's observation. The generic calibration alone therefore
does not reconstruct that particular clear sky. All results are from
offline forecasts and observations, with a limited number of staffed
stations for the ground comparison.

#### Application calibration

The app fits the total- and low-cloud corrections to all 7,303 paired
observations after validation. In Israel it uses half of each learned
adjustment for the nearest three hours, tapering to zero by six hours
ahead. Later local dates use the base blend. Half strength is a
conservative choice for the illustration given the higher false-cloud
count at full strength. An hour with incomplete model data uses the
ordinary blend. The current reading interpolates the adjustments from
the surrounding hours. The app applies the satellite correction to that
forecast when drawing live and during a scrub.

Regenerate the checked-in model from the matched IMS/Open-Meteo CSV
using numpy, pandas and scikit-learn 1.8.

```sh
python research/verification/build_cloud_calibration.py \
  research/verification/data/cloud_sources/extended/ground-matched.csv
```

## Scorecard and the hourly chance of rain

`scorecard.py` replays what the app shows (temperature, humidity, wind, gusts, rain, the chance of rain) and scores it
against IMS stations on a held-out year and on stations its corrections were not fitted on; `scorecard_cloud.py` does
the same for cloud cover against the MSG mask. Results: `results/scorecard.md`, `results/scorecard_cloud.md`. The data
they read is kept in a private repository (it is not redistributable here); its README says how each table is made.

The hourly chance of rain was overconfident: hours shown at 50–60 % rained 30 % of the time at the gauges, 90–100 %
rained 67 %. `rain_calibration.py` fits a monotone map from the shown number to the observed frequency, per season,
on hours before 2025-11-01, and scores it on the year after at stations the fit did not see: Brier skill 0.16 → 0.37,
better in every season and region (95 % interval of the Brier change, days resampled: −0.0088 … −0.0055). The app
shows the calibrated number per hour in Israel (`src/domain/correction/rain.ts`, field `rainChance`). Window decisions
(umbrella, "rain possible") keep the maximum of the uncalibrated hours: as a chance for the whole window it was already
fair (daily skill 0.65), and the per-hour chances would understate it. Open-Meteo keeps the probability for the latest
run only, so this is verified for today; later days use the same map unverified.

## Rain codes and the drizzle floor

Two rules keep a trace of drizzle under a mostly clear sky from labelling the hour (`domain/blend.ts`
`supportedCode`, `cappedDayCode`) or from being drawn (`world/airParts.ts` `rainRate`, the 0.2 mm/h floor only under
a deck). `rain_rules_score.py <data repo>` replays the hour's word (rain or drizzle) and the scene's rain, before the
rules and after, against IMS gauges on the held-out year (`--check` first compares the replay with the app's own
functions, `rain_rules_check.ts`). Results: `results/rain_rules.md`.

Today (l0), gauge ≥ 0.2 mm in the hour: the label's false alarms fell from 47,548 to 37,091 hours and its misses rose
from 2,990 to 3,892 (equitable threat score 0.237 → 0.269); drawn rain 72,841 → 54,182 false alarms, misses 2,076 →
2,755 (0.175 → 0.217). Better in every region and season but summer, with 29 rain hours in all (label 0.007 →
0.006). The grid search (cover bound × rate bound, chosen on hours
before 2025-11-01 with one fifth of the stations left out each time) kept the 50 % cover and moved the rate bound
from 0.3 to 0.5 mm/h, below which Open-Meteo's ECMWF code is 51 (light drizzle). On the year after, at stations the
choice did not see: label ETS 0.269 → 0.283 (95 % interval, days resampled: +0.010 … +0.018), drawn 0.217 → 0.223,
and 334 more missed rain hours (+9 %) for 3,653 fewer false ones. The umbrella advice reads the chance of rain, not
the code, so it is not affected (`text/wearRain.ts`).

### What the scene draws (rule 3)

How a minute's drawn rate is formed: each hour row carries the two models' blended rate (ICON 0.6, ECMWF 0.4 today and
for the next four days; `mapHours.ts`) and the blended code (`blendWeatherCode`, after the code rule). `rainRate`
(`world/airParts.ts`) turns each hour into a drawn rate (`atmo/weatherEffects.ts`); `mixPrecedingHour`
(`atmo/weatherMix.ts`) interpolates the two hours around the minute (an hour's sum is centred 30 minutes before its
stamp); the provider's reading (ICON's 15-minute rate × 4 and its own code, through the same `rainRate`) weighs 1
within 15 minutes of its time and 0 by 45 (`readingWeight`); `blendForecast` eases between arrivals. Why traces were
drawn: `rainRate` drew any rate above 0 under a deck (the stand-in here: total cover ≥ 50 %) whatever the code, and
the code takes ECMWF's wet code only at its chance of 40 % or more (otherwise ICON's own). ECMWF's lone 0.1 mm is
0.04 mm/h blended. That is how the scene drew rain in 3.4 times as many hours as the gauges measured it (4.5 before the code rule).

Candidates, on top of the code rule: (a) a blended rate under T is not drawn unless a shower or thunder code or a deck
(three versions of the exceptions), (b) draw only under a rain code, (c) both. Chosen per station fold by drawn ETS on
hours before 2025-11-01: every fold chose (c), rain code with a thin-sky bound, T = 0.4 (four folds) or 0.5 (one);
their training ETS differ by under 0.0005, and the app takes 0.5, the code rule's own `LIGHT_DRIZZLE_MM_H`, so no new
constant. Literal (a), with the deck exception, barely acts: the traces are under a deck. Held-out year, unseen
stations, gauge ≥ 0.2 mm:

| drawing | hits | false alarms | misses | freq. bias | ETS |
|---|---:|---:|---:|---:|---:|
| before the code rule (37828c45) | 18,358 | 72,841 | 2,076 | 4.46 | 0.175 |
| floor drawing (29 Nov, bounds 50 % / 0.5 mm/h) | 17,527 | 51,785 | 2,907 | 3.39 | 0.223 |
| (b) rain code only | 16,222 | 33,556 | 4,212 | 2.44 | 0.283 |
| app now: (c), T = 0.5 mm/h | 15,907 | 31,079 | 4,527 | 2.30 | 0.291 |

ETS app now − floor drawing +0.056 … +0.081 (95 %, days resampled), app now − (b) +0.005 … +0.012. The cost is
misses: of the 22,326 hours no longer drawn, 19,993 were dry at the gauge, 713 had 0.1 mm, 1,036 had 0.2–1 mm and 584
had 1 mm or more (1,620 more missed rain hours, +56 %). Where rain is drawn, the rate is the same as before (the
blended rate, the 0.2 mm/h floor under a deck; the replay checks it against the app). The result held under the three
ICON code versions (app now − floor +0.046 … +0.081). Not replayed: the reading (ICON's current code is not archived),
the interpolation between hours (the score is per hour), and the deck exactly (stood in by total cover: in the app a
thinner real deck removes more hours, both false and true). Dev weather: a forced rate (`?wx=rain:`) brings a rain code
and a deck of its own (`atmo/weatherAt.ts`), so it is drawn as forced.

What the replay cannot see, and what was put in its place:
- `weather_code` is not in the archive. ECMWF's is a function of its rate in every fixture, so it is rebuilt exactly.
  ICON's is the DWD's own and is bounded by versions (wet from 0.3 mm/h, the fixtures' best fit; wet from 0.1; wet
  codes all showers). The rate bound came out at 0.4–0.6 mm/h in all of them; the extra hours it removes are almost
  all ECMWF's.
- The deck (low and mid cloud) is not archived at the stations; the total cover stands in, so the drawing rule's
  effect is a lower bound. To score it exactly, and other leads than today, add `weather_code`, `cloud_cover_low` and
  `cloud_cover_mid` to an `om_fetch.mjs` pass, and `cloud_cover`, `cloud_cover_low`, `cloud_cover_mid` and
  `weather_code` to the Worker's forecast log (`OM_HOURLY` in `worker/src/forecastLog.ts`).
- Open-Meteo keeps cover and the chance of rain for the latest run only: tomorrow and later cannot be replayed.
- The forecast log keeps no cover or code, so neither rule can be replayed on it; its "rain yes/no" (4 hits, 105
  false alarms today in Nov 2026) is the blended rate ≥ 0.2 mm, which the rules do not change.
- The radar veto (`domain/observedRain.ts`): there is no radar archive.

## The monthly scorecard on the forecast log

`scorecard.py` rebuilds past forecasts from Open-Meteo's archive, which keeps no history of the chance of rain and only
some leads of the other variables. `scorecard_log.py` scores what the app actually showed: the forecasts the Worker logs
every 6 hours (`worker/src/forecastLog.ts`), at today, tomorrow and the day after, against IMS stations within 3 km of a
logged point (about 34 stations). The app's numbers are computed by the app's own code (`scorecard_log_app.ts`), so the
replay cannot drift from it. Each month is compared with the held-out scorecard at the same lead and season, and a
variable whose error grew by more than 15 % is flagged. The IMS city forecasts and INCA are scored at the same hours, as
candidates for the blend.

It runs monthly in a scheduled Claude Code session (`monthly_log_scorecard.sh`; the workflow in the private data
repository, `.github/workflows/monthly-scorecard.yml`, is manual only, since its Actions minutes need billing): it copies the log out
of Workers KV, keeps it for good, fetches the month's IMS hours, scores and commits the results, and fails the run when
there is an alarm. By hand:

    research/verification/fetch_forecast_log.sh                       # needs wrangler login
    python3 research/verification/scorecard_log.py --list-stations      # then ims_fetch.py / ims_hourly.py --stations ...
    python3 research/verification/scorecard_log.py --month 2026-12 --obs research/verification/data/processed/ims_hourly

`forecast_log_local.ts` writes one entry the way the Worker does, into a local file, for testing.

### The IMS blend

Since the log showed the IMS forecasts beating the app near their points, the app blends them in
(`src/domain/correction/imsBlend.ts`, plan in `docs/plans/ims-blend.md`). The scorecard has a column "+ IMS": the app's
numbers with the blend as shipped (`scorecard_log_ims.ts`). The measurements behind its choices:

- `ims_blend_weight.py`: the best share per variable, source and lead (chosen on the first half of the issue days,
  scored on the second). The monthly run writes it to `scorecard_log/ims_weights.txt` in the data repository.
- `ims_blend_choices.py` → `results/ims_blend_choices.md`: the distance and height tapers, INCA with the city forecast,
  and the order with the live correction.
- `ims_point_heights.py` writes `worker/src/imsHeights.ts`, the IMS points' ground heights for the height cut. Run it
  again if the IMS adds forecast points.

### Which source is closest (`source_ranking.py`)

`source_ranking.py --log <data>/forecast_log` ranks the app, ICON, ECMWF, the IMS city forecast, INCA and their
blends on the same station-hours. Each difference against the app comes with:
- a 95 % interval from resampling valid days;
- the sign in each half of the days;
- the share of stations where the source wins.

It also scores rain per 6 hours at the city file's steps and the chance of rain. Results and conclusions are in
`results/source_ranking.md`. Its written part, above the marker line, is kept when the tables are regenerated.

First run, 23 Nov – 1 Dec 2026:
- **Wind:** the IMS forecasts beat the app.
- **Temperature and humidity:** they tie the app alone, and the 50/50 blend beats both.
- **Rain and cloud:** not decided yet. Rerun after the 2–7 Dec rain.

Since 1 Dec 2026 the log also has the IMS site's hourly city forecast (`imsCity`, 06/18 UTC issues: chance of rain,
gusts) and MET Norway (`metno`, 00/12 UTC), read by `scorecard_log.extra_rows` (MET's rain is moved to the hour ending
at the next step). `source_ranking.py` scores them on their own issues against the same issue's app, and adds:
- the scores by period;
- the rain of 2 Dec;
- the proposed IMS shares on held-out issues (`--held-out-after`);
- fresh MET against the app's forecast from 24/48 h earlier.

Storm re-score, 8 Dec (23 Nov – 8 Dec):
- **Wind:** INCA still wins, more in the storm; the city forecast no longer does.
- **Chance of rain:** the mean of the app's chance and the IMS hourly chance beats both, over 6–7 storm days.
- **Old copy against MET:** a 24 h old app copy beats fresh MET on temperature and wind, not on rain or humidity.
