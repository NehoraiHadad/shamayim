# Forecast sources against IMS stations: who is closest, and how sure

Question (owner, 1 Dec 2026): is the IMS's own forecast consistently closer to the IMS stations than the app's models,
per variable and lead? Tested on the Worker's forecast log, 23 Nov – 1 Dec 2026 (33 issues, 9 valid days, 32 stations
within 3 km of a logged point; `source_ranking.py`, tables below), and set against the held-out scorecards of
2025-11 – 2026-11 (`scorecard.md`, `rain_calibration.md`, `scorecard_cloud.md`, `cloud_ground.md`), which have the
models only. Every comparison uses the same station-hours for all sources. "Consistent" = the 95 % interval from
resampling valid days excludes zero **and** both halves of the days agree; the share of stations is given too.

## Storm re-score, 8 Dec 2026

Rerun after the 2–7 Dec 2026 storm, on the log of 23 Nov – 8 Dec (60 issues, 16 valid days, 32 stations), with the
two sources logged since 1 Dec: the IMS site's hourly city forecast ("IMS hourly": 06/18 UTC issues, 39 cities, with
the hourly chance of rain and gusts) and MET Norway (00/12 UTC issues). Each source is scored only on the issues it was
logged at, against the app and the models of the same issue (matched samples), so the IMS hourly and MET rows cover
2–8 Dec only: 6–7 valid days, nearly all of them stormy. Open-Meteo failed at the 00 UTC issues of 1–3 Dec, so those
three MET issues have nothing to be matched with. The tables are below the marker line; the 1 Dec findings that follow
this section are kept as they were written.

The storm at the 32 stations: 2–7 Dec totals had a median of 92 mm (max 252 mm, Zova; 0–12 mm in the Negev and
Eilat). On 2 Dec itself the central coast had 15–32 mm (Hakfar Hayarok 15, Hadera 17, Ashqelon 32): the warning's
75–100 mm arrived over the whole spell, not on the first day.

### What changed since 1 Dec

| variable | 1 Dec (23 Nov – 1 Dec) | 8 Dec, storm included |
|---|---|---|
| wind | IMS city and INCA both beat the app | **INCA wins more, by 2.3 km/h in the storm.** The city forecast (file or hourly) only ties the app in the storm; its calm-day lead is gone |
| temperature | 50/50 app & IMS best | Still: the shipped blend or 50/50 is best. The city forecast alone is now worse than the app in the storm (+0.11 °C); IMS hourly and MET are worse (+0.14 °C) |
| humidity | 50/50 app & city best | The city forecast is worse in the storm (+2.2 %); IMS hourly is too dry (bias −5 %) and worse (+2 %). MET ties the app, and 50/50 app & MET is the best of all on MET's hours (−0.6 to −1.0 %, consistent today and tomorrow; temperature −0.06 to −0.10 °C, consistent tomorrow). MET has only 5–7 days |
| gusts | app; IMS untested | IMS hourly gust ties the app (−0.3 to +0.1 km/h, intervals span zero) with a smaller bias |
| chance of rain | calibrated app best; it overstated 40–60 % | **Reversed in the storm:** the calibrated chance now understates (shown 20–40 % rained 46–49 %), and IMS's hourly chance and, more so, the mean of the two beat it |
| rain yes/no per 6 h | IMS city code best today (4 rain days) | The app is now best (ETS 0.57–0.60 against the code's 0.49–0.57) |
| rain amount | — | Every source is too dry over 6 hours; the app's blend gives 54–58 % of the observed totals, ICON ~40 %, ECMWF, MET and IMS hourly 76–88 % |

### a. Wind: does the IMS still win in the storm?

All three leads pooled, MAE in km/h, Δ against the app with its 95 % interval over days ("By period" table):

| IMS source | period | n | app | IMS | Δ IMS − app | verdict | shipped blend − app |
|---|---|---:|---:|---:|---|---|---|
| INCA | before (to 1 Dec) | 10,920 | 5.25 | 4.39 | −0.86 [−1.16, −0.47] | better, consistent | −0.62 |
| INCA | **storm 2–7 Dec** | 8,323 | 7.38 | 5.11 | **−2.27 [−2.80, −1.76]** | better, consistent | −1.13 |
| INCA | whole period | 19,711 | 6.24 | 4.73 | −1.51 [−1.98, −1.07] | better, consistent | −0.84 |
| city file | before | 6,370 | 4.65 | 4.04 | −0.61 [−1.11, −0.10] | better, consistent | −0.52 |
| city file | **storm** | 4,995 | 5.62 | 5.91 | +0.29 [−0.57, +1.12] | no clear difference | −0.43 |
| city file | whole period | 11,790 | 5.12 | 4.90 | −0.22 [−0.71, +0.31] | no clear difference | −0.48 |
| IMS hourly | storm | 15,151 | 5.83 | 5.88 | +0.06 [−0.68, +0.72] | no clear difference | −0.53 |
| MET Norway | storm | 11,668 | 5.80 | 7.74 | +1.94 [+1.22, +2.51] | worse, consistent (bias +4.5 to +5.3) | — |

By lead over the whole period, INCA is better at every lead (−1.71, −1.47, −1.45 km/h, consistent); the city file is
not at any (−0.14, −0.28, −0.20, intervals span zero). The shipped blend beats the app in every period and set
(consistent). **Answer: INCA yes, more than before; the city forecasts no longer, though blending them still helps.**
Confidence: medium (6 storm days; INCA has 7 stations).

### b. 2 Dec: forecast against observed totals

UTC day 2 Dec (Israel 02:00 to 02:00), station mean in mm over the 6-hour blocks all logged sources of that issue cover
("Rain on 2 Dec 2026" table; 28–29 stations; central coast = Hadera Port and Hakfar Hayarok, the two coastal
stations of 31.6–32.5° N with complete hours; Ashqelon Port, 32 mm, lacks some hours):

| issued (UTC) | hours ahead | window | stations | observed | app | ICON | ECMWF | IMS city file | IMS hourly | MET |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 30 Nov 18:40 | 29–47 | 00–18 UTC | all 28 | 12.6 | 6.4 | 4.9 | 8.7 | 1.7 | – | – |
| | | | central coast | 13.3 | 13.7 | 7.7 | 22.6 | 12.0 | – | – |
| 1 Dec 06:40 | 17–41 | full day | all 28 | 14.6 | 8.4 | 6.0 | 11.9 | 1.0 | – | – |
| | | | central coast | 16.0 | 19.0 | 16.8 | 22.2 | 2.1 | – | – |
| 1 Dec 12:40 | 11–35 | full day | all 28 | 14.6 | 7.6 | 5.2 | 11.3 | 1.0 | – | – |
| | | | central coast | 16.0 | 18.9 | 14.4 | 25.7 | 2.1 | – | – |
| 1 Dec 18:40 | 5–29 | full day | all 28 | 14.6 | 8.0 | 5.1 | 12.4 | 2.9 | **13.7** | – |
| | | | central coast | 16.0 | 18.6 | 12.2 | 28.2 | 4.9 | 16.2 | – |
| 2 Dec 00:40 (MET only; no Open-Meteo) | 0–24 | full day | all 28 | 14.6 | – | – | – | – | – | **13.5** |
| | | | central coast | 16.1 | – | – | – | – | – | 29.2 |
| 2 Dec 06:40 (same day) | 5–17 | 12–24 UTC | all 29 | 4.4 | 3.7 | 3.2 | 4.5 | 2.1 | 3.1 | – |
| | | | central coast | 2.9 | 10.9 | 11.1 | 10.7 | 3.8 | 3.5 | – |
| 2 Dec 12:40 (same day) | 5–11 | 18–24 UTC | all 29 | 2.2 | 1.9 | 1.8 | 1.9 | 0.1 | – | 2.0 |

(The 2 Dec 00:40 MET row is computed by hand from the log, since that issue has no Open-Meteo rows to match.)

- Over all stations the models were too dry a day ahead: the app 51–58 % of the observed total, ICON 35–41 %, ECMWF
  69–85 %. IMS hourly (13.7) and MET (13.5) came closest, each from the one issue logged that far ahead.
- On the central coast every model except ICON was **too wet** (ECMWF 22–28 mm, the app 19, against 16 observed).
  The 75–100 mm of the warning did not fall on 2 Dec at these stations.
- The IMS city file's amount is again far too small (1–5 mm against 15). Its hourly forecast does not share the problem.
- Confidence: low. One day, and the central coast is two stations.

### c. Chance of rain: IMS hourly against the app's shown (calibrated) chance

On the hours IMS hourly was logged (06/18 UTC issues, 2–8 Dec), > 0.1 mm in the hour, Brier score (lower is better),
Δ against the app [95 %] ("Chance of rain" tables):

| lead | n (wet hours, days) | app shown | raw blend | IMS hourly | 50/50 app & IMS | IMS − app | 50/50 − app |
|---|---|---:|---:|---:|---:|---|---|
| today | 3,332 (1,516, 7) | 0.200 | 0.185 | 0.177 | **0.161** | −0.023 [−0.060, +0.011] | −0.039 [−0.062, −0.014], consistent, 24/30 st. |
| tomorrow | 8,460 (3,899, 7) | 0.210 | 0.197 | 0.177 | **0.169** | −0.033 [−0.061, −0.008], consistent | −0.042 [−0.060, −0.024], consistent, 25/30 |
| day after | 7,067 (3,307, 6) | 0.208 | 0.202 | 0.185 | **0.175** | −0.023 [−0.059, +0.014] | −0.033 [−0.056, −0.010], consistent, 25/30 |

| lead | reliability term (lower = better calibrated): app / IMS / 50/50 | resolution (higher = sharper discrimination): app / IMS | spread (sd, %): app / IMS |
|---|---|---|---|
| today | 0.026 / 0.018 / 0.002 | 0.072 / 0.088 | 22 / 35 |
| tomorrow | 0.028 / 0.012 / 0.003 | 0.063 / 0.083 | 21 / 33 |
| day after | 0.022 / 0.012 / 0.002 | 0.062 / 0.076 | 22 / 32 |

- **Calibration:** in the storm the app understates (shown 40–60 % rained 60–68 %, 20–40 % rained 51–54 %), and IMS
  overstates its middle (40–60 % rained 30–43 %, 60–80 % rained 52–56 %, 80–100 % rained 74–77 %). They err in
  opposite directions, which is why their mean is nearly perfectly calibrated.
- **Sharpness:** IMS is sharper and discriminates better (mean on wet / dry hours 75–79 % / 38–40 % against the
  app's 43–45 % / 21–24 %).
- On every logged hour of 23 Nov – 8 Dec (16 days, 11 with rain), the calibrated and the raw blend now tie (Δ −0.002
  to +0.004, intervals span zero); the calibrated table understates in this storm too (20–40 % → 46–49 %).
- The IMS chance on the site changes **once a day**: the 06 UTC issues repeat the evening's numbers unchanged (0 % of
  rows changed 18 → 06 UTC, 75–81 % changed 06 → 18 UTC), while its temperature and wind change at both. Its `created`
  stamp is the row's first creation (~7 days before the hour), not its last update, so it says nothing about freshness.
- Which hour the IMS chance and rain belong to could not be settled: their correlation with the gauge hour before, at
  and after the stamp is the same within 0.02 (rain lasts hours). It is scored as the fallback shows it, at its stamp.
- **Answer:** the fallback should keep showing the IMS chance raw: on these hours it beats the app's calibrated
  chance (tomorrow consistently), and the app's calibration was fitted on Open-Meteo's blend, not on IMS. Blending the
  IMS chance into the main app is **promising** (the 50/50 beat the app at 24–25 of 30 stations, consistently, at
  every lead) but rests on 6–7 days of one storm with 45 % of hours wet. Do not ship it yet; recheck on the 2 Jan and
  2 Feb runs with calmer and showery days, aiming at ~20 rain days.
- Confidence: low to medium.

### d. The proposed IMS shares on held-out issues (after 1 Dec 13:00 UTC)

(1 − w) · app + w · IMS at full share, MAE over all three leads; the shares were chosen on the log to 1 Dec, so these
issues (1 Dec 18 UTC – 8 Dec, 7–8 days, mostly the storm) were not used ("IMS shares on held-out issues" table):

| variable | IMS source | n | current → proposed | Δ [95 %] | verdict | best w on held-out | holds? |
|---|---|---:|---|---|---|---|---|
| wind | city | 4,692 | 0.4 → 0.7: 5.38 → 5.50 | +0.12 [−0.18, +0.39] | no clear difference | 0.4–0.5 | **no** |
| wind | INCA | 7,636 | 0.4 → 0.7: 5.93 → 5.25 | −0.67 [−0.86, −0.50] | better, consistent (every lead) | 0.9–1.0 | **yes** |
| temperature | city | 5,490 | 0.3 → 0.5: 0.861 → 0.877 | +0.016 [−0.001, +0.029] | no clear difference (day after worse, consistent) | 0.2–0.3 | **no** |
| temperature | INCA | 9,144 | 0.3 → 0.6: 0.859 → 0.846 | −0.014 [−0.051, +0.027] | no clear difference (today −0.053, consistent) | 0.5–0.6 | weakly |
| humidity | city | 5,490 | 0.2 → 0.4: 6.40 → 6.64 | +0.24 [+0.07, +0.37] | worse, consistent | 0.1–0.2 | **no** |
| humidity | INCA | 9,144 | 0 → 0.2 (check) | −0.26 [−0.45, −0.09] | better, consistent | 0.3–0.6 | "stays 0" does not hold |

Re-estimated on the whole log (`scorecard_log/ims_weights.txt` in the data repository): INCA wind 0.8–0.9, INCA
temperature 0.5–0.6, INCA humidity 0.2–0.4; city wind 0.5–0.6, city temperature 0.4, city humidity 0.3. The city
forecast's value is regime-dependent (good in the dry week, not in the storm); INCA's is not.

### e. Fresh MET Norway against an old copy of the app

The Worker's R2 copy serves the app's last good answer up to 48 h old. Here the app's own forecast from the log issue
24 or 48 h earlier is set against MET issued now and fresh ECMWF from Open-Meteo, on the same hours of the MET issues
(00/12 UTC). Δ against fresh MET [95 %] ("MET Norway now, or the app's copy" tables):

| variable | lead | n | MET (fresh) | app 24 h old | Δ | app 48 h old (today; n 2,790) | Δ | ECMWF fresh |
|---|---|---:|---:|---:|---|---:|---|---:|
| temperature °C | today | 3,690 | 1.00 | 0.87 | −0.13 [−0.23, −0.04], consistent | 0.93 | −0.05 [−0.19, +0.03] | 1.06 |
| temperature °C | tomorrow | 5,580 | 1.03 | 0.93 | −0.10 [−0.15, −0.06], consistent | – | | 1.09 |
| humidity % | today | 3,690 | 6.12 | 6.54 | +0.43 [−0.20, +0.94] | 7.08 | +1.04 [+0.15, +1.43], worse, consistent | 6.83 |
| humidity % | tomorrow | 5,580 | 6.35 | 7.01 | +0.66 [+0.02, +1.01], worse, consistent | – | | 7.05 |
| wind km/h | today | 3,154 | 7.66 | 5.81 | −1.85 [−2.61, −0.87], consistent | 6.30 | −2.02, consistent | 6.41 |
| wind km/h | tomorrow | 4,762 | 8.07 | 6.13 | −1.94 [−2.49, −1.06], consistent | – | | 6.59 |

Rain over 6 hours, ETS (higher is better) and totals:

| test | MET (fresh) | app 24 h old | app 48 h old | app fresh |
|---|---:|---:|---:|---:|
| ≥ 0.2 mm, today / tomorrow | 0.48 / 0.54 | 0.48 / 0.50 | 0.50 (today) | 0.56 / 0.54 |
| ≥ 1 mm, today / tomorrow | **0.54 / 0.47** | 0.35 / 0.35 | 0.36 (today) | 0.42 / 0.41 |
| total, today (observed 1,986 mm) | 1,684 | 1,085 | 950 of 1,792 | 1,063 |

- A 24 h old app forecast still beats fresh MET on temperature (consistently) and wind (MET's wind is 4.5–5.3 km/h
  too strong), ties it on humidity today and loses tomorrow.
- At 48 h the temperature advantage is gone (no clear difference) and humidity is clearly worse.
- On rain, fresh MET is better than any old copy at ≥ 1 mm and gives the amounts closer to the gauges. Part of that is
  the app's own blend: the fresh app also loses to MET at ≥ 1 mm.
- **Answer:** a stale full forecast beats fresh MET only for about the first day, and only on temperature and wind.
  For rain and humidity, MET is as good or better from the first day, and better than a 48 h copy on everything but
  wind. Confidence: low to medium (6–7 days, one storm).

### Recommended next actions (recommendations only; no weights or app code changed here)

1. **Fallback order (Worker):** serve the R2 copy only while it is at most **24 h** old. Then MET + IMS. Then the R2
   copy up to 48 h, then nothing. In the MET fallback, take the wind from the IMS hourly city forecast where there is
   one; MET's wind is 4.5–5.3 km/h too strong, and IMS hourly ties the app.
2. **IMS shares, on the 2 Jan run:**
   - move only INCA wind 0.4 → 0.7 (held out: −0.67 km/h, consistent; 0.8 is defensible);
   - keep city wind at 0.4, city temperature at 0.3 and city humidity at 0.2;
   - INCA temperature 0.3 → 0.5 and INCA humidity 0 → 0.2 only if the December month confirms them.
3. **Chance of rain:**
   - keep the fallback's raw IMS chance;
   - on the 2 Jan and 2 Feb runs, test the 50/50 app & IMS hourly chance with more rain days, and recheck the
     calibration table, which understated throughout this storm;
   - a main-app blend would need the Worker to serve the nearest IMS city's hourly chance (as the fallback already
     reads it). Plan it only if January agrees.
4. **Rain amounts:** the app's blend was 54–58 % of the observed 6-hour totals in the storm; ICON is the dry one. This
   is for the rain plan, separate from the fallback: consider a heavier ECMWF share for amounts, held out first.
5. **Do not use:** the IMS city file's rain amount, or IMS hourly humidity (too dry, −5 %).

## Verdict of 1 Dec 2026 (23 Nov – 1 Dec)

The hypothesis holds for **wind**, not for temperature or humidity, and cannot be tested yet for rain and cloud.

- **Wind:** the IMS forecasts are clearly closer: INCA by 0.9–1.1 km/h, the city forecast by 0.5–0.7 km/h, at
  every lead. This is consistent in both halves of the days. Part of the gain is the app's too-weak wind (bias −1.3
  to −4 km/h here, −1.1 to −1.4 long-term). Removing that bias does not close the gap ("Beyond bias" below).
- **Temperature:** alone, neither IMS forecast is better than the app (city −0.00 to −0.02 °C, INCA −0.03 to
  −0.08, every interval spans zero). The best forecast is the **average of the app and the IMS forecast**, about
  0.10–0.17 °C better than either alone, consistently.
- **Humidity:** the city forecast alone ties the app (it is too humid, +3 to +4 %). INCA is clearly worse (+1.5 to
  +2.1 %, too dry). The average of the app and the city forecast is the best, 0.7–0.9 % better, consistently.
- So the IMS forecasts do carry information the models lack. Except for wind, they are worth most as a partner in a
  blend, not as a replacement. Beating any single source is already possible by combining them.
- **Confidence:** medium for wind, temperature and humidity. That is 9 days of one late-autumn regime, at 30 city
  stations (7–8 for INCA), and the gains hold at most stations. Rain, gusts from the IMS and cloud are **unknown**.

## Ranking per variable, 1 Dec run (MAE, lower is better; Δ against the app, 95 % interval)

| variable | lead | hours | n | app | IMS alone | best | IMS alone − app | verdict |
|---|---|---|---:|---:|---:|---|---|---|
| temperature °C | today | city | 1,170 | 1.20 | 1.20 | 50/50 app & city 1.08 | −0.00 [−0.19, +0.15] | tie; blend −0.12, consistent |
| temperature °C | tomorrow | city | 3,150 | 1.29 | 1.27 | 50/50 1.18 | −0.02 [−0.12, +0.07] | tie; blend −0.11, consistent |
| temperature °C | day after | city | 2,760 | 1.31 | 1.29 | 50/50 1.21 | −0.02 [−0.17, +0.10] | tie; blend −0.11, consistent |
| temperature °C | today | INCA | 2,536 | 1.05 | 0.98 | 50/50 app & INCA 0.89 | −0.08 [−0.17, +0.04] | tie; blend −0.17, consistent |
| temperature °C | tomorrow | INCA | 4,992 | 1.11 | 1.08 | 50/50 0.99 | −0.03 [−0.13, +0.09] | tie; blend −0.12, consistent |
| temperature °C | day after | INCA | 4,352 | 1.18 | 1.15 | 50/50 1.05 | −0.03 [−0.17, +0.12] | tie; blend −0.13, consistent |
| humidity % | today | city | 1,170 | 6.98 | 7.00 | 50/50 6.09 | +0.02 [−1.80, +1.52] | tie; blend −0.89, consistent |
| humidity % | tomorrow | city | 3,150 | 7.66 | 7.44 | 50/50 6.85 | −0.22 [−1.04, +0.46] | tie; blend −0.81, consistent |
| humidity % | day after | city | 2,760 | 8.03 | 7.88 | 50/50 7.36 | −0.15 [−0.85, +0.52] | tie; blend −0.67, consistent |
| humidity % | today–day after | INCA | 2,536–4,992 | 5.90–7.26 | 7.38–9.09 | app + shipped blend | +1.48 … +2.08 | INCA worse, consistent |
| wind km/h | today | city | 1,014 | 4.30 | 3.79 | 50/50 3.75 | −0.51 [−1.14, +0.01] | IMS better, not significant |
| wind km/h | tomorrow | city | 2,730 | 4.67 | 4.03 | IMS city 4.03 | −0.65 [−1.17, −0.17] | IMS better, consistent (17/26 st.) |
| wind km/h | day after | city | 2,392 | 4.88 | 4.20 | IMS city 4.20 | −0.68 [−1.19, −0.11] | IMS better, consistent (17/26) |
| wind km/h | today | INCA | 2,219 | 5.07 | 3.96 | IMS INCA 3.96 | −1.10 [−1.41, −0.73] | IMS better, consistent (5/7) |
| wind km/h | tomorrow | INCA | 4,368 | 5.31 | 4.40 | IMS INCA 4.40 | −0.92 [−1.12, −0.67] | IMS better, consistent (5/7) |
| wind km/h | day after | INCA | 3,808 | 5.50 | 4.57 | IMS INCA 4.57 | −0.93 [−1.19, −0.59] | IMS better, consistent (5/7) |
| wind km/h | all three | city ∩ INCA | 195–525 | 4.99–5.59 | 3.82–4.49 | mean of city & INCA 3.51–4.12 | mean of both −1.47 | consistent, 4–5/5 st. |
| gust km/h | today / tomorrow / day after | all | 8,876–17,472 | 5.28 / 5.77 / 6.04 | no IMS gust in the log | app | ICON +0.55…+0.68, ECMWF +1.35…+1.53 | app best, consistent |

Models alone, on the same hours:
- ICON is 0.03–0.10 °C worse than the app for temperature, and worse for humidity too. It ties the app for wind.
- ECMWF is last for every variable: +0.36 to +0.55 °C, +2.1 to +2.7 % humidity, +0.5 to +0.7 km/h wind.

The long-term held-out scorecard (models only, 86 stations, a year) has the same order. For example, temperature
tomorrow: app 1.14, ICON 1.21, ECMWF 1.45 °C.

**The shipped blend** (`imsBlend.ts`: temperature 0.3, humidity 0.2 city, wind 0.4) beats the app in every row:
- temperature −0.07 to −0.10 °C;
- humidity −0.4 to −0.6 % at the city points;
- wind −0.47 to −0.67 km/h.

It is still short of what the data shows:
- wind is under-weighted. The best share is 0.8–0.9 (`shamayim-data/scorecard_log/ims_weights.txt`, chosen on the
  first half and tested on the second).
- temperature: city 0.4–0.5 and INCA 0.6–0.7 are best.
- humidity: city 0.4–0.5 is best.

Caution: the shipped shares were chosen on the first week of this same log, so the "+ IMS" rows are partly
in-sample. The 50/50 rows are untuned.

Caveat on INCA: its points are IMS stations, and INCA is corrected with them, so near its own station it has a home
advantage. Beyond 7 km it makes temperature worse (`ims_blend_choices.md`).

## Rain and the chance of rain (low confidence: rain fell on about 4 of the 9 days, mostly 29 Nov – 1 Dec)

- **Chance of rain per hour:** no IMS chance is in the log.
  - The app's calibrated number scores best at every lead (Brier 0.024 / 0.026 / 0.029). Raw blend, ICON and ECMWF
    are 0.003–0.048 worse.
  - It still overstates mid-range hours: 40–60 % shown rained 14 % today and 23 % tomorrow.
  - Long-term, held out: calibrated skill 0.37, ICON 0.19, raw blend 0.16, ECMWF −0.32.
- **Rain per 6 h** at the city file's steps (the file's amount is for the 6 hours *after* the step; that window
  correlates 0.21 with the gauges, against 0.13 for the 6 hours before it):
  - The city file's **amount** is far too small. It flags ≥ 0.2 mm in 20–50 % as many windows as were wet
    (frequency bias 0.2–0.5), and its 2 Dec totals are 0–16 mm where the models give 14–29 mm on the central coast
    and the IMS warning says 75–100 mm. Do not use it as a rain amount.
  - The city **weather code** (rain codes 1140/1560) is better balanced. ETS against ≥ 0.2 mm:

    | lead | IMS city code | app | ECMWF |
    |---|---:|---:|---:|
    | today | 0.43 | 0.24 | 0.23 |
    | tomorrow | 0.26 | 0.29 | 0.29 |
    | day after | 0.22 | 0.18 | 0.20 |

    The code's frequency bias is 0.5–1.0, against about 2 for the app.

    That is promising, and it is 4 rain days.
- **Long-term, models only (held out):**
  - hourly rain ≥ 0.2 mm: CSI blend 0.31, ICON 0.29, ECMWF 0.26;
  - daily rain ≥ 1 mm: blend 0.61, ICON 0.61, ECMWF 0.54.
- **Unknown:** whether the IMS beats the app on rain. The log has no IMS chance of rain and no hourly IMS rain.

## Cloud

Cannot be ranked on the log. There is no cloud ground truth in this pipeline for the log's period. Models' cloud has
been logged only since 29 Nov, and the IMS gives only a weather code.

Long-term, held out, the app's blend (ICON 0.4) is the best of the models against the satellite mask:

| lead | app | ICON | ECMWF |
|---|---:|---:|---:|
| today | 16.8 | 19.5 | 18.8 |
| tomorrow | 17.7 | 21.4 | 19.1 |

Against the observers at three staffed stations, a heavier ICON share (0.5–0.7) is better by day.

## What to work toward

1. **Raise the IMS shares.** Change them only after the 2–7 Dec storm is scored and the held-out half agrees, as
   planned in `docs/plans/ims-blend.md`.
   - wind: 0.4 → 0.7. This is the clearest gain, and the best share on the log is 0.8–0.9.
   - temperature: city 0.3 → 0.5, INCA 0.3 → 0.6.
   - humidity: city 0.2 → 0.4; INCA stays at 0.
   - Keep the distance tapers: the IMS gain is local, under 3–7 km for temperature and 12 km for wind and
     humidity. Beyond that it hurts, so the models stay the base everywhere else.
2. **Log the IMS site JSON** (`ims.gov.il/he/city_portal/<id>`, checked 1 Dec). It has, per hour for 175 cities:
   - `rain_chance`, `gust_speed`, `precise_temperature`, `relative_humidity`, `wind_speed`, `rain`,
     `weather_code`, and a `created` stamp per row.

   This is the only way to test an IMS chance of rain and IMS gusts, the two places the app may be beaten next.
   Keep `created`: Dec 2 rows for Jerusalem carried stamps from 24–25 Nov.

   The XML city file changes only twice a day (the 08 and 20 local issues). The 02 and 14 issues repeat it, so at
   those issues the city forecast is 6 h older than the models it is compared with.
3. **Add MET Norway** (locationforecast) to the log as a backup source. It is ECMWF-based, so expect it near ECMWF
   until shown otherwise.
   - It costs one call per point.
   - The IMS terms make no promise of continuity, so a second independent feed protects the blend more than it
     protects accuracy.
4. **Cloud:** score the logged cloud of each model against the satellite mask or the IMS observers for Dec–Jan.
   Then add the IMS code (clear / partly / cloudy) as a candidate.
5. **Leave alone:** gusts (the app is best, and there is no IMS gust to compare yet), and the chance of rain (the
   calibrated app is best).

## Rerun after the 2 Dec rain, and when there is enough rain

- **After the storm.** On or after **8 Dec 2026**, once the 2–7 Dec spell (the city file has rain codes through
  7 Dec) is in the IMS station data, run:
  - `research/verification/monthly_log_scorecard.sh <shamayim-data> 2026-12`;
  - `python3 research/verification/source_ranking.py --log <shamayim-data>/forecast_log`.

  Look at:
  - the 6-hour rain tables (city code against app and ECMWF);
  - the reliability of the chance of rain;
  - wind on the stormy days (do the IMS still win when the wind is strong?);
  - the 2 Dec totals: models 14–29 mm on the central coast at the 1 Dec 12 UTC issue, IMS city file 0–16 mm, IMS
    warning 75–100 mm.
- **Enough rain days to decide.** Aim for about 20 days with rain at the logged stations, now 4, for rain and the
  chance of rain. At December–January frequencies that is around **mid-to-late January 2027**. The scheduled
  monthly runs of **2 Jan** and **2 Feb 2027** will cover it.
- **Before trusting an IMS chance of rain.** It needs the portal logging first (item 2), then about the same number
  of rain days after logging starts.
- **Temperature, humidity and wind.** Recheck on the 2 Jan run, with a full month in another weather regime, before
  moving the shares.

Other fix in this change: `scorecard_log.py --month M` now reads the issues of the month before too, and writes only
month M. Before, the December run overwrote the December forecasts issued in late November.

<!-- generated by source_ranking.py below this line -->

## Tables (60 log entries, 2026-11-23 13:00 to 2026-12-08 07:00 UTC, 32 stations within 3 km of a logged point)

Mean absolute error (°C, % RH, km/h; for the chance of rain, the Brier score) and bias. Δ app: the source's error minus the app's on the same rows, with a 95 % interval from resampling the valid days; halves: Δ in the first and second half of the days; stations: where the source beats the app. Rows sorted best first.

### Summary

| variable | hours | lead | n | days | best → worst (MAE) | IMS source − app [95 %], verdict |
|---|---|---|---:|---:|---|---|
| temperature | city hours | today | 2,160 | 16 | app + IMS blend (shipped) 0.99 · 50/50 app & city 1.00 · app 1.06 · ICON 1.09 · IMS city 1.14 · ECMWF 1.33 | IMS city: +0.08 [-0.04, +0.19], no clear difference |
| temperature | city hours | tomorrow | 6,000 | 15 | app + IMS blend (shipped) 1.05 · 50/50 app & city 1.05 · app 1.12 · IMS city 1.16 · ICON 1.18 · ECMWF 1.41 | IMS city: +0.04 [-0.04, +0.10], no clear difference |
| temperature | city hours | day after | 5,520 | 14 | app + IMS blend (shipped) 1.07 · 50/50 app & city 1.07 · app 1.14 · IMS city 1.17 · ICON 1.20 · ECMWF 1.46 | IMS city: +0.03 [-0.06, +0.09], no clear difference |
| temperature | INCA hours | today | 4,704 | 16 | 50/50 app & INCA 0.86 · IMS INCA 0.94 · app + IMS blend (shipped) 0.94 · app 1.04 · ICON 1.09 · ECMWF 1.36 | IMS INCA: -0.10 [-0.18, -0.02], better, consistent |
| temperature | INCA hours | tomorrow | 9,504 | 15 | 50/50 app & INCA 0.93 · app + IMS blend (shipped) 0.98 · IMS INCA 1.05 · app 1.07 · ICON 1.12 · ECMWF 1.41 | IMS INCA: -0.02 [-0.12, +0.08], no clear difference |
| temperature | INCA hours | day after | 8,736 | 14 | 50/50 app & INCA 0.97 · app + IMS blend (shipped) 1.02 · IMS INCA 1.10 · app 1.11 · ICON 1.16 · ECMWF 1.49 | IMS INCA: -0.01 [-0.09, +0.07], no clear difference |
| temperature | city and INCA hours | today | 432 | 16 | mean of city & INCA 0.83 · app + IMS blend (shipped) 0.90 · IMS INCA 0.97 · app 0.98 · ICON 1.06 · IMS city 1.06 · ECMWF 1.11 | IMS city: +0.08 [-0.03, +0.19], no clear difference; IMS INCA: -0.01 [-0.12, +0.10], no clear difference |
| temperature | city and INCA hours | tomorrow | 1,200 | 15 | mean of city & INCA 0.83 · app + IMS blend (shipped) 0.92 · IMS INCA 1.01 · app 1.02 · IMS city 1.08 · ICON 1.08 · ECMWF 1.20 | IMS city: +0.06 [-0.02, +0.13], no clear difference; IMS INCA: -0.01 [-0.11, +0.10], no clear difference |
| temperature | city and INCA hours | day after | 1,104 | 14 | mean of city & INCA 0.84 · app + IMS blend (shipped) 0.96 · IMS INCA 1.03 · app 1.06 · IMS city 1.09 · ICON 1.11 · ECMWF 1.25 | IMS city: +0.03 [-0.04, +0.09], no clear difference; IMS INCA: -0.04 [-0.12, +0.05], no clear difference |
| temperature | IMS hourly hours | today | 3,330 | 7 | app + IMS blend (shipped) 0.86 · 50/50 app & IMS hourly 0.90 · app 0.91 · ICON 0.95 · IMS city hourly 1.08 · ECMWF 1.11 | IMS city hourly: +0.17 [+0.07, +0.27], worse, consistent |
| temperature | IMS hourly hours | tomorrow | 8,460 | 7 | app + IMS blend (shipped) 0.88 · 50/50 app & IMS hourly 0.91 · app 0.92 · ICON 0.95 · IMS city hourly 1.06 · ECMWF 1.11 | IMS city hourly: +0.14 [+0.03, +0.20], worse, consistent |
| temperature | IMS hourly hours | day after | 7,020 | 6 | app + IMS blend (shipped) 0.88 · 50/50 app & IMS hourly 0.92 · app 0.93 · ICON 0.93 · IMS city hourly 1.06 · ECMWF 1.13 | IMS city hourly: +0.14 [+0.08, +0.18], worse, consistent |
| temperature | MET hours | today | 4,320 | 7 | 50/50 app & MET 0.79 · app + IMS blend (shipped) 0.83 · app 0.86 · ICON 0.90 · MET Norway 0.99 · ECMWF 1.05 | MET Norway: +0.13 [+0.05, +0.24], worse, consistent |
| temperature | MET hours | tomorrow | 6,300 | 6 | 50/50 app & MET 0.82 · app + IMS blend (shipped) 0.85 · app 0.88 · ICON 0.90 · MET Norway 1.04 · ECMWF 1.09 | MET Norway: +0.16 [+0.10, +0.22], worse, consistent |
| temperature | MET hours | day after | 4,260 | 5 | 50/50 app & MET 0.81 · app + IMS blend (shipped) 0.87 · app 0.92 · ICON 0.94 · MET Norway 1.04 · ECMWF 1.11 | MET Norway: +0.13 [+0.09, +0.17], too few days (5) |
| humidity | city hours | today | 2,160 | 16 | app + IMS blend (shipped) 6.17 · 50/50 app & city 6.31 · app 6.49 · ICON 6.89 · IMS city 7.78 · ECMWF 8.39 | IMS city: +1.29 [-0.30, +2.70], no clear difference |
| humidity | city hours | tomorrow | 6,000 | 15 | app + IMS blend (shipped) 6.92 · 50/50 app & city 6.95 · app 7.21 · ICON 7.61 · IMS city 8.12 · ECMWF 8.61 | IMS city: +0.90 [+0.09, +1.76], worse, not in both halves |
| humidity | city hours | day after | 5,520 | 14 | app + IMS blend (shipped) 7.38 · 50/50 app & city 7.43 · app 7.64 · ICON 8.13 · IMS city 8.57 · ECMWF 8.93 | IMS city: +0.94 [+0.21, +1.65], worse, not in both halves |
| humidity | INCA hours | today | 4,704 | 16 | 50/50 app & INCA 6.13 · app + IMS blend (shipped) 6.33 · app 6.53 · ICON 7.11 · IMS INCA 7.12 · ECMWF 7.60 | IMS INCA: +0.59 [-0.22, +1.37], no clear difference |
| humidity | INCA hours | tomorrow | 9,504 | 15 | app + IMS blend (shipped) 6.72 · app 6.85 · 50/50 app & INCA 6.87 · ICON 7.35 · ECMWF 7.64 · IMS INCA 8.08 | IMS INCA: +1.24 [+0.35, +2.04], worse, consistent |
| humidity | INCA hours | day after | 8,736 | 14 | 50/50 app & INCA 7.45 · app + IMS blend (shipped) 7.46 · app 7.55 · ICON 8.08 · ECMWF 8.22 · IMS INCA 8.53 | IMS INCA: +0.98 [+0.19, +1.76], worse, consistent |
| humidity | city and INCA hours | today | 432 | 16 | app + IMS blend (shipped) 6.00 · app 6.17 · mean of city & INCA 6.68 · ICON 6.85 · ECMWF 6.92 · IMS INCA 7.57 · IMS city 7.79 | IMS city: +1.62 [+0.41, +2.64], worse, consistent; IMS INCA: +1.40 [+0.28, +2.50], worse, consistent |
| humidity | city and INCA hours | tomorrow | 1,200 | 15 | app + IMS blend (shipped) 6.24 · app 6.41 · mean of city & INCA 6.82 · ICON 6.92 · ECMWF 6.98 · IMS city 7.94 · IMS INCA 7.98 | IMS city: +1.53 [+0.67, +2.36], worse, consistent; IMS INCA: +1.57 [+0.45, +2.57], worse, consistent |
| humidity | city and INCA hours | day after | 1,104 | 14 | app + IMS blend (shipped) 6.83 · app 6.95 · mean of city & INCA 7.23 · ICON 7.48 · ECMWF 7.49 · IMS INCA 8.19 · IMS city 8.57 | IMS city: +1.62 [+0.88, +2.36], worse, consistent; IMS INCA: +1.24 [+0.27, +2.40], worse, consistent |
| humidity | IMS hourly hours | today | 3,330 | 7 | app + IMS blend (shipped) 6.28 · app 6.32 · 50/50 app & IMS hourly 6.78 · ICON 6.88 · ECMWF 7.35 · IMS city hourly 8.73 | IMS city hourly: +2.41 [+1.04, +3.70], worse, consistent |
| humidity | IMS hourly hours | tomorrow | 8,460 | 7 | app + IMS blend (shipped) 6.63 · app 6.69 · 50/50 app & IMS hourly 6.96 · ICON 7.15 · ECMWF 7.17 · IMS city hourly 8.61 | IMS city hourly: +1.92 [+0.97, +2.93], worse, consistent |
| humidity | IMS hourly hours | day after | 7,020 | 6 | app + IMS blend (shipped) 6.82 · app 6.83 · ECMWF 7.07 · ICON 7.21 · 50/50 app & IMS hourly 7.24 · IMS city hourly 9.04 | IMS city hourly: +2.21 [+1.50, +3.30], worse, consistent |
| humidity | MET hours | today | 4,320 | 7 | 50/50 app & MET 5.34 · app + IMS blend (shipped) 5.95 · app 5.97 · MET Norway 6.01 · ICON 6.51 · ECMWF 6.71 | MET Norway: +0.05 [-0.42, +0.65], no clear difference |
| humidity | MET hours | tomorrow | 6,300 | 6 | 50/50 app & MET 5.74 · MET Norway 6.36 · app 6.47 · app + IMS blend (shipped) 6.48 · ICON 6.84 · ECMWF 6.99 | MET Norway: -0.10 [-0.47, +0.36], no clear difference |
| humidity | MET hours | day after | 4,260 | 5 | 50/50 app & MET 5.74 · MET Norway 6.18 · app + IMS blend (shipped) 6.67 · app 6.75 · ECMWF 6.98 · ICON 7.19 | MET Norway: -0.57 [-0.90, -0.19], too few days (5) |
| wind | city hours | today | 1,862 | 16 | app + IMS blend (shipped) 4.39 · 50/50 app & city 4.41 · IMS city 4.69 · app 4.83 · ICON 5.08 · ECMWF 5.39 | IMS city: -0.14 [-0.69, +0.45], no clear difference |
| wind | city hours | tomorrow | 5,172 | 15 | app + IMS blend (shipped) 4.58 · 50/50 app & city 4.59 · IMS city 4.80 · app 5.08 · ICON 5.30 · ECMWF 5.64 | IMS city: -0.28 [-0.78, +0.24], no clear difference |
| wind | city hours | day after | 4,756 | 14 | app + IMS blend (shipped) 4.82 · 50/50 app & city 4.85 · IMS city 5.09 · app 5.29 · ICON 5.49 · ECMWF 5.85 | IMS city: -0.20 [-0.71, +0.36], no clear difference |
| wind | INCA hours | today | 4,047 | 16 | IMS INCA 4.45 · 50/50 app & INCA 4.78 · app + IMS blend (shipped) 5.26 · app 6.16 · ICON 6.32 · ECMWF 6.72 | IMS INCA: -1.71 [-2.25, -1.20], better, consistent |
| wind | INCA hours | tomorrow | 8,168 | 15 | IMS INCA 4.69 · 50/50 app & INCA 4.98 · app + IMS blend (shipped) 5.32 · app 6.16 · ICON 6.32 · ECMWF 6.63 | IMS INCA: -1.47 [-1.94, -1.02], better, consistent |
| wind | INCA hours | day after | 7,496 | 14 | IMS INCA 4.92 · 50/50 app & INCA 5.21 · app + IMS blend (shipped) 5.55 · app 6.37 · ICON 6.50 · ECMWF 6.91 | IMS INCA: -1.45 [-1.97, -0.95], better, consistent |
| wind | city and INCA hours | today | 350 | 16 | mean of city & INCA 4.02 · IMS INCA 4.03 · app + IMS blend (shipped) 4.59 · IMS city 4.71 · app 5.32 · ICON 5.59 · ECMWF 5.94 | IMS city: -0.61 [-1.30, +0.03], no clear difference; IMS INCA: -1.29 [-1.76, -0.79], better, consistent |
| wind | city and INCA hours | tomorrow | 972 | 15 | IMS INCA 4.18 · mean of city & INCA 4.22 · IMS city 4.90 · app + IMS blend (shipped) 4.91 · app 5.64 · ICON 5.89 · ECMWF 6.16 | IMS city: -0.74 [-1.30, -0.19], better, consistent; IMS INCA: -1.47 [-1.83, -1.14], better, consistent |
| wind | city and INCA hours | day after | 892 | 14 | IMS INCA 4.30 · mean of city & INCA 4.45 · app + IMS blend (shipped) 5.11 · IMS city 5.20 · app 5.85 · ICON 6.04 · ECMWF 6.37 | IMS city: -0.65 [-1.26, -0.05], better, consistent; IMS INCA: -1.55 [-1.92, -1.18], better, consistent |
| wind | IMS hourly hours | today | 2,861 | 7 | app + IMS blend (shipped) 5.20 · 50/50 app & IMS hourly 5.31 · IMS city hourly 5.54 · app 5.83 · ICON 6.18 · ECMWF 6.30 | IMS city hourly: -0.29 [-0.86, +0.17], no clear difference |
| wind | IMS hourly hours | tomorrow | 7,258 | 7 | app + IMS blend (shipped) 5.26 · 50/50 app & IMS hourly 5.40 · app 5.80 · IMS city hourly 5.85 · ICON 6.09 · ECMWF 6.30 | IMS city hourly: +0.04 [-0.70, +0.67], no clear difference |
| wind | IMS hourly hours | day after | 6,010 | 6 | app + IMS blend (shipped) 5.48 · 50/50 app & IMS hourly 5.63 · app 5.96 · IMS city hourly 6.08 · ICON 6.32 · ECMWF 6.43 | IMS city hourly: +0.12 [-0.72, +0.86], no clear difference |
| wind | MET hours | today | 3,700 | 7 | app + IMS blend (shipped) 5.23 · app 5.80 · ICON 6.07 · 50/50 app & MET 6.13 · ECMWF 6.24 · MET Norway 7.40 | MET Norway: +1.59 [+0.84, +2.37], worse, consistent |
| wind | MET hours | tomorrow | 5,386 | 6 | app + IMS blend (shipped) 5.28 · app 5.80 · ICON 6.04 · 50/50 app & MET 6.37 · ECMWF 6.40 · MET Norway 7.81 | MET Norway: +2.01 [+1.40, +2.51], worse, consistent |
| wind | MET hours | day after | 3,632 | 5 | app + IMS blend (shipped) 5.56 · app 6.00 · ICON 6.22 · ECMWF 6.60 · 50/50 app & MET 6.66 · MET Norway 8.19 | MET Norway: +2.18 [+1.68, +2.65], too few days (5) |
| gust | all logged hours | today | 16,452 | 16 | app 6.39 · ICON 7.27 · ECMWF 7.71 | – |
| gust | all logged hours | tomorrow | 33,228 | 15 | app 6.78 · ICON 7.65 · ECMWF 8.00 | – |
| gust | all logged hours | day after | 30,540 | 14 | app 7.17 · ICON 8.12 · ECMWF 8.38 | – |
| gust | IMS hourly hours | today | 2,887 | 8 | IMS city hourly 7.19 · app 7.46 · ECMWF 8.79 · ICON 8.80 | IMS city hourly: -0.27 [-0.73, +0.18], no clear difference |
| gust | IMS hourly hours | tomorrow | 7,310 | 7 | app 7.62 · IMS city hourly 7.68 · ECMWF 8.79 · ICON 8.82 | IMS city hourly: +0.06 [-0.71, +0.80], no clear difference |
| gust | IMS hourly hours | day after | 6,062 | 6 | IMS city hourly 7.88 · app 8.19 · ECMWF 9.01 · ICON 9.57 | IMS city hourly: -0.31 [-1.21, +0.34], no clear difference |

### temperature, city hours, today (n = 2,160, 30 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 0.988 | -0.05 | -0.072 [-0.103, -0.042] | -0.105 / -0.036 | 24/30 | better, consistent |
| 50/50 app & city | 0.999 | -0.05 | -0.062 [-0.130, -0.001] | -0.118 / +0.001 | 18/30 | better, not in both halves |
| app | 1.060 | -0.05 | reference | | | |
| ICON | 1.095 | -0.14 | +0.035 [+0.021, +0.049] | +0.028 / +0.042 | 7/30 | worse, consistent |
| IMS city | 1.142 | -0.05 | +0.082 [-0.043, +0.194] | -0.007 / +0.182 | 10/30 | no clear difference |
| ECMWF | 1.331 | -0.62 | +0.270 [+0.185, +0.359] | +0.368 / +0.161 | 4/30 | worse, consistent |

### temperature, city hours, tomorrow (n = 6,000, 30 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 1.046 | +0.00 | -0.074 [-0.096, -0.053] | -0.099 / -0.044 | 24/30 | better, consistent |
| 50/50 app & city | 1.051 | +0.00 | -0.069 [-0.111, -0.032] | -0.110 / -0.020 | 18/30 | better, consistent |
| app | 1.120 | +0.01 | reference | | | |
| IMS city | 1.158 | -0.00 | +0.038 [-0.037, +0.098] | -0.020 / +0.106 | 12/30 | no clear difference |
| ICON | 1.177 | -0.23 | +0.057 [+0.034, +0.081] | +0.082 / +0.028 | 8/30 | worse, consistent |
| ECMWF | 1.411 | -0.66 | +0.291 [+0.220, +0.360] | +0.394 / +0.170 | 4/30 | worse, consistent |

### temperature, city hours, day after (n = 5,520, 30 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 1.066 | +0.04 | -0.077 [-0.100, -0.057] | -0.096 / -0.055 | 25/30 | better, consistent |
| 50/50 app & city | 1.069 | +0.04 | -0.073 [-0.122, -0.038] | -0.107 / -0.037 | 20/30 | better, consistent |
| app | 1.142 | +0.07 | reference | | | |
| IMS city | 1.167 | -0.00 | +0.025 [-0.063, +0.092] | -0.023 / +0.077 | 14/30 | no clear difference |
| ICON | 1.200 | -0.26 | +0.057 [+0.025, +0.087] | +0.100 / +0.011 | 10/30 | worse, consistent |
| ECMWF | 1.457 | -0.79 | +0.315 [+0.230, +0.396] | +0.440 / +0.179 | 2/30 | worse, consistent |

### temperature, INCA hours, today (n = 4,704, 8 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 0.865 | -0.22 | -0.176 [-0.218, -0.129] | -0.160 / -0.194 | 8/8 | better, consistent |
| IMS INCA | 0.937 | -0.26 | -0.104 [-0.180, -0.016] | -0.070 / -0.140 | 4/8 | better, consistent |
| app + IMS blend (shipped) | 0.942 | -0.19 | -0.099 [-0.111, -0.085] | -0.086 / -0.113 | 7/8 | better, consistent |
| app | 1.041 | -0.18 | reference | | | |
| ICON | 1.091 | -0.25 | +0.051 [+0.036, +0.065] | +0.034 / +0.068 | 1/8 | worse, consistent |
| ECMWF | 1.363 | -0.74 | +0.322 [+0.227, +0.426] | +0.445 / +0.187 | 0/8 | worse, consistent |

### temperature, INCA hours, tomorrow (n = 9,504, 8 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 0.934 | -0.23 | -0.136 [-0.189, -0.082] | -0.127 / -0.146 | 6/8 | better, consistent |
| app + IMS blend (shipped) | 0.983 | -0.11 | -0.086 [-0.109, -0.062] | -0.069 / -0.107 | 7/8 | better, consistent |
| IMS INCA | 1.050 | -0.39 | -0.020 [-0.116, +0.080] | -0.037 / +0.000 | 4/8 | no clear difference |
| app | 1.070 | -0.06 | reference | | | |
| ICON | 1.122 | -0.26 | +0.052 [+0.032, +0.074] | +0.058 / +0.045 | 3/8 | worse, consistent |
| ECMWF | 1.410 | -0.72 | +0.340 [+0.236, +0.442] | +0.484 / +0.168 | 0/8 | worse, consistent |

### temperature, INCA hours, day after (n = 8,736, 8 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 0.967 | -0.25 | -0.147 [-0.190, -0.103] | -0.140 / -0.155 | 6/8 | better, consistent |
| app + IMS blend (shipped) | 1.021 | -0.10 | -0.092 [-0.108, -0.076] | -0.078 / -0.108 | 8/8 | better, consistent |
| IMS INCA | 1.104 | -0.48 | -0.010 [-0.089, +0.069] | -0.037 / +0.021 | 4/8 | no clear difference |
| app | 1.113 | -0.02 | reference | | | |
| ICON | 1.161 | -0.30 | +0.048 [+0.018, +0.077] | +0.072 / +0.021 | 3/8 | worse, consistent |
| ECMWF | 1.487 | -0.85 | +0.373 [+0.257, +0.494] | +0.520 / +0.209 | 0/8 | worse, consistent |

### temperature, city and INCA hours, today (n = 432, 6 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 0.835 | -0.19 | -0.145 [-0.218, -0.070] | -0.062 / -0.237 | 4/6 | better, consistent |
| app + IMS blend (shipped) | 0.895 | -0.06 | -0.085 [-0.107, -0.064] | -0.077 / -0.094 | 6/6 | better, consistent |
| IMS INCA | 0.969 | -0.23 | -0.011 [-0.123, +0.100] | +0.106 / -0.142 | 3/6 | no clear difference |
| app | 0.980 | -0.01 | reference | | | |
| ICON | 1.056 | -0.13 | +0.076 [+0.057, +0.095] | +0.063 / +0.091 | 0/6 | worse, consistent |
| IMS city | 1.063 | -0.16 | +0.083 [-0.029, +0.192] | +0.172 / -0.017 | 2/6 | no clear difference |
| ECMWF | 1.112 | -0.44 | +0.132 [-0.023, +0.276] | +0.315 / -0.073 | 1/6 | no clear difference |

### temperature, city and INCA hours, tomorrow (n = 1,200, 6 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 0.834 | -0.17 | -0.186 [-0.257, -0.121] | -0.143 / -0.237 | 5/6 | better, consistent |
| app + IMS blend (shipped) | 0.918 | +0.04 | -0.102 [-0.123, -0.078] | -0.095 / -0.111 | 6/6 | better, consistent |
| IMS INCA | 1.012 | -0.30 | -0.008 [-0.114, +0.105] | -0.049 / +0.040 | 2/6 | no clear difference |
| app | 1.020 | +0.12 | reference | | | |
| IMS city | 1.077 | -0.05 | +0.057 [-0.021, +0.129] | +0.080 / +0.031 | 1/6 | no clear difference |
| ICON | 1.079 | -0.16 | +0.059 [+0.030, +0.085] | +0.063 / +0.054 | 3/6 | worse, consistent |
| ECMWF | 1.201 | -0.36 | +0.180 [+0.041, +0.312] | +0.391 / -0.067 | 1/6 | worse, not in both halves |

### temperature, city and INCA hours, day after (n = 1,104, 6 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 0.843 | -0.19 | -0.219 [-0.275, -0.161] | -0.203 / -0.236 | 6/6 | better, consistent |
| app + IMS blend (shipped) | 0.956 | +0.08 | -0.106 [-0.125, -0.086] | -0.099 / -0.114 | 6/6 | better, consistent |
| IMS INCA | 1.026 | -0.36 | -0.036 [-0.120, +0.054] | -0.070 / +0.002 | 3/6 | no clear difference |
| app | 1.062 | +0.20 | reference | | | |
| IMS city | 1.089 | -0.03 | +0.027 [-0.044, +0.091] | +0.026 / +0.027 | 3/6 | no clear difference |
| ICON | 1.109 | -0.18 | +0.047 [+0.006, +0.091] | +0.080 / +0.011 | 3/6 | worse, consistent |
| ECMWF | 1.247 | -0.47 | +0.185 [+0.040, +0.336] | +0.391 / -0.040 | 0/6 | worse, not in both halves |

### temperature, IMS hourly hours, today (n = 3,330, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 0.860 | +0.14 | -0.048 [-0.081, -0.014] | -0.060 / -0.035 | 20/30 | better, consistent |
| 50/50 app & IMS hourly | 0.897 | +0.30 | -0.011 [-0.064, +0.043] | -0.029 / +0.007 | 14/30 | no clear difference |
| app | 0.908 | +0.08 | reference | | | |
| ICON | 0.947 | +0.02 | +0.039 [+0.028, +0.050] | +0.037 / +0.041 | 10/30 | worse, consistent |
| IMS city hourly | 1.081 | +0.52 | +0.173 [+0.068, +0.271] | +0.117 / +0.232 | 6/30 | worse, consistent |
| ECMWF | 1.109 | -0.47 | +0.201 [+0.112, +0.298] | +0.246 / +0.154 | 10/30 | worse, consistent |

### temperature, IMS hourly hours, tomorrow (n = 8,460, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 0.880 | +0.27 | -0.042 [-0.078, -0.012] | -0.050 / -0.030 | 16/30 | better, consistent |
| 50/50 app & IMS hourly | 0.909 | +0.37 | -0.013 [-0.068, +0.024] | -0.016 / -0.010 | 15/30 | no clear difference |
| app | 0.922 | +0.21 | reference | | | |
| ICON | 0.951 | +0.08 | +0.029 [+0.015, +0.046] | +0.031 / +0.025 | 11/30 | worse, consistent |
| IMS city hourly | 1.062 | +0.53 | +0.140 [+0.031, +0.204] | +0.121 / +0.167 | 8/30 | worse, consistent |
| ECMWF | 1.110 | -0.58 | +0.188 [+0.130, +0.243] | +0.206 / +0.162 | 10/30 | worse, consistent |

### temperature, IMS hourly hours, day after (n = 7,020, 30 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 0.883 | +0.33 | -0.042 [-0.057, -0.027] | -0.044 / -0.040 | 21/30 | better, consistent |
| 50/50 app & IMS hourly | 0.916 | +0.41 | -0.009 [-0.041, +0.018] | +0.011 / -0.030 | 16/30 | no clear difference |
| app | 0.925 | +0.31 | reference | | | |
| ICON | 0.928 | +0.08 | +0.003 [-0.017, +0.030] | -0.002 / +0.008 | 14/30 | no clear difference |
| IMS city hourly | 1.063 | +0.52 | +0.139 [+0.084, +0.184] | +0.168 / +0.108 | 9/30 | worse, consistent |
| ECMWF | 1.131 | -0.67 | +0.207 [+0.171, +0.255] | +0.216 / +0.197 | 11/30 | worse, consistent |

### temperature, MET hours, today (n = 4,320, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & MET | 0.790 | -0.16 | -0.068 [-0.138, +0.024] | -0.026 / -0.117 | 20/30 | no clear difference |
| app + IMS blend (shipped) | 0.831 | +0.26 | -0.027 [-0.060, +0.005] | -0.025 / -0.029 | 16/30 | no clear difference |
| app | 0.858 | +0.15 | reference | | | |
| ICON | 0.895 | +0.12 | +0.037 [+0.031, +0.044] | +0.031 / +0.044 | 10/30 | worse, consistent |
| MET Norway | 0.987 | -0.47 | +0.129 [+0.049, +0.243] | +0.196 / +0.049 | 11/30 | worse, consistent |
| ECMWF | 1.049 | -0.57 | +0.192 [+0.097, +0.318] | +0.281 / +0.086 | 11/30 | worse, consistent |

### temperature, MET hours, tomorrow (n = 6,300, 30 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & MET | 0.818 | -0.17 | -0.062 [-0.103, -0.029] | -0.051 / -0.072 | 21/30 | better, consistent |
| app + IMS blend (shipped) | 0.851 | +0.24 | -0.029 [-0.049, -0.007] | -0.029 / -0.029 | 16/30 | better, consistent |
| app | 0.880 | +0.16 | reference | | | |
| ICON | 0.903 | -0.02 | +0.023 [+0.000, +0.046] | +0.019 / +0.026 | 14/30 | no clear difference |
| MET Norway | 1.040 | -0.51 | +0.159 [+0.102, +0.221] | +0.201 / +0.124 | 12/30 | worse, consistent |
| ECMWF | 1.092 | -0.61 | +0.211 [+0.146, +0.264] | +0.229 / +0.196 | 10/30 | worse, consistent |

### temperature, MET hours, day after (n = 4,260, 30 stations, 5 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & MET | 0.814 | -0.17 | -0.103 [-0.154, -0.047] | -0.151 / -0.029 | 21/30 | too few days (5) |
| app + IMS blend (shipped) | 0.872 | +0.27 | -0.045 [-0.063, -0.025] | -0.050 / -0.036 | 18/30 | too few days (5) |
| app | 0.916 | +0.24 | reference | | | |
| ICON | 0.938 | +0.02 | +0.021 [-0.011, +0.060] | -0.010 / +0.070 | 14/30 | too few days (5) |
| MET Norway | 1.043 | -0.58 | +0.127 [+0.086, +0.168] | +0.097 / +0.173 | 12/30 | too few days (5) |
| ECMWF | 1.111 | -0.67 | +0.195 [+0.136, +0.255] | +0.145 / +0.271 | 12/30 | too few days (5) |

### humidity, city hours, today (n = 2,160, 30 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.171 | +0.73 | -0.320 [-0.622, -0.033] | -0.600 / -0.008 | 21/30 | better, consistent |
| 50/50 app & city | 6.306 | +0.50 | -0.185 [-0.968, +0.518] | -0.883 / +0.595 | 19/30 | no clear difference |
| app | 6.491 | +0.89 | reference | | | |
| ICON | 6.886 | +0.25 | +0.395 [+0.209, +0.567] | +0.235 / +0.575 | 4/30 | worse, consistent |
| IMS city | 7.784 | +0.12 | +1.293 [-0.299, +2.704] | +0.017 / +2.719 | 7/30 | no clear difference |
| ECMWF | 8.390 | +2.71 | +1.899 [+1.177, +2.587] | +2.756 / +0.941 | 3/30 | worse, consistent |

### humidity, city hours, tomorrow (n = 6,000, 30 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.916 | +0.64 | -0.299 [-0.466, -0.125] | -0.478 / -0.090 | 24/30 | better, consistent |
| 50/50 app & city | 6.953 | +0.26 | -0.261 [-0.690, +0.166] | -0.780 / +0.347 | 16/30 | no clear difference |
| app | 7.215 | +0.88 | reference | | | |
| ICON | 7.608 | +1.03 | +0.393 [+0.282, +0.517] | +0.337 / +0.459 | 3/30 | worse, consistent |
| IMS city | 8.115 | -0.37 | +0.900 [+0.087, +1.761] | -0.157 / +2.141 | 6/30 | worse, not in both halves |
| ECMWF | 8.609 | +2.79 | +1.394 [+0.691, +2.104] | +2.160 / +0.496 | 4/30 | worse, consistent |

### humidity, city hours, day after (n = 5,520, 30 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 7.375 | +0.25 | -0.262 [-0.408, -0.109] | -0.407 / -0.104 | 22/30 | better, consistent |
| 50/50 app & city | 7.430 | -0.21 | -0.208 [-0.566, +0.144] | -0.624 / +0.246 | 18/30 | no clear difference |
| app | 7.638 | +0.55 | reference | | | |
| ICON | 8.128 | +1.01 | +0.490 [+0.366, +0.623] | +0.522 / +0.456 | 3/30 | worse, consistent |
| IMS city | 8.575 | -0.97 | +0.937 [+0.207, +1.648] | -0.074 / +2.040 | 7/30 | worse, not in both halves |
| ECMWF | 8.933 | +3.06 | +1.295 [+0.624, +2.060] | +2.167 / +0.344 | 6/30 | worse, consistent |

### humidity, INCA hours, today (n = 4,704, 8 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 6.129 | -0.39 | -0.401 [-0.782, -0.014] | -0.026 / -0.816 | 6/8 | better, consistent |
| app + IMS blend (shipped) | 6.328 | +0.57 | -0.201 [-0.371, -0.034] | -0.212 / -0.190 | 5/8 | better, consistent |
| app | 6.530 | +0.53 | reference | | | |
| ICON | 7.110 | -0.07 | +0.580 [+0.381, +0.777] | +0.367 / +0.817 | 0/8 | worse, consistent |
| IMS INCA | 7.118 | -1.31 | +0.588 [-0.217, +1.368] | +1.507 / -0.429 | 1/8 | no clear difference |
| ECMWF | 7.597 | +2.37 | +1.067 [+0.253, +1.940] | +2.206 / -0.195 | 1/8 | worse, not in both halves |

### humidity, INCA hours, tomorrow (n = 9,504, 8 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.725 | +0.05 | -0.121 [-0.241, -0.008] | -0.149 / -0.088 | 4/8 | better, consistent |
| app | 6.846 | +0.10 | reference | | | |
| 50/50 app & INCA | 6.872 | -0.85 | +0.026 [-0.382, +0.395] | +0.313 / -0.319 | 5/8 | no clear difference |
| ICON | 7.350 | +0.26 | +0.503 [+0.387, +0.636] | +0.413 / +0.612 | 0/8 | worse, consistent |
| ECMWF | 7.637 | +2.19 | +0.791 [-0.171, +1.772] | +2.151 / -0.842 | 2/8 | no clear difference |
| IMS INCA | 8.083 | -1.81 | +1.237 [+0.351, +2.041] | +2.028 / +0.288 | 1/8 | worse, consistent |

### humidity, INCA hours, day after (n = 8,736, 8 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 7.445 | -0.80 | -0.105 [-0.449, +0.240] | +0.166 / -0.409 | 5/8 | no clear difference |
| app + IMS blend (shipped) | 7.456 | -0.16 | -0.094 [-0.206, +0.003] | -0.085 / -0.105 | 4/8 | no clear difference |
| app | 7.551 | -0.01 | reference | | | |
| ICON | 8.082 | +0.48 | +0.532 [+0.413, +0.647] | +0.546 / +0.516 | 0/8 | worse, consistent |
| ECMWF | 8.218 | +2.51 | +0.667 [-0.257, +1.690] | +2.031 / -0.856 | 2/8 | no clear difference |
| IMS INCA | 8.528 | -1.60 | +0.978 [+0.188, +1.759] | +1.786 / +0.075 | 3/8 | worse, consistent |

### humidity, city and INCA hours, today (n = 432, 6 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.002 | +0.04 | -0.166 [-0.483, +0.128] | -0.281 / -0.037 | 3/6 | no clear difference |
| app | 6.168 | -0.16 | reference | | | |
| mean of city & INCA | 6.679 | -0.77 | +0.511 [-0.196, +1.066] | +0.733 / +0.264 | 1/6 | no clear difference |
| ICON | 6.847 | -0.87 | +0.679 [+0.391, +0.953] | +0.430 / +0.958 | 0/6 | worse, consistent |
| ECMWF | 6.919 | +1.93 | +0.751 [-0.439, +2.005] | +2.290 / -0.969 | 1/6 | no clear difference |
| IMS INCA | 7.567 | -2.35 | +1.399 [+0.284, +2.500] | +2.645 / +0.007 | 0/6 | worse, consistent |
| IMS city | 7.792 | +0.81 | +1.624 [+0.405, +2.637] | +1.891 / +1.326 | 1/6 | worse, consistent |

### humidity, city and INCA hours, tomorrow (n = 1,200, 6 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.243 | -0.42 | -0.165 [-0.332, -0.005] | -0.271 / -0.040 | 4/6 | better, consistent |
| app | 6.408 | -0.45 | reference | | | |
| mean of city & INCA | 6.823 | -1.61 | +0.415 [-0.252, +0.999] | +0.489 / +0.327 | 2/6 | no clear difference |
| ICON | 6.924 | -0.27 | +0.516 [+0.403, +0.644] | +0.434 / +0.612 | 0/6 | worse, consistent |
| ECMWF | 6.979 | +1.33 | +0.571 [-0.443, +1.641] | +2.181 / -1.319 | 2/6 | no clear difference |
| IMS city | 7.942 | -0.29 | +1.534 [+0.672, +2.361] | +1.113 / +2.028 | 0/6 | worse, consistent |
| IMS INCA | 7.978 | -2.94 | +1.570 [+0.447, +2.567] | +2.534 / +0.438 | 0/6 | worse, consistent |

### humidity, city and INCA hours, day after (n = 1,104, 6 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.828 | -0.75 | -0.120 [-0.299, +0.028] | -0.168 / -0.067 | 5/6 | no clear difference |
| app | 6.948 | -0.67 | reference | | | |
| mean of city & INCA | 7.229 | -2.02 | +0.282 [-0.145, +0.701] | +0.279 / +0.284 | 2/6 | no clear difference |
| ICON | 7.481 | -0.12 | +0.533 [+0.329, +0.733] | +0.559 / +0.505 | 0/6 | worse, consistent |
| ECMWF | 7.487 | +1.51 | +0.540 [-0.603, +1.637] | +2.105 / -1.167 | 2/6 | no clear difference |
| IMS INCA | 8.192 | -2.95 | +1.244 [+0.272, +2.398] | +2.250 / +0.147 | 1/6 | worse, consistent |
| IMS city | 8.567 | -1.09 | +1.619 [+0.880, +2.358] | +1.158 / +2.122 | 0/6 | worse, consistent |

### humidity, IMS hourly hours, today (n = 3,330, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.281 | -0.74 | -0.039 [-0.218, +0.115] | -0.026 / -0.054 | 14/30 | no clear difference |
| app | 6.320 | +0.10 | reference | | | |
| 50/50 app & IMS hourly | 6.779 | -2.39 | +0.459 [-0.104, +0.933] | +0.331 / +0.594 | 8/30 | no clear difference |
| ICON | 6.880 | -0.39 | +0.559 [+0.415, +0.683] | +0.555 / +0.564 | 4/30 | worse, consistent |
| ECMWF | 7.352 | +0.85 | +1.031 [+0.689, +1.381] | +0.986 / +1.079 | 8/30 | worse, consistent |
| IMS city hourly | 8.726 | -4.88 | +2.406 [+1.038, +3.702] | +1.797 / +3.049 | 5/30 | worse, consistent |

### humidity, IMS hourly hours, tomorrow (n = 8,460, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.631 | -1.26 | -0.062 [-0.191, +0.083] | -0.165 / +0.091 | 16/30 | no clear difference |
| app | 6.693 | -0.40 | reference | | | |
| 50/50 app & IMS hourly | 6.956 | -2.59 | +0.263 [-0.071, +0.617] | -0.079 / +0.767 | 10/30 | no clear difference |
| ICON | 7.148 | -0.39 | +0.455 [+0.306, +0.596] | +0.432 / +0.489 | 4/30 | worse, consistent |
| ECMWF | 7.170 | +1.67 | +0.478 [+0.103, +0.863] | +0.463 / +0.499 | 8/30 | worse, consistent |
| IMS city hourly | 8.612 | -4.78 | +1.919 [+0.967, +2.927] | +0.946 / +3.352 | 5/30 | worse, consistent |

### humidity, IMS hourly hours, day after (n = 7,020, 30 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.821 | -2.06 | -0.009 [-0.102, +0.090] | -0.043 / +0.027 | 13/30 | no clear difference |
| app | 6.830 | -1.13 | reference | | | |
| ECMWF | 7.071 | +2.14 | +0.241 [-0.224, +0.777] | +0.129 / +0.358 | 13/30 | no clear difference |
| ICON | 7.210 | -0.84 | +0.381 [+0.274, +0.505] | +0.325 / +0.439 | 6/30 | worse, consistent |
| 50/50 app & IMS hourly | 7.237 | -3.40 | +0.407 [+0.220, +0.598] | +0.263 / +0.558 | 10/30 | worse, consistent |
| IMS city hourly | 9.037 | -5.67 | +2.208 [+1.498, +3.300] | +1.541 / +2.909 | 6/30 | worse, consistent |

### humidity, MET hours, today (n = 4,320, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & MET | 5.343 | +0.55 | -0.624 [-0.926, -0.231] | -0.406 / -0.881 | 24/30 | better, consistent |
| app + IMS blend (shipped) | 5.953 | -1.22 | -0.014 [-0.196, +0.145] | -0.059 / +0.039 | 15/30 | no clear difference |
| app | 5.967 | -0.16 | reference | | | |
| MET Norway | 6.012 | +1.26 | +0.046 [-0.417, +0.646] | +0.441 / -0.421 | 13/30 | no clear difference |
| ICON | 6.506 | -0.62 | +0.539 [+0.350, +0.708] | +0.414 / +0.687 | 4/30 | worse, consistent |
| ECMWF | 6.711 | +1.62 | +0.744 [+0.463, +1.185] | +0.944 / +0.508 | 10/30 | worse, consistent |

### humidity, MET hours, tomorrow (n = 6,300, 30 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & MET | 5.737 | +0.60 | -0.729 [-0.963, -0.425] | -0.550 / -0.879 | 22/30 | better, consistent |
| MET Norway | 6.363 | +1.52 | -0.103 [-0.468, +0.363] | +0.212 / -0.368 | 18/30 | no clear difference |
| app | 6.466 | -0.31 | reference | | | |
| app + IMS blend (shipped) | 6.483 | -1.26 | +0.017 [-0.124, +0.195] | -0.114 / +0.127 | 14/30 | no clear difference |
| ICON | 6.841 | -0.10 | +0.375 [+0.245, +0.524] | +0.312 / +0.428 | 5/30 | worse, consistent |
| ECMWF | 6.988 | +2.00 | +0.522 [+0.228, +0.924] | +0.550 / +0.498 | 9/30 | worse, consistent |

### humidity, MET hours, day after (n = 4,260, 30 stations, 5 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & MET | 5.744 | +0.76 | -1.005 [-1.218, -0.706] | -0.932 / -1.119 | 25/30 | too few days (5) |
| MET Norway | 6.177 | +1.95 | -0.572 [-0.899, -0.188] | -0.472 / -0.725 | 19/30 | too few days (5) |
| app + IMS blend (shipped) | 6.674 | -1.41 | -0.075 [-0.224, +0.158] | -0.042 / -0.124 | 17/30 | too few days (5) |
| app | 6.749 | -0.43 | reference | | | |
| ECMWF | 6.976 | +2.36 | +0.227 [-0.131, +0.794] | +0.203 / +0.263 | 13/30 | too few days (5) |
| ICON | 7.191 | -0.13 | +0.442 [+0.205, +0.660] | +0.294 / +0.669 | 5/30 | too few days (5) |

### wind, city hours, today (n = 1,862, 26 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 4.386 | -0.40 | -0.444 [-0.637, -0.269] | -0.478 / -0.404 | 23/26 | better, consistent |
| 50/50 app & city | 4.405 | -0.13 | -0.425 [-0.700, -0.152] | -0.554 / -0.279 | 18/26 | better, consistent |
| IMS city | 4.687 | +0.62 | -0.142 [-0.691, +0.448] | -0.523 / +0.287 | 13/26 | no clear difference |
| app | 4.830 | -0.88 | reference | | | |
| ICON | 5.084 | -0.41 | +0.254 [+0.110, +0.405] | +0.188 / +0.330 | 8/26 | worse, consistent |
| ECMWF | 5.388 | -1.58 | +0.558 [+0.348, +0.810] | +0.657 / +0.445 | 9/26 | worse, consistent |

### wind, city hours, tomorrow (n = 5,172, 26 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 4.578 | -0.46 | -0.502 [-0.662, -0.350] | -0.540 / -0.457 | 22/26 | better, consistent |
| 50/50 app & city | 4.589 | -0.17 | -0.491 [-0.739, -0.233] | -0.610 / -0.350 | 21/26 | better, consistent |
| IMS city | 4.799 | +0.69 | -0.280 [-0.779, +0.241] | -0.618 / +0.120 | 14/26 | no clear difference |
| app | 5.080 | -1.03 | reference | | | |
| ICON | 5.298 | -0.71 | +0.218 [+0.092, +0.349] | +0.162 / +0.284 | 8/26 | worse, consistent |
| ECMWF | 5.636 | -1.52 | +0.556 [+0.393, +0.715] | +0.543 / +0.572 | 6/26 | worse, consistent |

### wind, city hours, day after (n = 4,756, 26 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 4.817 | -0.41 | -0.471 [-0.655, -0.279] | -0.526 / -0.410 | 22/26 | better, consistent |
| 50/50 app & city | 4.854 | -0.11 | -0.434 [-0.699, -0.127] | -0.597 / -0.255 | 18/26 | better, consistent |
| IMS city | 5.093 | +0.75 | -0.195 [-0.715, +0.364] | -0.635 / +0.291 | 13/26 | no clear difference |
| app | 5.288 | -0.98 | reference | | | |
| ICON | 5.486 | -0.61 | +0.198 [+0.062, +0.345] | +0.117 / +0.289 | 7/26 | worse, consistent |
| ECMWF | 5.853 | -1.52 | +0.565 [+0.369, +0.783] | +0.553 / +0.578 | 8/26 | worse, consistent |

### wind, INCA hours, today (n = 4,047, 7 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.452 | -2.05 | -1.712 [-2.249, -1.196] | -1.150 / -2.356 | 6/7 | better, consistent |
| 50/50 app & INCA | 4.783 | -2.90 | -1.381 [-1.771, -1.043] | -0.937 / -1.891 | 7/7 | better, consistent |
| app + IMS blend (shipped) | 5.261 | -3.22 | -0.903 [-1.116, -0.685] | -0.690 / -1.148 | 7/7 | better, consistent |
| app | 6.164 | -3.75 | reference | | | |
| ICON | 6.318 | -3.24 | +0.154 [-0.009, +0.297] | +0.031 / +0.295 | 4/7 | no clear difference |
| ECMWF | 6.721 | -4.50 | +0.557 [+0.374, +0.754] | +0.690 / +0.403 | 2/7 | worse, consistent |

### wind, INCA hours, tomorrow (n = 8,168, 7 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.688 | -1.74 | -1.472 [-1.940, -1.025] | -0.834 / -2.269 | 6/7 | better, consistent |
| 50/50 app & INCA | 4.979 | -2.67 | -1.181 [-1.483, -0.912] | -0.744 / -1.728 | 7/7 | better, consistent |
| app + IMS blend (shipped) | 5.322 | -3.00 | -0.837 [-1.011, -0.678] | -0.628 / -1.099 | 7/7 | better, consistent |
| app | 6.160 | -3.61 | reference | | | |
| ICON | 6.324 | -3.15 | +0.164 [+0.009, +0.322] | +0.021 / +0.342 | 3/7 | worse, consistent |
| ECMWF | 6.635 | -4.29 | +0.475 [+0.305, +0.631] | +0.633 / +0.279 | 1/7 | worse, consistent |

### wind, INCA hours, day after (n = 7,496, 7 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.916 | -1.69 | -1.454 [-1.973, -0.955] | -0.775 / -2.245 | 5/7 | better, consistent |
| 50/50 app & INCA | 5.208 | -2.60 | -1.162 [-1.490, -0.859] | -0.697 / -1.704 | 6/7 | better, consistent |
| app + IMS blend (shipped) | 5.550 | -2.92 | -0.819 [-1.018, -0.642] | -0.590 / -1.086 | 7/7 | better, consistent |
| app | 6.370 | -3.52 | reference | | | |
| ICON | 6.502 | -2.98 | +0.132 [-0.042, +0.338] | +0.005 / +0.279 | 5/7 | no clear difference |
| ECMWF | 6.913 | -4.32 | +0.543 [+0.328, +0.747] | +0.642 / +0.428 | 1/7 | worse, consistent |

### wind, city and INCA hours, today (n = 350, 5 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 4.021 | -1.96 | -1.302 [-1.745, -0.839] | -1.521 / -1.043 | 5/5 | better, consistent |
| IMS INCA | 4.029 | -2.53 | -1.294 [-1.764, -0.789] | -1.226 / -1.376 | 5/5 | better, consistent |
| app + IMS blend (shipped) | 4.591 | -2.13 | -0.733 [-0.954, -0.520] | -0.704 / -0.767 | 5/5 | better, consistent |
| IMS city | 4.709 | -1.40 | -0.614 [-1.298, +0.032] | -1.126 / -0.006 | 4/5 | no clear difference |
| app | 5.323 | -2.24 | reference | | | |
| ICON | 5.590 | -1.78 | +0.267 [-0.036, +0.549] | +0.044 / +0.531 | 3/5 | no clear difference |
| ECMWF | 5.943 | -2.93 | +0.619 [+0.239, +1.015] | +0.789 / +0.418 | 2/5 | worse, consistent |

### wind, city and INCA hours, tomorrow (n = 972, 5 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.176 | -2.10 | -1.466 [-1.831, -1.138] | -1.323 / -1.645 | 4/5 | better, consistent |
| mean of city & INCA | 4.224 | -1.58 | -1.418 [-1.771, -1.057] | -1.439 / -1.391 | 5/5 | better, consistent |
| IMS city | 4.902 | -1.07 | -0.740 [-1.298, -0.194] | -1.036 / -0.369 | 4/5 | better, consistent |
| app + IMS blend (shipped) | 4.910 | -1.98 | -0.732 [-0.893, -0.571] | -0.685 / -0.790 | 5/5 | better, consistent |
| app | 5.642 | -2.25 | reference | | | |
| ICON | 5.894 | -1.88 | +0.252 [-0.044, +0.532] | +0.035 / +0.524 | 2/5 | no clear difference |
| ECMWF | 6.155 | -2.79 | +0.513 [+0.167, +0.835] | +0.696 / +0.284 | 1/5 | worse, consistent |

### wind, city and INCA hours, day after (n = 892, 5 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.300 | -1.96 | -1.546 [-1.918, -1.181] | -1.299 / -1.833 | 4/5 | better, consistent |
| mean of city & INCA | 4.450 | -1.39 | -1.396 [-1.790, -1.031] | -1.432 / -1.353 | 4/5 | better, consistent |
| app + IMS blend (shipped) | 5.114 | -1.78 | -0.731 [-0.901, -0.563] | -0.673 / -0.800 | 5/5 | better, consistent |
| IMS city | 5.201 | -0.83 | -0.645 [-1.261, -0.051] | -1.041 / -0.183 | 4/5 | better, consistent |
| app | 5.846 | -2.04 | reference | | | |
| ICON | 6.042 | -1.63 | +0.196 [-0.089, +0.468] | -0.007 / +0.433 | 2/5 | no clear difference |
| ECMWF | 6.374 | -2.67 | +0.528 [+0.216, +0.835] | +0.613 / +0.430 | 1/5 | worse, consistent |

### wind, IMS hourly hours, today (n = 2,861, 26 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.200 | +0.06 | -0.630 [-0.792, -0.449] | -0.594 / -0.669 | 21/26 | better, consistent |
| 50/50 app & IMS hourly | 5.310 | +0.34 | -0.520 [-0.794, -0.292] | -0.416 / -0.631 | 19/26 | better, consistent |
| IMS city hourly | 5.544 | +0.93 | -0.286 [-0.861, +0.174] | -0.127 / -0.457 | 14/26 | no clear difference |
| app | 5.830 | -0.25 | reference | | | |
| ICON | 6.180 | +0.28 | +0.350 [+0.150, +0.549] | +0.329 / +0.372 | 7/26 | worse, consistent |
| ECMWF | 6.303 | -1.03 | +0.473 [+0.257, +0.698] | +0.596 / +0.341 | 11/26 | worse, consistent |

### wind, IMS hourly hours, tomorrow (n = 7,258, 26 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.265 | +0.38 | -0.539 [-0.743, -0.338] | -0.451 / -0.673 | 21/26 | better, consistent |
| 50/50 app & IMS hourly | 5.403 | +0.70 | -0.402 [-0.778, -0.070] | -0.248 / -0.635 | 17/26 | better, consistent |
| app | 5.805 | -0.26 | reference | | | |
| IMS city hourly | 5.846 | +1.67 | +0.042 [-0.698, +0.666] | +0.307 / -0.360 | 12/26 | no clear difference |
| ICON | 6.095 | +0.07 | +0.290 [+0.137, +0.489] | +0.412 / +0.106 | 10/26 | worse, consistent |
| ECMWF | 6.303 | -0.75 | +0.498 [+0.328, +0.650] | +0.366 / +0.697 | 11/26 | worse, consistent |

### wind, IMS hourly hours, day after (n = 6,010, 26 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.480 | +0.86 | -0.479 [-0.737, -0.240] | -0.285 / -0.689 | 20/26 | better, consistent |
| 50/50 app & IMS hourly | 5.626 | +1.23 | -0.333 [-0.776, +0.089] | +0.009 / -0.703 | 16/26 | no clear difference |
| app | 5.959 | +0.36 | reference | | | |
| IMS city hourly | 6.079 | +2.10 | +0.119 [-0.720, +0.862] | +0.735 / -0.546 | 12/26 | no clear difference |
| ICON | 6.317 | +0.96 | +0.357 [+0.147, +0.669] | +0.580 / +0.117 | 9/26 | worse, consistent |
| ECMWF | 6.427 | -0.53 | +0.468 [+0.155, +0.689] | +0.304 / +0.644 | 10/26 | worse, consistent |

### wind, MET hours, today (n = 3,700, 26 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.234 | +0.34 | -0.571 [-0.784, -0.411] | -0.460 / -0.705 | 22/26 | better, consistent |
| app | 5.804 | -0.34 | reference | | | |
| ICON | 6.070 | +0.06 | +0.265 [+0.161, +0.386] | +0.295 / +0.230 | 8/26 | worse, consistent |
| 50/50 app & MET | 6.132 | +2.06 | +0.328 [-0.013, +0.661] | -0.033 / +0.766 | 11/26 | no clear difference |
| ECMWF | 6.238 | -0.94 | +0.434 [+0.303, +0.568] | +0.392 / +0.484 | 11/26 | worse, consistent |
| MET Norway | 7.399 | +4.46 | +1.595 [+0.841, +2.367] | +0.848 / +2.501 | 9/26 | worse, consistent |

### wind, MET hours, tomorrow (n = 5,386, 26 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.282 | +0.42 | -0.521 [-0.752, -0.291] | -0.340 / -0.678 | 20/26 | better, consistent |
| app | 5.803 | -0.25 | reference | | | |
| ICON | 6.040 | +0.08 | +0.237 [+0.134, +0.430] | +0.348 / +0.141 | 10/26 | worse, consistent |
| 50/50 app & MET | 6.367 | +2.27 | +0.564 [+0.354, +0.736] | +0.337 / +0.760 | 10/26 | worse, consistent |
| ECMWF | 6.396 | -0.74 | +0.593 [+0.408, +0.705] | +0.534 / +0.644 | 10/26 | worse, consistent |
| MET Norway | 7.810 | +4.78 | +2.007 [+1.398, +2.513] | +1.413 / +2.520 | 7/26 | worse, consistent |

### wind, MET hours, day after (n = 3,632, 26 stations, 5 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.562 | +0.94 | -0.443 [-0.754, -0.050] | -0.220 / -0.800 | 18/26 | too few days (5) |
| app | 6.005 | +0.24 | reference | | | |
| ICON | 6.220 | +0.66 | +0.215 [+0.063, +0.438] | +0.302 / +0.077 | 12/26 | too few days (5) |
| ECMWF | 6.598 | -0.40 | +0.593 [+0.338, +0.812] | +0.431 / +0.853 | 9/26 | too few days (5) |
| 50/50 app & MET | 6.656 | +2.78 | +0.651 [+0.470, +0.807] | +0.524 / +0.853 | 8/26 | too few days (5) |
| MET Norway | 8.189 | +5.32 | +2.184 [+1.680, +2.646] | +1.858 / +2.702 | 6/26 | too few days (5) |

### gust, all logged hours, today (n = 16,452, 28 stations, 16 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 6.391 | -0.12 | reference | | | |
| ICON | 7.270 | +1.43 | +0.879 [+0.673, +1.104] | +0.675 / +1.106 | 7/28 | worse, consistent |
| ECMWF | 7.713 | -0.15 | +1.322 [+1.038, +1.659] | +1.519 / +1.104 | 6/28 | worse, consistent |

### gust, all logged hours, tomorrow (n = 33,228, 28 stations, 15 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 6.779 | +0.20 | reference | | | |
| ICON | 7.650 | +1.35 | +0.871 [+0.653, +1.118] | +0.632 / +1.159 | 6/28 | worse, consistent |
| ECMWF | 8.002 | -0.51 | +1.223 [+0.921, +1.534] | +1.362 / +1.056 | 6/28 | worse, consistent |

### gust, all logged hours, day after (n = 30,540, 28 stations, 14 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 7.172 | +0.40 | reference | | | |
| ICON | 8.116 | +1.61 | +0.944 [+0.637, +1.269] | +0.570 / +1.363 | 7/28 | worse, consistent |
| ECMWF | 8.377 | -0.66 | +1.205 [+0.814, +1.589] | +1.485 / +0.891 | 4/28 | worse, consistent |

### gust, IMS hourly hours, today (n = 2,887, 26 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS city hourly | 7.189 | -1.02 | -0.268 [-0.727, +0.179] | -0.266 / -0.270 | 13/26 | no clear difference |
| app | 7.457 | +1.35 | reference | | | |
| ECMWF | 8.788 | +1.06 | +1.331 [+1.093, +1.688] | +1.181 / +1.489 | 8/26 | worse, consistent |
| ICON | 8.804 | +3.32 | +1.347 [+0.857, +1.789] | +1.459 / +1.228 | 9/26 | worse, consistent |

### gust, IMS hourly hours, tomorrow (n = 7,310, 26 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 7.621 | +1.89 | reference | | | |
| IMS city hourly | 7.678 | +0.14 | +0.057 [-0.715, +0.798] | +0.256 / -0.238 | 13/26 | no clear difference |
| ECMWF | 8.792 | +0.64 | +1.171 [+0.736, +1.663] | +0.740 / +1.811 | 8/26 | worse, consistent |
| ICON | 8.819 | +3.37 | +1.198 [+0.841, +1.518] | +1.449 / +0.825 | 8/26 | worse, consistent |

### gust, IMS hourly hours, day after (n = 6,062, 26 stations, 6 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS city hourly | 7.885 | +0.55 | -0.308 [-1.209, +0.339] | +0.050 / -0.688 | 15/26 | no clear difference |
| app | 8.193 | +3.14 | reference | | | |
| ECMWF | 9.005 | +1.24 | +0.812 [+0.040, +1.381] | +0.258 / +1.400 | 8/26 | worse, consistent |
| ICON | 9.572 | +4.80 | +1.379 [+0.923, +1.898] | +1.605 / +1.139 | 11/26 | worse, consistent |

## Beyond bias

The app with its mean error on the first half of the days removed, scored on the second half (MAE).

| variable | IMS source | lead | n | app | app debiased | IMS | 50/50 | 50/50 with debiased app |
|---|---|---|---:|---:|---:|---:|---:|---:|
| temperature | city | today | 1,020 | 0.905 | 0.935 | 1.086 | 0.906 | 0.932 |
| temperature | city | tomorrow | 3,120 | 0.942 | 0.979 | 1.045 | 0.921 | 0.942 |
| temperature | city | day after | 3,120 | 0.972 | 1.014 | 1.051 | 0.937 | 0.955 |
| temperature | inca | today | 2,232 | 1.026 | 1.076 | 0.886 | 0.833 | 0.831 |
| temperature | inca | tomorrow | 4,896 | 1.021 | 1.072 | 1.022 | 0.875 | 0.872 |
| temperature | inca | day after | 4,896 | 1.049 | 1.129 | 1.08 | 0.899 | 0.893 |
| humidity | city | today | 1,020 | 5.926 | 6.253 | 8.645 | 6.522 | 6.794 |
| humidity | city | tomorrow | 3,120 | 6.886 | 7.246 | 8.938 | 7.191 | 7.448 |
| humidity | city | day after | 3,120 | 7.378 | 7.685 | 9.269 | 7.592 | 7.813 |
| humidity | inca | today | 2,232 | 7.252 | 7.644 | 6.824 | 6.436 | 6.639 |
| humidity | inca | tomorrow | 4,896 | 7.452 | 7.911 | 7.71 | 7.093 | 7.345 |
| humidity | inca | day after | 4,896 | 7.955 | 8.465 | 8.026 | 7.514 | 7.755 |
| wind | city | today | 874 | 5.402 | 5.618 | 5.69 | 5.123 | 5.266 |
| wind | city | tomorrow | 2,676 | 5.514 | 5.941 | 5.634 | 5.163 | 5.436 |
| wind | city | day after | 2,676 | 5.641 | 6.393 | 5.92 | 5.401 | 5.81 |
| wind | inca | today | 1,884 | 7.366 | 7.092 | 5.01 | 5.475 | 5.243 |
| wind | inca | tomorrow | 4,136 | 6.935 | 6.885 | 4.981 | 5.365 | 5.373 |
| wind | inca | day after | 4,136 | 7.003 | 7.261 | 5.161 | 5.498 | 5.657 |

## Chance of rain in the hour (> 0.1 mm)

Brier score (lower is better) and its split on 10 % bins: reliability (lower = better calibrated), resolution (higher = tells wet hours from dry better); sd: spread of the forecasts; wet/dry: their mean on wet and dry hours.

### all logged hours, today (n = 18,779, 3973 wet hours on 11 days, 21.16 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict | reliability | resolution | sd | wet / dry |
|---|---:|---:|---|---|---:|---|---:|---:|---:|---|
| app (calibrated, shown) | 0.1028 | +0.384 | reference | | | | 0.0062 | 0.0690 | 21.6 | 43.0 / 9.2 |
| raw blend | 0.1066 | +0.361 | +0.0038 [-0.0173, +0.0263] | +0.0177 / -0.0115 | 18/32 | no clear difference | 0.0100 | 0.0698 | 33.5 | 66.8 / 14.5 |
| ICON | 0.1242 | +0.255 | +0.0214 [+0.0086, +0.0354] | +0.0090 / +0.0350 | 3/32 | worse, consistent | 0.0119 | 0.0527 | 30.8 | 51.2 / 9.9 |
| ECMWF | 0.1439 | +0.138 | +0.0410 [+0.0017, +0.0910] | +0.0484 / +0.0329 | 8/32 | worse, consistent | 0.0532 | 0.0746 | 42.9 | 90.0 / 21.5 |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 12,402: 2.3 → 3.4 %, 20-40% 2,680: 30.2 → 46.3 %, 40-60% 2,836: 48.8 → 57.9 %, 60-80% 861: 68.9 → 77.4 %; raw blend: 0-20% 11,218: 1.4 → 1.3 %, 20-40% 1,840: 30.9 → 26.9 %, 40-60% 2,071: 48.8 → 50.9 %, 60-80% 1,397: 70.0 → 50.1 %, 80-100% 2,253: 92.6 → 70.1 %; ICON: 0-20% 13,477: 1.6 → 8.2 %, 20-40% 1,504: 28.5 → 39.5 %, 40-60% 999: 48.9 → 44.6 %, 60-80% 998: 69.3 → 52.4 %, 80-100% 1,801: 92.7 → 72.3 %; ECMWF: 0-20% 10,602: 0.9 → 0.6 %, 20-40% 767: 29.8 → 12.5 %, 40-60% 784: 50.0 → 21.2 %, 60-80% 1,154: 70.3 → 28.0 %, 80-100% 5,472: 95.7 → 60.7 %

### all logged hours, tomorrow (n = 37,835, 8633 wet hours on 11 days, 22.82 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict | reliability | resolution | sd | wet / dry |
|---|---:|---:|---|---|---:|---|---:|---:|---:|---|
| raw blend | 0.1102 | +0.374 | -0.0018 [-0.0178, +0.0137] | +0.0087 / -0.0144 | 19/32 | no clear difference | 0.0069 | 0.0723 | 32.6 | 64.0 / 14.8 |
| app (calibrated, shown) | 0.1120 | +0.364 | reference | | | | 0.0091 | 0.0717 | 20.9 | 41.1 / 9.4 |
| ICON | 0.1298 | +0.263 | +0.0178 [+0.0084, +0.0286] | +0.0060 / +0.0318 | 2/32 | worse, consistent | 0.0107 | 0.0550 | 29.8 | 49.3 / 10.7 |
| ECMWF | 0.1376 | +0.219 | +0.0255 [+0.0014, +0.0524] | +0.0250 / +0.0262 | 11/32 | worse, consistent | 0.0394 | 0.0764 | 41.7 | 85.9 / 20.9 |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 24,820: 2.8 → 4.6 %, 20-40% 5,594: 30.6 → 49.3 %, 40-60% 6,082: 48.4 → 59.9 %, 60-80% 1,339: 68.5 → 82.1 %; raw blend: 0-20% 22,160: 2.0 → 2.0 %, 20-40% 3,929: 30.4 → 30.0 %, 40-60% 4,418: 49.2 → 52.6 %, 60-80% 3,179: 69.9 → 54.4 %, 80-100% 4,149: 91.7 → 71.2 %; ICON: 0-20% 26,045: 2.2 → 8.8 %, 20-40% 3,710: 28.1 → 41.3 %, 40-60% 2,658: 48.6 → 45.7 %, 60-80% 2,189: 68.9 → 56.4 %, 80-100% 3,233: 91.9 → 73.2 %; ECMWF: 0-20% 20,866: 1.3 → 1.0 %, 20-40% 2,161: 29.2 → 17.7 %, 40-60% 1,951: 49.7 → 29.1 %, 60-80% 2,314: 70.2 → 33.8 %, 80-100% 10,543: 95.0 → 63.6 %

### all logged hours, day after (n = 34,762, 8413 wet hours on 11 days, 24.2 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict | reliability | resolution | sd | wet / dry |
|---|---:|---:|---|---|---:|---|---:|---:|---:|---|
| app (calibrated, shown) | 0.1165 | +0.365 | reference | | | | 0.0074 | 0.0732 | 22.1 | 43.2 / 10.8 |
| raw blend | 0.1200 | +0.346 | +0.0036 [-0.0133, +0.0194] | +0.0052 / +0.0018 | 17/32 | no clear difference | 0.0105 | 0.0734 | 34.4 | 67.2 / 17.0 |
| ICON | 0.1354 | +0.262 | +0.0189 [+0.0076, +0.0318] | +0.0073 / +0.0318 | 3/32 | worse, consistent | 0.0124 | 0.0589 | 32.1 | 55.0 / 13.8 |
| ECMWF | 0.1428 | +0.222 | +0.0263 [+0.0014, +0.0553] | +0.0100 / +0.0444 | 11/32 | worse, consistent | 0.0387 | 0.0780 | 42.0 | 85.6 / 21.8 |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 21,429: 2.7 → 4.0 %, 20-40% 5,019: 31.1 → 48.4 %, 40-60% 6,750: 48.4 → 57.6 %, 60-80% 1,564: 68.5 → 79.0 %; raw blend: 0-20% 19,356: 2.0 → 1.7 %, 20-40% 3,119: 30.4 → 30.5 %, 40-60% 4,042: 49.6 → 50.9 %, 60-80% 3,514: 70.0 → 51.8 %, 80-100% 4,731: 91.6 → 69.0 %; ICON: 0-20% 21,890: 2.3 → 7.3 %, 20-40% 3,518: 28.6 → 42.2 %, 40-60% 2,932: 49.1 → 44.0 %, 60-80% 2,683: 69.4 → 52.0 %, 80-100% 3,739: 91.8 → 70.5 %; ECMWF: 0-20% 18,706: 1.4 → 1.1 %, 20-40% 1,874: 29.2 → 18.0 %, 40-60% 1,755: 49.6 → 30.9 %, 60-80% 2,156: 70.5 → 38.5 %, 80-100% 10,271: 94.6 → 63.3 %

### IMS hourly hours, today (n = 3,332, 1516 wet hours on 7 days, 45.5 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict | reliability | resolution | sd | wet / dry |
|---|---:|---:|---|---|---:|---|---:|---:|---:|---|
| 50/50 app & IMS hourly | 0.1610 | +0.351 | -0.0393 [-0.0619, -0.0143] | -0.0225 / -0.0564 | 24/30 | better, consistent | 0.0024 | 0.0891 | 27.3 | 61.8 / 29.1 |
| IMS city hourly | 0.1768 | +0.287 | -0.0234 [-0.0602, +0.0113] | +0.0048 / -0.0523 | 18/30 | no clear difference | 0.0180 | 0.0878 | 35.0 | 79.3 / 37.7 |
| raw blend | 0.1851 | +0.253 | -0.0151 [-0.0416, +0.0118] | +0.0109 / -0.0417 | 19/30 | no clear difference | 0.0115 | 0.0740 | 34.1 | 68.6 / 32.3 |
| app (calibrated, shown) | 0.2003 | +0.192 | reference | | | | 0.0259 | 0.0718 | 22.2 | 44.2 / 20.6 |
| ICON | 0.2325 | +0.062 | +0.0322 [+0.0105, +0.0506] | +0.0447 / +0.0195 | 6/30 | worse, consistent | 0.0365 | 0.0497 | 36.3 | 52.8 / 21.0 |
| ECMWF | 0.2392 | +0.035 | +0.0390 [-0.0255, +0.0944] | +0.0847 / -0.0077 | 9/30 | no clear difference | 0.0750 | 0.0814 | 38.9 | 92.3 / 49.1 |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 1,140: 5.8 → 11.6 %, 20-40% 898: 30.3 → 51.4 %, 40-60% 962: 49.5 → 68.4 %, 60-80% 332: 69.1 → 79.5 %; raw blend: 0-20% 840: 3.2 → 5.0 %, 20-40% 498: 31.6 → 31.9 %, 40-60% 719: 48.8 → 56.6 %, 60-80% 408: 69.7 → 65.0 %, 80-100% 867: 92.9 → 74.2 %; ICON: 0-20% 1,606: 4.0 → 24.8 %, 20-40% 452: 28.7 → 51.1 %, 40-60% 276: 48.8 → 57.6 %, 60-80% 309: 69.5 → 65.7 %, 80-100% 689: 92.8 → 76.2 %; ECMWF: 0-20% 711: 2.0 → 2.8 %, 20-40% 132: 29.6 → 18.2 %, 40-60% 159: 51.1 → 26.4 %, 60-80% 355: 70.9 → 30.4 %, 80-100% 1,975: 96.4 → 66.9 %; IMS city hourly: 0-20% 738: 3.3 → 2.7 %, 20-40% 278: 27.2 → 25.2 %, 40-60% 421: 48.0 → 29.5 %, 60-80% 609: 67.9 → 52.2 %, 80-100% 1,286: 91.1 → 76.5 %; 50/50 app & IMS hourly: 0-20% 827: 4.4 → 4.2 %, 20-40% 477: 30.2 → 25.8 %, 40-60% 790: 50.6 → 50.3 %, 60-80% 1,079: 69.8 → 77.5 %, 80-100% 159: 83.3 → 78.6 %

### IMS hourly hours, tomorrow (n = 8,460, 3899 wet hours on 7 days, 46.09 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict | reliability | resolution | sd | wet / dry |
|---|---:|---:|---|---|---:|---|---:|---:|---:|---|
| 50/50 app & IMS hourly | 0.1686 | +0.322 | -0.0419 [-0.0604, -0.0242] | -0.0240 / -0.0675 | 25/30 | better, consistent | 0.0025 | 0.0812 | 25.9 | 59.6 / 29.9 |
| IMS city hourly | 0.1771 | +0.287 | -0.0333 [-0.0614, -0.0076] | -0.0057 / -0.0730 | 18/30 | better, consistent | 0.0119 | 0.0826 | 32.9 | 76.3 / 38.2 |
| raw blend | 0.1965 | +0.209 | -0.0139 [-0.0455, +0.0177] | +0.0155 / -0.0560 | 19/30 | no clear difference | 0.0144 | 0.0660 | 33.2 | 66.7 / 33.9 |
| app (calibrated, shown) | 0.2104 | +0.153 | reference | | | | 0.0276 | 0.0633 | 21.4 | 42.8 / 21.6 |
| ECMWF | 0.2376 | +0.044 | +0.0271 [-0.0242, +0.0797] | +0.0762 / -0.0432 | 11/30 | no clear difference | 0.0626 | 0.0709 | 38.4 | 88.6 / 48.1 |
| ICON | 0.2388 | +0.039 | +0.0283 [+0.0106, +0.0432] | +0.0377 / +0.0149 | 4/30 | worse, consistent | 0.0378 | 0.0450 | 34.6 | 52.1 / 24.4 |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 2,830: 5.8 → 14.2 %, 20-40% 2,186: 30.8 → 54.4 %, 40-60% 2,771: 48.8 → 63.3 %, 60-80% 673: 68.7 → 82.2 %; raw blend: 0-20% 2,099: 3.6 → 6.5 %, 20-40% 1,193: 31.4 → 38.8 %, 40-60% 1,759: 49.0 → 57.5 %, 60-80% 1,382: 70.3 → 58.6 %, 80-100% 2,027: 91.8 → 72.9 %; ICON: 0-20% 3,690: 4.7 → 26.0 %, 20-40% 1,180: 28.3 → 53.1 %, 40-60% 1,031: 49.1 → 51.4 %, 60-80% 998: 69.1 → 61.1 %, 80-100% 1,561: 92.1 → 75.1 %; ECMWF: 0-20% 1,803: 2.3 → 2.2 %, 20-40% 421: 29.6 → 33.0 %, 40-60% 588: 49.7 → 38.3 %, 60-80% 806: 70.4 → 37.6 %, 80-100% 4,842: 95.5 → 65.9 %; IMS city hourly: 0-20% 1,696: 2.6 → 1.5 %, 20-40% 725: 28.5 → 21.2 %, 40-60% 1,220: 48.3 → 36.4 %, 60-80% 2,000: 67.9 → 55.2 %, 80-100% 2,819: 89.4 → 77.0 %; 50/50 app & IMS hourly: 0-20% 1,935: 4.1 → 2.9 %, 20-40% 1,279: 30.5 → 33.2 %, 40-60% 2,383: 51.1 → 50.5 %, 60-80% 2,572: 68.2 → 76.7 %, 80-100% 291: 83.4 → 82.5 %

### IMS hourly hours, day after (n = 7,067, 3307 wet hours on 6 days, 46.79 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict | reliability | resolution | sd | wet / dry |
|---|---:|---:|---|---|---:|---|---:|---:|---:|---|
| 50/50 app & IMS hourly | 0.1746 | +0.299 | -0.0331 [-0.0557, -0.0101] | -0.0094 / -0.0577 | 25/30 | better, consistent | 0.0016 | 0.0751 | 25.7 | 60.2 / 32.0 |
| IMS city hourly | 0.1853 | +0.256 | -0.0225 [-0.0593, +0.0141] | +0.0165 / -0.0627 | 16/30 | no clear difference | 0.0121 | 0.0757 | 32.3 | 75.4 / 39.8 |
| raw blend | 0.2020 | +0.189 | -0.0058 [-0.0417, +0.0321] | +0.0334 / -0.0462 | 20/30 | no clear difference | 0.0169 | 0.0634 | 33.1 | 69.7 / 37.6 |
| app (calibrated, shown) | 0.2078 | +0.165 | reference | | | | 0.0223 | 0.0619 | 21.5 | 45.0 / 24.2 |
| ICON | 0.2330 | +0.064 | +0.0253 [+0.0036, +0.0450] | +0.0408 / +0.0093 | 8/30 | worse, consistent | 0.0334 | 0.0473 | 34.8 | 57.2 / 29.3 |
| ECMWF | 0.2434 | +0.023 | +0.0356 [-0.0200, +0.0976] | +0.0992 / -0.0301 | 13/30 | no clear difference | 0.0670 | 0.0698 | 37.4 | 88.5 / 50.1 |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 1,988: 5.0 → 12.3 %, 20-40% 1,810: 31.7 → 52.3 %, 40-60% 2,557: 48.4 → 60.3 %, 60-80% 712: 68.5 → 80.8 %; raw blend: 0-20% 1,538: 2.8 → 4.6 %, 20-40% 761: 31.4 → 40.9 %, 40-60% 1,534: 49.8 → 54.2 %, 60-80% 1,373: 70.0 → 52.2 %, 80-100% 1,861: 92.1 → 73.9 %; ICON: 0-20% 2,478: 4.7 → 22.4 %, 20-40% 1,114: 28.2 → 54.4 %, 40-60% 999: 49.6 → 48.1 %, 60-80% 968: 69.5 → 54.2 %, 80-100% 1,508: 92.5 → 75.7 %; ECMWF: 0-20% 1,397: 2.0 → 1.6 %, 20-40% 316: 29.4 → 36.4 %, 40-60% 468: 50.0 → 41.2 %, 60-80% 739: 71.0 → 35.3 %, 80-100% 4,147: 94.8 → 65.5 %; IMS city hourly: 0-20% 1,335: 2.0 → 0.6 %, 20-40% 549: 28.9 → 19.5 %, 40-60% 1,070: 48.4 → 43.3 %, 60-80% 1,737: 68.2 → 55.6 %, 80-100% 2,376: 88.5 → 74.2 %; 50/50 app & IMS hourly: 0-20% 1,475: 3.2 → 1.4 %, 20-40% 927: 31.3 → 36.6 %, 40-60% 2,130: 51.0 → 50.7 %, 60-80% 2,239: 68.1 → 72.4 %, 80-100% 296: 83.0 → 83.1 %

## Rain amounts from the hourly sources

Hits, false alarms and misses of 'at least x mm' against the gauges, ETS (higher is better), frequency bias (1 = as often as observed) and the amount's MAE (mm), each source on the same hours or 6-hour windows.

| hours | lead | test | source | events | hits | false alarms | misses | freq. bias | ETS | MAE mm | total mm |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| IMS hourly hours | today | hourly >= 0.2 mm | app | 1255 | 970 | 662 | 285 | 1.3 | 0.273 | 0.659 |  |
| IMS hourly hours | today | hourly >= 0.2 mm | ICON | 1255 | 610 | 480 | 645 | 0.87 | 0.151 | 0.683 |  |
| IMS hourly hours | today | hourly >= 0.2 mm | ECMWF | 1255 | 1129 | 923 | 126 | 1.64 | 0.253 | 0.686 |  |
| IMS hourly hours | today | hourly >= 0.2 mm | IMS city hourly | 1255 | 657 | 348 | 598 | 0.8 | 0.227 | 0.751 |  |
| IMS hourly hours | today | 6 h >= 0.2 mm | app | 253 | 248 | 41 | 5 | 1.14 | 0.481 | 2.95 | 898.9 |
| IMS hourly hours | today | 6 h >= 0.2 mm | ICON | 253 | 190 | 17 | 63 | 0.82 | 0.349 | 3.467 | 594.4 |
| IMS hourly hours | today | 6 h >= 0.2 mm | ECMWF | 253 | 252 | 49 | 1 | 1.19 | 0.432 | 2.775 | 1355.8 |
| IMS hourly hours | today | 6 h >= 0.2 mm | IMS city hourly | 253 | 206 | 21 | 47 | 0.9 | 0.397 | 3.161 | 1316.2 |
| IMS hourly hours | today | 6 h >= 1.0 mm | app | 211 | 180 | 32 | 31 | 1.0 | 0.463 | 2.95 | 898.9 |
| IMS hourly hours | today | 6 h >= 1.0 mm | ICON | 211 | 119 | 22 | 92 | 0.67 | 0.237 | 3.467 | 594.4 |
| IMS hourly hours | today | 6 h >= 1.0 mm | ECMWF | 211 | 205 | 55 | 6 | 1.23 | 0.455 | 2.775 | 1355.8 |
| IMS hourly hours | today | 6 h >= 1.0 mm | IMS city hourly | 211 | 151 | 25 | 60 | 0.83 | 0.355 | 3.161 | 1316.2 |
| IMS hourly hours | today | 6 h >= 5.0 mm | app | 102 | 45 | 20 | 57 | 0.64 | 0.255 | 2.95 | 898.9 |
| IMS hourly hours | today | 6 h >= 5.0 mm | ICON | 102 | 28 | 18 | 74 | 0.45 | 0.139 | 3.467 | 594.4 |
| IMS hourly hours | today | 6 h >= 5.0 mm | ECMWF | 102 | 65 | 27 | 37 | 0.9 | 0.376 | 2.775 | 1355.8 |
| IMS hourly hours | today | 6 h >= 5.0 mm | IMS city hourly | 102 | 59 | 32 | 43 | 0.89 | 0.305 | 3.161 | 1316.2 |
| IMS hourly hours | today | 6 h windows | observed | 356 | | | | | | | 1549.4 |
| IMS hourly hours | tomorrow | hourly >= 0.2 mm | app | 3250 | 2294 | 1704 | 956 | 1.23 | 0.222 | 0.632 |  |
| IMS hourly hours | tomorrow | hourly >= 0.2 mm | ICON | 3250 | 1472 | 1266 | 1778 | 0.84 | 0.121 | 0.654 |  |
| IMS hourly hours | tomorrow | hourly >= 0.2 mm | ECMWF | 3250 | 2666 | 2206 | 584 | 1.5 | 0.222 | 0.659 |  |
| IMS hourly hours | tomorrow | hourly >= 0.2 mm | IMS city hourly | 3250 | 1626 | 1087 | 1624 | 0.83 | 0.177 | 0.741 |  |
| IMS hourly hours | tomorrow | 6 h >= 0.2 mm | app | 734 | 698 | 109 | 36 | 1.1 | 0.471 | 2.783 | 2246.6 |
| IMS hourly hours | tomorrow | 6 h >= 0.2 mm | ICON | 734 | 511 | 67 | 223 | 0.79 | 0.263 | 3.2 | 1570.0 |
| IMS hourly hours | tomorrow | 6 h >= 0.2 mm | ECMWF | 734 | 718 | 120 | 16 | 1.14 | 0.483 | 2.736 | 3261.6 |
| IMS hourly hours | tomorrow | 6 h >= 0.2 mm | IMS city hourly | 734 | 634 | 71 | 100 | 0.96 | 0.445 | 3.159 | 3259.8 |
| IMS hourly hours | tomorrow | 6 h >= 1.0 mm | app | 607 | 464 | 93 | 143 | 0.92 | 0.371 | 2.783 | 2246.6 |
| IMS hourly hours | tomorrow | 6 h >= 1.0 mm | ICON | 607 | 317 | 80 | 290 | 0.65 | 0.188 | 3.2 | 1570.0 |
| IMS hourly hours | tomorrow | 6 h >= 1.0 mm | ECMWF | 607 | 509 | 129 | 98 | 1.05 | 0.376 | 2.736 | 3261.6 |
| IMS hourly hours | tomorrow | 6 h >= 1.0 mm | IMS city hourly | 607 | 448 | 95 | 159 | 0.89 | 0.341 | 3.159 | 3259.8 |
| IMS hourly hours | tomorrow | 6 h >= 5.0 mm | app | 277 | 105 | 46 | 172 | 0.55 | 0.229 | 2.783 | 2246.6 |
| IMS hourly hours | tomorrow | 6 h >= 5.0 mm | ICON | 277 | 63 | 40 | 214 | 0.37 | 0.123 | 3.2 | 1570.0 |
| IMS hourly hours | tomorrow | 6 h >= 5.0 mm | ECMWF | 277 | 142 | 81 | 135 | 0.81 | 0.277 | 2.736 | 3261.6 |
| IMS hourly hours | tomorrow | 6 h >= 5.0 mm | IMS city hourly | 277 | 122 | 92 | 155 | 0.77 | 0.208 | 3.159 | 3259.8 |
| IMS hourly hours | tomorrow | 6 h windows | observed | 1041 | | | | | | | 4062.0 |
| IMS hourly hours | day after | hourly >= 0.2 mm | app | 2762 | 2024 | 1536 | 738 | 1.29 | 0.218 | 0.653 |  |
| IMS hourly hours | day after | hourly >= 0.2 mm | ICON | 2762 | 1330 | 1088 | 1432 | 0.88 | 0.133 | 0.668 |  |
| IMS hourly hours | day after | hourly >= 0.2 mm | ECMWF | 2762 | 2388 | 2046 | 374 | 1.61 | 0.213 | 0.687 |  |
| IMS hourly hours | day after | hourly >= 0.2 mm | IMS city hourly | 2762 | 1356 | 976 | 1406 | 0.84 | 0.157 | 0.792 |  |
| IMS hourly hours | day after | 6 h >= 0.2 mm | app | 606 | 594 | 103 | 12 | 1.15 | 0.483 | 2.819 | 1954.5 |
| IMS hourly hours | day after | 6 h >= 0.2 mm | ICON | 606 | 431 | 47 | 175 | 0.79 | 0.305 | 3.185 | 1371.5 |
| IMS hourly hours | day after | 6 h >= 0.2 mm | ECMWF | 606 | 597 | 111 | 9 | 1.17 | 0.461 | 2.778 | 2828.9 |
| IMS hourly hours | day after | 6 h >= 0.2 mm | IMS city hourly | 606 | 511 | 60 | 95 | 0.94 | 0.42 | 3.199 | 2884.7 |
| IMS hourly hours | day after | 6 h >= 1.0 mm | app | 496 | 387 | 88 | 109 | 0.96 | 0.37 | 2.819 | 1954.5 |
| IMS hourly hours | day after | 6 h >= 1.0 mm | ICON | 496 | 265 | 62 | 231 | 0.66 | 0.211 | 3.185 | 1371.5 |
| IMS hourly hours | day after | 6 h >= 1.0 mm | ECMWF | 496 | 439 | 134 | 57 | 1.16 | 0.369 | 2.778 | 2828.9 |
| IMS hourly hours | day after | 6 h >= 1.0 mm | IMS city hourly | 496 | 373 | 84 | 123 | 0.92 | 0.351 | 3.199 | 2884.7 |
| IMS hourly hours | day after | 6 h >= 5.0 mm | app | 241 | 92 | 41 | 149 | 0.55 | 0.225 | 2.819 | 1954.5 |
| IMS hourly hours | day after | 6 h >= 5.0 mm | ICON | 241 | 58 | 34 | 183 | 0.38 | 0.13 | 3.185 | 1371.5 |
| IMS hourly hours | day after | 6 h >= 5.0 mm | ECMWF | 241 | 126 | 58 | 115 | 0.76 | 0.302 | 2.778 | 2828.9 |
| IMS hourly hours | day after | 6 h >= 5.0 mm | IMS city hourly | 241 | 121 | 85 | 120 | 0.85 | 0.237 | 3.199 | 2884.7 |
| IMS hourly hours | day after | 6 h windows | observed | 868 | | | | | | | 3430.6 |
| MET hours | today | hourly >= 0.2 mm | app | 1685 | 1233 | 750 | 452 | 1.18 | 0.278 | 0.677 |  |
| MET hours | today | hourly >= 0.2 mm | ICON | 1685 | 766 | 561 | 919 | 0.79 | 0.145 | 0.703 |  |
| MET hours | today | hourly >= 0.2 mm | ECMWF | 1685 | 1445 | 1002 | 240 | 1.45 | 0.285 | 0.699 |  |
| MET hours | today | hourly >= 0.2 mm | MET Norway | 1685 | 1507 | 1115 | 178 | 1.56 | 0.274 | 0.725 |  |
| MET hours | today | 6 h >= 0.2 mm | app | 404 | 383 | 44 | 21 | 1.06 | 0.551 | 2.803 | 1316.1 |
| MET hours | today | 6 h >= 0.2 mm | ICON | 404 | 272 | 19 | 132 | 0.72 | 0.302 | 3.283 | 889.5 |
| MET hours | today | 6 h >= 0.2 mm | ECMWF | 404 | 393 | 62 | 11 | 1.13 | 0.489 | 2.59 | 1956.1 |
| MET hours | today | 6 h >= 0.2 mm | MET Norway | 404 | 386 | 58 | 18 | 1.1 | 0.482 | 2.514 | 2050.9 |
| MET hours | today | 6 h >= 1.0 mm | app | 329 | 256 | 36 | 73 | 0.89 | 0.444 | 2.803 | 1316.1 |
| MET hours | today | 6 h >= 1.0 mm | ICON | 329 | 167 | 27 | 162 | 0.59 | 0.225 | 3.283 | 889.5 |
| MET hours | today | 6 h >= 1.0 mm | ECMWF | 329 | 300 | 55 | 29 | 1.08 | 0.53 | 2.59 | 1956.1 |
| MET hours | today | 6 h >= 1.0 mm | MET Norway | 329 | 301 | 50 | 28 | 1.07 | 0.557 | 2.514 | 2050.9 |
| MET hours | today | 6 h >= 5.0 mm | app | 163 | 73 | 22 | 90 | 0.58 | 0.29 | 2.803 | 1316.1 |
| MET hours | today | 6 h >= 5.0 mm | ICON | 163 | 45 | 18 | 118 | 0.39 | 0.165 | 3.283 | 889.5 |
| MET hours | today | 6 h >= 5.0 mm | ECMWF | 163 | 98 | 36 | 65 | 0.82 | 0.371 | 2.59 | 1956.1 |
| MET hours | today | 6 h >= 5.0 mm | MET Norway | 163 | 108 | 38 | 55 | 0.9 | 0.416 | 2.514 | 2050.9 |
| MET hours | today | 6 h windows | observed | 569 | | | | | | | 2384.0 |
| MET hours | tomorrow | hourly >= 0.2 mm | app | 2531 | 1830 | 1166 | 701 | 1.18 | 0.254 | 0.637 |  |
| MET hours | tomorrow | hourly >= 0.2 mm | ICON | 2531 | 1185 | 840 | 1346 | 0.8 | 0.147 | 0.665 |  |
| MET hours | tomorrow | hourly >= 0.2 mm | ECMWF | 2531 | 2073 | 1647 | 458 | 1.47 | 0.219 | 0.652 |  |
| MET hours | tomorrow | hourly >= 0.2 mm | MET Norway | 2531 | 2179 | 1653 | 352 | 1.51 | 0.245 | 0.659 |  |
| MET hours | tomorrow | 6 h >= 0.2 mm | app | 546 | 524 | 78 | 22 | 1.1 | 0.504 | 2.703 | 1695.7 |
| MET hours | tomorrow | 6 h >= 0.2 mm | ICON | 546 | 377 | 35 | 169 | 0.75 | 0.301 | 3.114 | 1283.6 |
| MET hours | tomorrow | 6 h >= 0.2 mm | ECMWF | 546 | 535 | 97 | 11 | 1.16 | 0.459 | 2.583 | 2313.8 |
| MET hours | tomorrow | 6 h >= 0.2 mm | MET Norway | 546 | 532 | 84 | 14 | 1.13 | 0.504 | 2.476 | 2371.4 |
| MET hours | tomorrow | 6 h >= 1.0 mm | app | 446 | 344 | 71 | 102 | 0.93 | 0.38 | 2.703 | 1695.7 |
| MET hours | tomorrow | 6 h >= 1.0 mm | ICON | 446 | 237 | 52 | 209 | 0.65 | 0.215 | 3.114 | 1283.6 |
| MET hours | tomorrow | 6 h >= 1.0 mm | ECMWF | 446 | 377 | 99 | 69 | 1.07 | 0.383 | 2.583 | 2313.8 |
| MET hours | tomorrow | 6 h >= 1.0 mm | MET Norway | 446 | 392 | 93 | 54 | 1.09 | 0.437 | 2.476 | 2371.4 |
| MET hours | tomorrow | 6 h >= 5.0 mm | app | 216 | 90 | 31 | 126 | 0.56 | 0.264 | 2.703 | 1695.7 |
| MET hours | tomorrow | 6 h >= 5.0 mm | ICON | 216 | 59 | 37 | 157 | 0.44 | 0.143 | 3.114 | 1283.6 |
| MET hours | tomorrow | 6 h >= 5.0 mm | ECMWF | 216 | 107 | 39 | 109 | 0.68 | 0.31 | 2.583 | 2313.8 |
| MET hours | tomorrow | 6 h >= 5.0 mm | MET Norway | 216 | 116 | 46 | 100 | 0.75 | 0.327 | 2.476 | 2371.4 |
| MET hours | tomorrow | 6 h windows | observed | 778 | | | | | | | 3032.8 |
| MET hours | day after | hourly >= 0.2 mm | app | 1808 | 1335 | 881 | 473 | 1.23 | 0.237 | 0.668 |  |
| MET hours | day after | hourly >= 0.2 mm | ICON | 1808 | 853 | 644 | 955 | 0.83 | 0.128 | 0.69 |  |
| MET hours | day after | hourly >= 0.2 mm | ECMWF | 1808 | 1526 | 1111 | 282 | 1.46 | 0.239 | 0.7 |  |
| MET hours | day after | hourly >= 0.2 mm | MET Norway | 1808 | 1591 | 1188 | 217 | 1.54 | 0.24 | 0.71 |  |
| MET hours | day after | 6 h >= 0.2 mm | app | 387 | 375 | 56 | 12 | 1.11 | 0.493 | 2.9 | 1184.7 |
| MET hours | day after | 6 h >= 0.2 mm | ICON | 387 | 274 | 32 | 113 | 0.79 | 0.274 | 3.343 | 805.4 |
| MET hours | day after | 6 h >= 0.2 mm | ECMWF | 387 | 378 | 62 | 9 | 1.14 | 0.469 | 2.775 | 1753.7 |
| MET hours | day after | 6 h >= 0.2 mm | MET Norway | 387 | 381 | 53 | 6 | 1.12 | 0.543 | 2.67 | 1805.6 |
| MET hours | day after | 6 h >= 1.0 mm | app | 324 | 245 | 46 | 79 | 0.9 | 0.36 | 2.9 | 1184.7 |
| MET hours | day after | 6 h >= 1.0 mm | ICON | 324 | 180 | 30 | 144 | 0.65 | 0.237 | 3.343 | 805.4 |
| MET hours | day after | 6 h >= 1.0 mm | ECMWF | 324 | 283 | 68 | 41 | 1.08 | 0.399 | 2.775 | 1753.7 |
| MET hours | day after | 6 h >= 1.0 mm | MET Norway | 324 | 294 | 68 | 30 | 1.12 | 0.439 | 2.67 | 1805.6 |
| MET hours | day after | 6 h >= 5.0 mm | app | 161 | 53 | 21 | 108 | 0.46 | 0.193 | 2.9 | 1184.7 |
| MET hours | day after | 6 h >= 5.0 mm | ICON | 161 | 34 | 20 | 127 | 0.34 | 0.109 | 3.343 | 805.4 |
| MET hours | day after | 6 h >= 5.0 mm | ECMWF | 161 | 73 | 37 | 88 | 0.68 | 0.243 | 2.775 | 1753.7 |
| MET hours | day after | 6 h >= 5.0 mm | MET Norway | 161 | 83 | 40 | 78 | 0.76 | 0.282 | 2.67 | 1805.6 |
| MET hours | day after | 6 h windows | observed | 540 | | | | | | | 2237.8 |

## Rain per 6 hours at the IMS city steps

Window ending at the step: correlation of the city amount with the gauges 0.301.

| lead | threshold | source | events | hits | false alarms | misses | freq. bias | ETS |
|---|---|---|---:|---:|---:|---:|---:|---:|
| today | >= 0.2 mm | app | 710 | 678 | 222 | 32 | 1.27 | 0.6 |
| today | >= 0.2 mm | ICON | 710 | 497 | 132 | 213 | 0.89 | 0.456 |
| today | >= 0.2 mm | ECMWF | 710 | 695 | 267 | 15 | 1.35 | 0.572 |
| today | >= 0.2 mm | IMS city amount | 710 | 306 | 44 | 404 | 0.49 | 0.298 |
| today | >= 1.0 mm | app | 561 | 445 | 144 | 116 | 1.05 | 0.528 |
| today | >= 1.0 mm | ICON | 561 | 291 | 113 | 270 | 0.72 | 0.326 |
| today | >= 1.0 mm | ECMWF | 561 | 521 | 193 | 40 | 1.27 | 0.589 |
| today | >= 1.0 mm | IMS city amount | 561 | 143 | 27 | 418 | 0.3 | 0.181 |
| today | >= 0.2 mm | IMS city rain code | 710 | 533 | 123 | 177 | 0.92 | 0.513 |
| tomorrow | >= 0.2 mm | app | 2101 | 1936 | 580 | 165 | 1.2 | 0.584 |
| tomorrow | >= 0.2 mm | ICON | 2101 | 1391 | 404 | 710 | 0.85 | 0.404 |
| tomorrow | >= 0.2 mm | ECMWF | 2101 | 1993 | 659 | 108 | 1.26 | 0.579 |
| tomorrow | >= 0.2 mm | IMS city amount | 2101 | 812 | 86 | 1289 | 0.43 | 0.265 |
| tomorrow | >= 1.0 mm | app | 1667 | 1259 | 376 | 408 | 0.98 | 0.505 |
| tomorrow | >= 1.0 mm | ICON | 1667 | 833 | 317 | 834 | 0.69 | 0.307 |
| tomorrow | >= 1.0 mm | ECMWF | 1667 | 1369 | 484 | 298 | 1.11 | 0.521 |
| tomorrow | >= 1.0 mm | IMS city amount | 1667 | 340 | 74 | 1327 | 0.25 | 0.138 |
| tomorrow | >= 0.2 mm | IMS city rain code | 2101 | 1538 | 266 | 563 | 0.86 | 0.521 |
| day after | >= 0.2 mm | app | 2038 | 1880 | 559 | 158 | 1.2 | 0.575 |
| day after | >= 0.2 mm | ICON | 2038 | 1381 | 414 | 657 | 0.88 | 0.399 |
| day after | >= 0.2 mm | ECMWF | 2038 | 1904 | 586 | 134 | 1.22 | 0.575 |
| day after | >= 0.2 mm | IMS city amount | 2038 | 815 | 141 | 1223 | 0.47 | 0.251 |
| day after | >= 1.0 mm | app | 1638 | 1216 | 383 | 422 | 0.98 | 0.478 |
| day after | >= 1.0 mm | ICON | 1638 | 843 | 296 | 795 | 0.7 | 0.315 |
| day after | >= 1.0 mm | ECMWF | 1638 | 1390 | 480 | 248 | 1.14 | 0.532 |
| day after | >= 1.0 mm | IMS city amount | 1638 | 331 | 83 | 1307 | 0.25 | 0.13 |
| day after | >= 0.2 mm | IMS city rain code | 2038 | 1496 | 292 | 542 | 0.88 | 0.498 |

Window starting at the step: correlation of the city amount with the gauges 0.347.

| lead | threshold | source | events | hits | false alarms | misses | freq. bias | ETS |
|---|---|---|---:|---:|---:|---:|---:|---:|
| today | >= 0.2 mm | app | 708 | 659 | 203 | 49 | 1.22 | 0.595 |
| today | >= 0.2 mm | ICON | 708 | 452 | 119 | 256 | 0.81 | 0.41 |
| today | >= 0.2 mm | ECMWF | 708 | 673 | 227 | 35 | 1.27 | 0.586 |
| today | >= 0.2 mm | IMS city amount | 708 | 324 | 26 | 384 | 0.49 | 0.335 |
| today | >= 1.0 mm | app | 566 | 454 | 110 | 112 | 1.0 | 0.577 |
| today | >= 1.0 mm | ICON | 566 | 290 | 88 | 276 | 0.67 | 0.342 |
| today | >= 1.0 mm | ECMWF | 566 | 501 | 164 | 65 | 1.17 | 0.585 |
| today | >= 1.0 mm | IMS city amount | 566 | 151 | 19 | 415 | 0.3 | 0.196 |
| today | >= 0.2 mm | IMS city rain code | 708 | 550 | 96 | 158 | 0.91 | 0.568 |
| tomorrow | >= 0.2 mm | app | 2095 | 1934 | 594 | 161 | 1.21 | 0.576 |
| tomorrow | >= 0.2 mm | ICON | 2095 | 1391 | 427 | 704 | 0.87 | 0.394 |
| tomorrow | >= 0.2 mm | ECMWF | 2095 | 1993 | 668 | 102 | 1.27 | 0.574 |
| tomorrow | >= 0.2 mm | IMS city amount | 2095 | 790 | 107 | 1305 | 0.43 | 0.249 |
| tomorrow | >= 1.0 mm | app | 1659 | 1234 | 393 | 425 | 0.98 | 0.485 |
| tomorrow | >= 1.0 mm | ICON | 1659 | 827 | 321 | 832 | 0.69 | 0.302 |
| tomorrow | >= 1.0 mm | ECMWF | 1659 | 1376 | 512 | 283 | 1.14 | 0.513 |
| tomorrow | >= 1.0 mm | IMS city amount | 1659 | 334 | 81 | 1325 | 0.25 | 0.133 |
| tomorrow | >= 0.2 mm | IMS city rain code | 2095 | 1489 | 278 | 606 | 0.84 | 0.491 |
| day after | >= 0.2 mm | app | 1512 | 1402 | 438 | 110 | 1.22 | 0.565 |
| day after | >= 0.2 mm | ICON | 1512 | 1050 | 323 | 462 | 0.91 | 0.406 |
| day after | >= 0.2 mm | ECMWF | 1512 | 1412 | 454 | 100 | 1.23 | 0.563 |
| day after | >= 0.2 mm | IMS city amount | 1512 | 648 | 77 | 864 | 0.48 | 0.286 |
| day after | >= 1.0 mm | app | 1221 | 893 | 306 | 328 | 0.98 | 0.456 |
| day after | >= 1.0 mm | ICON | 1221 | 626 | 239 | 595 | 0.71 | 0.304 |
| day after | >= 1.0 mm | ECMWF | 1221 | 1022 | 360 | 199 | 1.13 | 0.519 |
| day after | >= 1.0 mm | IMS city amount | 1221 | 264 | 60 | 957 | 0.27 | 0.14 |
| day after | >= 0.2 mm | IMS city rain code | 1512 | 1160 | 178 | 352 | 0.88 | 0.554 |

## By period: calm days against the 2-7 Dec storm

All three leads pooled; MAE, and in brackets the difference from the app with its 95 % interval over days and the verdict.

| variable | hours | period | n | days | best → worst |
|---|---|---|---:|---:|---|
| temperature | city hours | before the storm (to 1 Dec) | 7,350 | 9 | app + IMS blend (shipped) 1.19 (-0.10 [-0.12, -0.07], better, consistent) · IMS city 1.27 (-0.02 [-0.13, +0.07], no clear difference) · app 1.28 · ICON 1.36 (+0.08 [+0.06, +0.10], worse, consistent) · ECMWF 1.69 (+0.41 [+0.34, +0.46], worse, consistent) |
| temperature | city hours | storm (2-7 Dec) | 5,820 | 6 | app + IMS blend (shipped) 0.89 (-0.05 [-0.07, -0.03], better, consistent) · app 0.94 · ICON 0.95 (+0.02 [-0.01, +0.05], no clear difference) · IMS city 1.04 (+0.11 [+0.02, +0.18], worse, consistent) · ECMWF 1.10 (+0.17 [+0.13, +0.21], worse, consistent) |
| temperature | city hours | whole period | 13,680 | 16 | app + IMS blend (shipped) 1.04 (-0.07 [-0.10, -0.06], better, consistent) · app 1.12 · IMS city 1.16 (+0.04 [-0.04, +0.10], no clear difference) · ICON 1.17 (+0.05 [+0.03, +0.07], worse, consistent) · ECMWF 1.42 (+0.30 [+0.23, +0.37], worse, consistent) |
| temperature | INCA hours | before the storm (to 1 Dec) | 12,480 | 9 | app + IMS blend (shipped) 1.05 (-0.08 [-0.10, -0.06], better, consistent) · IMS INCA 1.08 (-0.05 [-0.14, +0.06], no clear difference) · app 1.13 · ICON 1.19 (+0.06 [+0.04, +0.08], worse, consistent) · ECMWF 1.61 (+0.48 [+0.39, +0.57], worse, consistent) |
| temperature | INCA hours | storm (2-7 Dec) | 9,840 | 6 | app + IMS blend (shipped) 0.92 (-0.11 [-0.13, -0.10], better, consistent) · IMS INCA 1.00 (-0.03 [-0.16, +0.10], no clear difference) · app 1.03 · ICON 1.07 (+0.04 [+0.01, +0.07], worse, consistent) · ECMWF 1.22 (+0.19 [+0.09, +0.27], worse, consistent) |
| temperature | INCA hours | whole period | 22,944 | 16 | app + IMS blend (shipped) 0.99 (-0.09 [-0.11, -0.07], better, consistent) · IMS INCA 1.05 (-0.03 [-0.11, +0.04], no clear difference) · app 1.08 · ICON 1.13 (+0.05 [+0.03, +0.07], worse, consistent) · ECMWF 1.43 (+0.35 [+0.25, +0.45], worse, consistent) |
| temperature | IMS hourly hours | storm (2-7 Dec) | 17,640 | 6 | app + IMS blend (shipped) 0.88 (-0.04 [-0.07, -0.02], better, consistent) · app 0.92 · ICON 0.94 (+0.02 [+0.00, +0.04], worse, consistent) · IMS city hourly 1.07 (+0.15 [+0.08, +0.20], worse, consistent) · ECMWF 1.12 (+0.20 [+0.15, +0.25], worse, consistent) |
| temperature | IMS hourly hours | whole period | 18,810 | 8 | app + IMS blend (shipped) 0.88 (-0.04 [-0.07, -0.02], better, consistent) · app 0.92 · ICON 0.94 (+0.02 [+0.01, +0.04], worse, consistent) · IMS city hourly 1.07 (+0.14 [+0.07, +0.19], worse, consistent) · ECMWF 1.12 (+0.20 [+0.15, +0.25], worse, consistent) |
| temperature | MET hours | storm (2-7 Dec) | 13,620 | 6 | app + IMS blend (shipped) 0.85 (-0.04 [-0.06, -0.01], better, consistent) · app 0.89 · ICON 0.91 (+0.02 [+0.01, +0.05], worse, consistent) · MET Norway 1.03 (+0.14 [+0.08, +0.22], worse, consistent) · ECMWF 1.09 (+0.20 [+0.14, +0.27], worse, consistent) |
| temperature | MET hours | whole period | 14,880 | 7 | app + IMS blend (shipped) 0.85 (-0.03 [-0.05, -0.01], better, consistent) · app 0.88 · ICON 0.91 (+0.03 [+0.01, +0.05], worse, consistent) · MET Norway 1.02 (+0.14 [+0.09, +0.21], worse, consistent) · ECMWF 1.08 (+0.20 [+0.15, +0.27], worse, consistent) |
| humidity | city hours | before the storm (to 1 Dec) | 7,350 | 9 | app + IMS blend (shipped) 7.25 (-0.46 [-0.69, -0.28], better, consistent) · IMS city 7.64 (-0.08 [-1.00, +0.70], no clear difference) · app 7.72 · ICON 8.11 (+0.40 [+0.28, +0.54], worse, consistent) · ECMWF 9.94 (+2.23 [+1.31, +2.99], worse, consistent) |
| humidity | city hours | storm (2-7 Dec) | 5,820 | 6 | app + IMS blend (shipped) 6.56 (-0.09 [-0.33, +0.12], no clear difference) · app 6.65 · ECMWF 7.04 (+0.39 [-0.02, +0.65], no clear difference) · ICON 7.15 (+0.49 [+0.35, +0.66], worse, consistent) · IMS city 8.83 (+2.18 [+1.21, +3.05], worse, consistent) |
| humidity | city hours | whole period | 13,680 | 16 | app + IMS blend (shipped) 6.98 (-0.29 [-0.46, -0.11], better, consistent) · app 7.27 · ICON 7.70 (+0.43 [+0.34, +0.55], worse, consistent) · IMS city 8.25 (+0.98 [+0.13, +1.78], worse, not in both halves) · ECMWF 8.71 (+1.43 [+0.75, +2.10], worse, consistent) |
| humidity | INCA hours | before the storm (to 1 Dec) | 12,480 | 9 | app + IMS blend (shipped) 6.56 (-0.14 [-0.32, +0.03], no clear difference) · app 6.70 · ICON 7.16 (+0.46 [+0.33, +0.57], worse, consistent) · IMS INCA 8.50 (+1.80 [+1.11, +2.46], worse, consistent) · ECMWF 8.81 (+2.10 [+1.32, +3.03], worse, consistent) |
| humidity | INCA hours | storm (2-7 Dec) | 9,840 | 6 | ECMWF 6.61 (-0.79 [-1.51, -0.17], better, consistent) · app + IMS blend (shipped) 7.27 (-0.13 [-0.24, -0.03], better, consistent) · IMS INCA 7.36 (-0.04 [-1.14, +0.98], no clear difference) · app 7.40 · ICON 8.02 (+0.62 [+0.45, +0.80], worse, consistent) |
| humidity | INCA hours | whole period | 22,944 | 16 | app + IMS blend (shipped) 6.92 (-0.13 [-0.24, -0.03], better, consistent) · app 7.05 · ICON 7.58 (+0.53 [+0.43, +0.64], worse, consistent) · ECMWF 7.85 (+0.80 [-0.09, +1.75], no clear difference) · IMS INCA 8.05 (+1.00 [+0.24, +1.72], worse, consistent) |
| humidity | IMS hourly hours | storm (2-7 Dec) | 17,640 | 6 | app + IMS blend (shipped) 6.54 (-0.06 [-0.17, +0.07], no clear difference) · app 6.60 · ECMWF 7.03 (+0.43 [+0.03, +0.79], worse, consistent) · ICON 7.05 (+0.45 [+0.34, +0.58], worse, consistent) · IMS city hourly 8.68 (+2.08 [+1.17, +3.15], worse, consistent) |
| humidity | IMS hourly hours | whole period | 18,810 | 8 | app + IMS blend (shipped) 6.64 (-0.04 [-0.15, +0.08], no clear difference) · app 6.68 · ICON 7.12 (+0.45 [+0.33, +0.57], worse, consistent) · ECMWF 7.17 (+0.49 [+0.10, +0.88], worse, consistent) · IMS city hourly 8.79 (+2.11 [+1.26, +3.13], worse, consistent) |
| humidity | MET hours | storm (2-7 Dec) | 13,620 | 6 | MET Norway 6.04 (-0.25 [-0.60, +0.30], no clear difference) · app + IMS blend (shipped) 6.24 (-0.05 [-0.17, +0.08], no clear difference) · app 6.29 · ECMWF 6.69 (+0.39 [+0.19, +0.72], worse, consistent) · ICON 6.75 (+0.46 [+0.30, +0.63], worse, consistent) |
| humidity | MET hours | whole period | 14,880 | 7 | MET Norway 6.21 (-0.19 [-0.56, +0.31], no clear difference) · app + IMS blend (shipped) 6.38 (-0.02 [-0.13, +0.13], no clear difference) · app 6.40 · ICON 6.84 (+0.44 [+0.29, +0.59], worse, consistent) · ECMWF 6.90 (+0.50 [+0.24, +0.96], worse, consistent) |
| wind | city hours | before the storm (to 1 Dec) | 6,370 | 9 | IMS city 4.04 (-0.61 [-1.11, -0.10], better, consistent) · app + IMS blend (shipped) 4.13 (-0.52 [-0.72, -0.33], better, consistent) · app 4.65 · ICON 4.80 (+0.15 [-0.03, +0.31], no clear difference) · ECMWF 5.22 (+0.56 [+0.34, +0.88], worse, consistent) |
| wind | city hours | storm (2-7 Dec) | 4,995 | 6 | app + IMS blend (shipped) 5.20 (-0.43 [-0.73, -0.15], better, consistent) · app 5.62 · IMS city 5.91 (+0.29 [-0.57, +1.12], no clear difference) · ICON 5.92 (+0.29 [+0.15, +0.48], worse, consistent) · ECMWF 6.18 (+0.56 [+0.32, +0.74], worse, consistent) |
| wind | city hours | whole period | 11,790 | 16 | app + IMS blend (shipped) 4.64 (-0.48 [-0.65, -0.30], better, consistent) · IMS city 4.90 (-0.22 [-0.71, +0.31], no clear difference) · app 5.12 · ICON 5.34 (+0.22 [+0.09, +0.34], worse, consistent) · ECMWF 5.68 (+0.56 [+0.39, +0.74], worse, consistent) |
| wind | INCA hours | before the storm (to 1 Dec) | 10,920 | 9 | IMS INCA 4.39 (-0.86 [-1.16, -0.47], better, consistent) · app + IMS blend (shipped) 4.63 (-0.62 [-0.78, -0.48], better, consistent) · app 5.25 · ICON 5.27 (+0.02 [-0.15, +0.22], no clear difference) · ECMWF 5.90 (+0.65 [+0.44, +0.82], worse, consistent) |
| wind | INCA hours | storm (2-7 Dec) | 8,323 | 6 | IMS INCA 5.11 (-2.27 [-2.80, -1.76], better, consistent) · app + IMS blend (shipped) 6.26 (-1.13 [-1.33, -0.89], better, consistent) · app 7.38 · ICON 7.70 (+0.32 [+0.10, +0.53], worse, consistent) · ECMWF 7.76 (+0.38 [+0.13, +0.64], worse, consistent) |
| wind | INCA hours | whole period | 19,711 | 16 | IMS INCA 4.73 (-1.51 [-1.98, -1.07], better, consistent) · app + IMS blend (shipped) 5.40 (-0.84 [-1.02, -0.68], better, consistent) · app 6.24 · ICON 6.39 (+0.15 [-0.01, +0.31], no clear difference) · ECMWF 6.76 (+0.52 [+0.34, +0.69], worse, consistent) |
| wind | IMS hourly hours | storm (2-7 Dec) | 15,151 | 6 | app + IMS blend (shipped) 5.29 (-0.53 [-0.77, -0.32], better, consistent) · app 5.83 · IMS city hourly 5.88 (+0.06 [-0.68, +0.72], no clear difference) · ICON 6.16 (+0.33 [+0.17, +0.56], worse, consistent) · ECMWF 6.30 (+0.48 [+0.28, +0.62], worse, consistent) |
| wind | IMS hourly hours | whole period | 16,129 | 8 | app + IMS blend (shipped) 5.33 (-0.53 [-0.76, -0.33], better, consistent) · app 5.87 · IMS city hourly 5.88 (+0.01 [-0.73, +0.64], no clear difference) · ICON 6.19 (+0.33 [+0.17, +0.53], worse, consistent) · ECMWF 6.35 (+0.48 [+0.29, +0.62], worse, consistent) |
| wind | MET hours | storm (2-7 Dec) | 11,668 | 6 | app + IMS blend (shipped) 5.29 (-0.51 [-0.78, -0.26], better, consistent) · app 5.80 · ICON 6.03 (+0.23 [+0.12, +0.42], worse, consistent) · ECMWF 6.34 (+0.54 [+0.35, +0.68], worse, consistent) · MET Norway 7.74 (+1.94 [+1.22, +2.51], worse, consistent) |
| wind | MET hours | whole period | 12,718 | 7 | app + IMS blend (shipped) 5.35 (-0.51 [-0.76, -0.28], better, consistent) · app 5.86 · ICON 6.10 (+0.24 [+0.13, +0.42], worse, consistent) · ECMWF 6.41 (+0.55 [+0.39, +0.67], worse, consistent) · MET Norway 7.80 (+1.94 [+1.29, +2.47], worse, consistent) |

## Rain on 2 Dec 2026 (UTC day = Israel 02:00 to 02:00)

Station mean of the total (mm) over the 6-hour blocks every source of that issue covers; '–' = not logged at that issue. Central coast: Coastal plain stations at 31.6–32.5° N.

| issued (UTC) | window | lead h | stations | observed | app | ICON | ECMWF | IMS city file | IMS city hourly | MET Norway |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2026-11-30 00:40 (all) | 12-02 00-12-02 18 UTC | 47–65 | 28 | 12.6 | 7.8 | 5.9 | 10.7 | 2.4 | – | – |
| 2026-11-30 00:40 (central coast) | 12-02 00-12-02 18 UTC | 47–65 | 2 | 13.3 | 14.8 | 11.0 | 20.6 | 1.8 | – | – |
| 2026-11-30 06:40 (all) | 12-02 00-12-02 18 UTC | 41–59 | 28 | 12.6 | 8.9 | 6.8 | 12.0 | 2.3 | – | – |
| 2026-11-30 06:40 (central coast) | 12-02 00-12-02 18 UTC | 41–59 | 2 | 13.3 | 19.4 | 13.7 | 28.1 | 3.0 | – | – |
| 2026-11-30 18:40 (all) | 12-02 00-12-02 18 UTC | 29–47 | 28 | 12.6 | 6.4 | 4.9 | 8.7 | 1.7 | – | – |
| 2026-11-30 18:40 (central coast) | 12-02 00-12-02 18 UTC | 29–47 | 2 | 13.3 | 13.7 | 7.7 | 22.6 | 12.0 | – | – |
| 2026-12-01 06:40 (all) | 12-02 00-12-03 00 UTC | 17–41 | 28 | 14.6 | 8.4 | 6.0 | 11.9 | 1.0 | – | – |
| 2026-12-01 06:40 (central coast) | 12-02 00-12-03 00 UTC | 17–41 | 2 | 16.0 | 19.0 | 16.8 | 22.2 | 2.1 | – | – |
| 2026-12-01 12:40 (all) | 12-02 00-12-03 00 UTC | 11–35 | 28 | 14.6 | 7.6 | 5.2 | 11.3 | 1.0 | – | – |
| 2026-12-01 12:40 (central coast) | 12-02 00-12-03 00 UTC | 11–35 | 2 | 16.0 | 18.9 | 14.4 | 25.7 | 2.1 | – | – |
| 2026-12-01 18:40 (all) | 12-02 00-12-03 00 UTC | 5–29 | 28 | 14.6 | 8.0 | 5.1 | 12.4 | 2.9 | 13.7 | – |
| 2026-12-01 18:40 (central coast) | 12-02 00-12-03 00 UTC | 5–29 | 2 | 16.0 | 18.6 | 12.2 | 28.2 | 4.9 | 16.2 | – |
| 2026-12-02 06:40 (all) | 12-02 12-12-03 00 UTC | 5–17 | 29 | 4.4 | 3.7 | 3.2 | 4.5 | 2.1 | 3.1 | – |
| 2026-12-02 06:40 (central coast) | 12-02 12-12-03 00 UTC | 5–17 | 2 | 2.9 | 10.9 | 11.1 | 10.7 | 3.8 | 3.5 | – |
| 2026-12-02 12:40 (all) | 12-02 18-12-03 00 UTC | 5–11 | 29 | 2.2 | 1.9 | 1.8 | 1.9 | 0.1 | – | 2.0 |
| 2026-12-02 12:40 (central coast) | 12-02 18-12-03 00 UTC | 5–11 | 2 | 2.8 | 7.1 | 9.4 | 3.7 | 0.0 | – | 5.0 |

Central-coast stations, each issue (observed / app / ICON / ECMWF / city file / IMS hourly / MET, mm):

- 2026-11-30 00:40: 46: 17 / 12 / 9 / 16 / 1 / – / –; 275: 10 / 18 / 13 / 26 / 2 / – / –
- 2026-11-30 06:40: 46: 17 / 14 / 10 / 21 / 0 / – / –; 275: 10 / 24 / 17 / 35 / 6 / – / –
- 2026-11-30 18:40: 46: 17 / 12 / 7 / 20 / 3 / – / –; 275: 10 / 15 / 9 / 25 / 21 / – / –
- 2026-12-01 06:40: 46: 17 / 17 / 14 / 22 / 1 / – / –; 275: 15 / 21 / 19 / 23 / 3 / – / –
- 2026-12-01 12:40: 46: 17 / 16 / 13 / 21 / 1 / – / –; 275: 15 / 22 / 16 / 30 / 3 / – / –
- 2026-12-01 18:40: 46: 17 / 16 / 11 / 24 / 7 / 11 / –; 275: 15 / 21 / 14 / 32 / 3 / 21 / –
- 2026-12-02 06:40: 46: 0 / 9 / 10 / 7 / 7 / 0 / –; 275: 6 / 13 / 12 / 14 / 0 / 6 / –
- 2026-12-02 12:40: 46: 0 / 7 / 9 / 5 / 0 / – / 6; 275: 6 / 7 / 10 / 3 / 0 / – / 4

## IMS shares on held-out issues

(1 − w) · app + w · IMS at full share, on issues after the ranking of 1 Dec (not used to choose the proposed shares). Δ against the current share, 95 % interval over days.

| variable | IMS source | lead | n | days | current → proposed | Δ [95 %] | halves | verdict | best w here (MAE) |
|---|---|---|---:|---:|---|---|---|---|---|
| wind | city | today | 796 | 7 | 5.290 → 5.453 (0.4 → 0.7) | +0.162 [-0.166, +0.482] | +0.279 / -0.003 | no clear difference | 0.4 (5.290) |
| wind | city | tomorrow | 2,156 | 7 | 5.263 → 5.355 (0.4 → 0.7) | +0.092 [-0.201, +0.352] | +0.184 / -0.012 | no clear difference | 0.5 (5.259) |
| wind | city | day after | 1,740 | 6 | 5.576 → 5.709 (0.4 → 0.7) | +0.133 [-0.156, +0.471] | +0.353 / -0.025 | no clear difference | 0.4 (5.576) |
| wind | city | all leads | 4,692 | 7 | 5.384 → 5.503 (0.4 → 0.7) | +0.119 [-0.178, +0.387] | +0.256 / -0.017 | no clear difference | 0.4 (5.384) |
| wind | inca | today | 1,716 | 8 | 6.029 → 5.264 (0.4 → 0.7) | -0.765 [-1.010, -0.522] | -0.788 / -0.749 | better, consistent | 0.9 (5.111) |
| wind | inca | tomorrow | 3,296 | 7 | 5.840 → 5.191 (0.4 → 0.7) | -0.649 [-0.852, -0.456] | -0.561 / -0.762 | better, consistent | 1.0 (5.037) |
| wind | inca | day after | 2,624 | 6 | 5.963 → 5.318 (0.4 → 0.7) | -0.645 [-0.822, -0.484] | -0.478 / -0.781 | better, consistent | 1.0 (5.181) |
| wind | inca | all leads | 7,636 | 8 | 5.925 → 5.251 (0.4 → 0.7) | -0.674 [-0.862, -0.499] | -0.707 / -0.657 | better, consistent | 0.9 (5.107) |
| temperature | city | today | 930 | 7 | 0.853 → 0.883 (0.3 → 0.5) | +0.031 [-0.004, +0.061] | +0.022 / +0.043 | no clear difference | 0.2 (0.850) |
| temperature | city | tomorrow | 2,520 | 7 | 0.860 → 0.874 (0.3 → 0.5) | +0.014 [-0.004, +0.026] | +0.007 / +0.022 | no clear difference | 0.3 (0.860) |
| temperature | city | day after | 2,040 | 6 | 0.866 → 0.878 (0.3 → 0.5) | +0.012 [+0.001, +0.022] | +0.020 / +0.007 | worse, consistent | 0.3 (0.866) |
| temperature | city | all leads | 5,490 | 7 | 0.861 → 0.877 (0.3 → 0.5) | +0.016 [-0.001, +0.029] | +0.014 / +0.018 | no clear difference | 0.3 (0.861) |
| temperature | inca | today | 2,040 | 8 | 0.872 → 0.819 (0.3 → 0.6) | -0.053 [-0.091, -0.003] | -0.065 / -0.045 | better, consistent | 0.6 (0.819) |
| temperature | inca | tomorrow | 3,936 | 7 | 0.855 → 0.854 (0.3 → 0.6) | -0.001 [-0.052, +0.050] | +0.007 / -0.011 | no clear difference | 0.5 (0.842) |
| temperature | inca | day after | 3,168 | 6 | 0.857 → 0.853 (0.3 → 0.6) | -0.004 [-0.025, +0.023] | -0.001 / -0.006 | no clear difference | 0.5 (0.840) |
| temperature | inca | all leads | 9,144 | 8 | 0.859 → 0.846 (0.3 → 0.6) | -0.014 [-0.051, +0.027] | -0.047 / +0.002 | no clear difference | 0.5 (0.838) |
| humidity | city | today | 930 | 7 | 5.864 → 6.220 (0.2 → 0.4) | +0.356 [-0.039, +0.660] | +0.210 / +0.558 | no clear difference | 0.1 (5.809) |
| humidity | city | tomorrow | 2,520 | 7 | 6.343 → 6.585 (0.2 → 0.4) | +0.242 [+0.064, +0.414] | +0.085 / +0.414 | worse, consistent | 0.2 (6.343) |
| humidity | city | day after | 2,040 | 6 | 6.709 → 6.885 (0.2 → 0.4) | +0.175 [+0.073, +0.301] | +0.201 / +0.157 | worse, consistent | 0.2 (6.709) |
| humidity | city | all leads | 5,490 | 7 | 6.398 → 6.635 (0.2 → 0.4) | +0.237 [+0.071, +0.373] | +0.146 / +0.324 | worse, consistent | 0.1 (6.395) |
| humidity | inca | today | 2,040 | 8 | 7.223 → 6.777 (0.0 → 0.2) | -0.446 [-0.662, -0.239] | -0.641 / -0.309 | better, consistent | 0.6 (6.370) |
| humidity | inca | tomorrow | 3,936 | 7 | 6.993 → 6.803 (0.0 → 0.2) | -0.190 [-0.403, +0.019] | -0.272 / -0.096 | no clear difference | 0.3 (6.769) |
| humidity | inca | day after | 3,168 | 6 | 7.389 → 7.177 (0.0 → 0.2) | -0.212 [-0.378, -0.095] | -0.340 / -0.117 | better, consistent | 0.4 (7.122) |
| humidity | inca | all leads | 9,144 | 8 | 7.182 → 6.927 (0.0 → 0.2) | -0.255 [-0.449, -0.086] | -0.561 / -0.109 | better, consistent | 0.4 (6.835) |

## MET Norway now, or the app's copy from 24 / 48 h ago

On the MET issues (00/12 UTC) with a logged app forecast 24 or 48 h older for the same hours. Δ against fresh MET, 95 % interval over days.

| age | variable | lead | n | days | best → worst |
|---|---|---|---:|---:|---|
| 24 h | temperature | today | 3,690 | 7 | app (fresh) 0.85 (-0.14 [-0.26, -0.04], better, consistent) · app 24 h old 0.87 (-0.13 [-0.23, -0.04], better, consistent) · MET Norway (fresh) 1.00 · ECMWF (fresh, Open-Meteo) 1.06 (+0.07 [+0.04, +0.10], worse, consistent) |
| 24 h | temperature | tomorrow | 5,580 | 6 | app (fresh) 0.89 (-0.15 [-0.20, -0.10], better, consistent) · app 24 h old 0.93 (-0.10 [-0.15, -0.06], better, consistent) · MET Norway (fresh) 1.03 · ECMWF (fresh, Open-Meteo) 1.09 (+0.06 [+0.03, +0.07], worse, consistent) |
| 24 h | humidity | today | 3,690 | 7 | app (fresh) 6.05 (-0.07 [-0.80, +0.46], no clear difference) · MET Norway (fresh) 6.12 · app 24 h old 6.54 (+0.43 [-0.20, +0.94], no clear difference) · ECMWF (fresh, Open-Meteo) 6.83 (+0.72 [+0.31, +1.13], worse, consistent) |
| 24 h | humidity | tomorrow | 5,580 | 6 | MET Norway (fresh) 6.35 · app (fresh) 6.51 (+0.16 [-0.42, +0.48], no clear difference) · app 24 h old 7.01 (+0.66 [+0.02, +1.01], worse, consistent) · ECMWF (fresh, Open-Meteo) 7.05 (+0.70 [+0.33, +0.97], worse, consistent) |
| 24 h | wind | today | 3,154 | 7 | app 24 h old 5.81 (-1.85 [-2.61, -0.87], better, consistent) · app (fresh) 5.94 (-1.72 [-2.48, -0.84], better, consistent) · ECMWF (fresh, Open-Meteo) 6.41 (-1.25 [-1.93, -0.40], better, consistent) · MET Norway (fresh) 7.66 |
| 24 h | wind | tomorrow | 4,762 | 6 | app (fresh) 5.99 (-2.08 [-2.50, -1.38], better, consistent) · app 24 h old 6.13 (-1.94 [-2.49, -1.06], better, consistent) · ECMWF (fresh, Open-Meteo) 6.59 (-1.49 [-1.86, -0.87], better, consistent) · MET Norway (fresh) 8.07 |
| 48 h | temperature | today | 2,790 | 6 | app (fresh) 0.87 (-0.11 [-0.26, -0.03], better, consistent) · app 48 h old 0.93 (-0.05 [-0.19, +0.03], no clear difference) · MET Norway (fresh) 0.98 · ECMWF (fresh, Open-Meteo) 1.05 (+0.07 [+0.04, +0.13], worse, consistent) |
| 48 h | humidity | today | 2,790 | 6 | MET Norway (fresh) 6.04 · app (fresh) 6.12 (+0.07 [-0.95, +0.48], no clear difference) · ECMWF (fresh, Open-Meteo) 6.80 (+0.76 [+0.31, +1.00], worse, consistent) · app 48 h old 7.08 (+1.04 [+0.15, +1.43], worse, consistent) |
| 48 h | wind | today | 2,374 | 6 | app 48 h old 6.30 (-2.02 [-2.67, -0.39], better, consistent) · app (fresh) 6.35 (-1.97 [-2.62, -0.71], better, consistent) · ECMWF (fresh, Open-Meteo) 6.83 (-1.48 [-2.05, -0.24], better, consistent) · MET Norway (fresh) 8.31 |

### Rain: MET now against the old app copy

Hits, false alarms and misses of 'at least x mm' against the gauges, ETS (higher is better), frequency bias (1 = as often as observed) and the amount's MAE (mm), each source on the same hours or 6-hour windows.

| hours | lead | test | source | events | hits | false alarms | misses | freq. bias | ETS | MAE mm | total mm |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 24 h | today | hourly >= 0.2 mm | MET Norway (fresh) | 1476 | 1312 | 911 | 164 | 1.51 | 0.285 | 0.69 |  |
| 24 h | today | hourly >= 0.2 mm | ECMWF (fresh, Open-Meteo) | 1476 | 1247 | 795 | 229 | 1.38 | 0.298 | 0.67 |  |
| 24 h | today | hourly >= 0.2 mm | app 24 h old | 1476 | 1052 | 635 | 424 | 1.14 | 0.265 | 0.654 |  |
| 24 h | today | hourly >= 0.2 mm | app (fresh) | 1476 | 1046 | 575 | 430 | 1.1 | 0.285 | 0.651 |  |
| 24 h | today | 6 h >= 0.2 mm | MET Norway (fresh) | 344 | 328 | 47 | 16 | 1.09 | 0.482 | 2.435 | 1684.4 |
| 24 h | today | 6 h >= 0.2 mm | ECMWF (fresh, Open-Meteo) | 344 | 337 | 53 | 7 | 1.13 | 0.487 | 2.516 | 1612.8 |
| 24 h | today | 6 h >= 0.2 mm | app 24 h old | 344 | 332 | 51 | 12 | 1.11 | 0.475 | 2.79 | 1084.9 |
| 24 h | today | 6 h >= 0.2 mm | app (fresh) | 344 | 325 | 34 | 19 | 1.04 | 0.559 | 2.759 | 1062.5 |
| 24 h | today | 6 h >= 1.0 mm | MET Norway (fresh) | 279 | 253 | 42 | 26 | 1.06 | 0.544 | 2.435 | 1684.4 |
| 24 h | today | 6 h >= 1.0 mm | ECMWF (fresh, Open-Meteo) | 279 | 252 | 46 | 27 | 1.07 | 0.518 | 2.516 | 1612.8 |
| 24 h | today | 6 h >= 1.0 mm | app 24 h old | 279 | 212 | 47 | 67 | 0.93 | 0.349 | 2.79 | 1084.9 |
| 24 h | today | 6 h >= 1.0 mm | app (fresh) | 279 | 210 | 28 | 69 | 0.85 | 0.424 | 2.759 | 1062.5 |
| 24 h | today | 6 h >= 5.0 mm | MET Norway (fresh) | 138 | 87 | 25 | 51 | 0.81 | 0.419 | 2.435 | 1684.4 |
| 24 h | today | 6 h >= 5.0 mm | ECMWF (fresh, Open-Meteo) | 138 | 77 | 23 | 61 | 0.72 | 0.365 | 2.516 | 1612.8 |
| 24 h | today | 6 h >= 5.0 mm | app 24 h old | 138 | 61 | 14 | 77 | 0.54 | 0.302 | 2.79 | 1084.9 |
| 24 h | today | 6 h >= 5.0 mm | app (fresh) | 138 | 58 | 14 | 80 | 0.52 | 0.284 | 2.759 | 1062.5 |
| 24 h | today | 6 h windows | observed | 479 | | | | | | | 1986.2 |
| 24 h | tomorrow | hourly >= 0.2 mm | MET Norway (fresh) | 2361 | 2092 | 1477 | 269 | 1.51 | 0.254 | 0.703 |  |
| 24 h | tomorrow | hourly >= 0.2 mm | ECMWF (fresh, Open-Meteo) | 2361 | 1989 | 1449 | 372 | 1.46 | 0.231 | 0.696 |  |
| 24 h | tomorrow | hourly >= 0.2 mm | app 24 h old | 2361 | 1735 | 1175 | 626 | 1.23 | 0.222 | 0.683 |  |
| 24 h | tomorrow | hourly >= 0.2 mm | app (fresh) | 2361 | 1783 | 1078 | 578 | 1.21 | 0.26 | 0.679 |  |
| 24 h | tomorrow | 6 h >= 0.2 mm | MET Norway (fresh) | 490 | 484 | 70 | 6 | 1.13 | 0.541 | 2.631 | 2304.7 |
| 24 h | tomorrow | 6 h >= 0.2 mm | ECMWF (fresh, Open-Meteo) | 490 | 484 | 80 | 6 | 1.15 | 0.489 | 2.742 | 2241.9 |
| 24 h | tomorrow | 6 h >= 0.2 mm | app 24 h old | 490 | 478 | 73 | 12 | 1.12 | 0.502 | 2.959 | 1543.0 |
| 24 h | tomorrow | 6 h >= 0.2 mm | app (fresh) | 490 | 473 | 61 | 17 | 1.09 | 0.543 | 2.888 | 1637.1 |
| 24 h | tomorrow | 6 h >= 1.0 mm | MET Norway (fresh) | 411 | 377 | 83 | 34 | 1.12 | 0.466 | 2.631 | 2304.7 |
| 24 h | tomorrow | 6 h >= 1.0 mm | ECMWF (fresh, Open-Meteo) | 411 | 361 | 87 | 50 | 1.09 | 0.405 | 2.742 | 2241.9 |
| 24 h | tomorrow | 6 h >= 1.0 mm | app 24 h old | 411 | 318 | 70 | 93 | 0.94 | 0.346 | 2.959 | 1543.0 |
| 24 h | tomorrow | 6 h >= 1.0 mm | app (fresh) | 411 | 333 | 62 | 78 | 0.96 | 0.409 | 2.888 | 1637.1 |
| 24 h | tomorrow | 6 h >= 5.0 mm | MET Norway (fresh) | 209 | 116 | 45 | 93 | 0.77 | 0.327 | 2.631 | 2304.7 |
| 24 h | tomorrow | 6 h >= 5.0 mm | ECMWF (fresh, Open-Meteo) | 209 | 107 | 39 | 102 | 0.7 | 0.308 | 2.742 | 2241.9 |
| 24 h | tomorrow | 6 h >= 5.0 mm | app 24 h old | 209 | 70 | 26 | 139 | 0.46 | 0.198 | 2.959 | 1543.0 |
| 24 h | tomorrow | 6 h >= 5.0 mm | app (fresh) | 209 | 90 | 30 | 119 | 0.57 | 0.264 | 2.888 | 1637.1 |
| 24 h | tomorrow | 6 h windows | observed | 688 | | | | | | | 2900.9 |
| 48 h | today | hourly >= 0.2 mm | MET Norway (fresh) | 1253 | 1167 | 686 | 86 | 1.48 | 0.308 | 0.804 |  |
| 48 h | today | hourly >= 0.2 mm | ECMWF (fresh, Open-Meteo) | 1253 | 1121 | 573 | 132 | 1.35 | 0.343 | 0.779 |  |
| 48 h | today | hourly >= 0.2 mm | app 48 h old | 1253 | 950 | 609 | 303 | 1.24 | 0.22 | 0.784 |  |
| 48 h | today | hourly >= 0.2 mm | app (fresh) | 1253 | 973 | 443 | 280 | 1.13 | 0.322 | 0.762 |  |
| 48 h | today | 6 h >= 0.2 mm | MET Norway (fresh) | 263 | 256 | 30 | 7 | 1.09 | 0.56 | 2.806 | 1510.5 |
| 48 h | today | 6 h >= 0.2 mm | ECMWF (fresh, Open-Meteo) | 263 | 259 | 34 | 4 | 1.11 | 0.542 | 2.901 | 1443.2 |
| 48 h | today | 6 h >= 0.2 mm | app 48 h old | 263 | 253 | 34 | 10 | 1.09 | 0.496 | 3.371 | 949.5 |
| 48 h | today | 6 h >= 0.2 mm | app (fresh) | 263 | 254 | 22 | 9 | 1.05 | 0.628 | 3.234 | 942.6 |
| 48 h | today | 6 h >= 1.0 mm | MET Norway (fresh) | 224 | 209 | 29 | 15 | 1.06 | 0.581 | 2.806 | 1510.5 |
| 48 h | today | 6 h >= 1.0 mm | ECMWF (fresh, Open-Meteo) | 224 | 207 | 30 | 17 | 1.06 | 0.559 | 2.901 | 1443.2 |
| 48 h | today | 6 h >= 1.0 mm | app 48 h old | 224 | 184 | 39 | 40 | 1.0 | 0.364 | 3.371 | 949.5 |
| 48 h | today | 6 h >= 1.0 mm | app (fresh) | 224 | 182 | 19 | 42 | 0.9 | 0.483 | 3.234 | 942.6 |
| 48 h | today | 6 h >= 5.0 mm | MET Norway (fresh) | 130 | 87 | 21 | 43 | 0.83 | 0.429 | 2.806 | 1510.5 |
| 48 h | today | 6 h >= 5.0 mm | ECMWF (fresh, Open-Meteo) | 130 | 76 | 18 | 54 | 0.72 | 0.369 | 2.901 | 1443.2 |
| 48 h | today | 6 h >= 5.0 mm | app 48 h old | 130 | 52 | 11 | 78 | 0.48 | 0.247 | 3.371 | 949.5 |
| 48 h | today | 6 h >= 5.0 mm | app (fresh) | 130 | 58 | 11 | 72 | 0.53 | 0.285 | 3.234 | 942.6 |
| 48 h | today | 6 h windows | observed | 360 | | | | | | | 1792.2 |

## Which hour the hourly rain belongs to

Correlation with the gauge's hourly rain read an hour before, at and an hour after each source's stamp (the gauge's hour ends at its stamp).

| source | gauge hour before | same stamp | gauge hour after |
|---|---:|---:|---:|
| hourly_rain | 0.216 | 0.19 | 0.207 |
| hourly_chance | 0.349 | 0.359 | 0.359 |
| met_rain | 0.327 | 0.319 | 0.326 |
| app_rain | 0.341 | 0.338 | 0.343 |
| app_chance | 0.413 | 0.415 | 0.415 |

