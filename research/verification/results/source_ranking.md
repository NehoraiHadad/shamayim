# Forecast sources against IMS stations: who is closest, and how sure

Question (owner, 1 Dec 2026): is the IMS's own forecast consistently closer to the IMS stations than the app's models,
per variable and lead? Tested on the Worker's forecast log, 23 Nov – 1 Dec 2026 (33 issues, 9 valid days, 32 stations
within 3 km of a logged point; `source_ranking.py`, tables below), and set against the held-out scorecards of
2025-11 – 2026-11 (`scorecard.md`, `rain_calibration.md`, `scorecard_cloud.md`, `cloud_ground.md`), which have the
models only. Every comparison uses the same station-hours for all sources. "Consistent" = the 95 % interval from
resampling valid days excludes zero **and** both halves of the days agree; the share of stations is given too.

## Verdict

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

## Ranking per variable (MAE, lower is better; Δ against the app, 95 % interval)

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

## Tables (33 log entries, 2026-11-23 13:00 to 2026-12-01 13:00 UTC, 32 stations within 3 km of a logged point)

Mean absolute error (°C, % RH, km/h; for the chance of rain, the Brier score) and bias. Δ app: the source's error minus the app's on the same rows, with a 95 % interval from resampling the valid days; halves: Δ in the first and second half of the days; stations: where the source beats the app. Rows sorted best first.

### Summary

| variable | hours | lead | n | days | best → worst (MAE) | IMS source − app [95 %], verdict |
|---|---|---|---:|---:|---|---|
| temperature | city hours | today | 1,170 | 9 | 50/50 app & city 1.08 · app + IMS blend (shipped) 1.09 · IMS city 1.20 · app 1.20 · ICON 1.23 · ECMWF 1.56 | IMS city: -0.00 [-0.19, +0.15], no clear difference |
| temperature | city hours | tomorrow | 3,150 | 8 | 50/50 app & city 1.18 · app + IMS blend (shipped) 1.19 · IMS city 1.27 · app 1.29 · ICON 1.37 · ECMWF 1.70 | IMS city: -0.01 [-0.12, +0.07], no clear difference |
| temperature | city hours | day after | 2,760 | 7 | 50/50 app & city 1.21 · app + IMS blend (shipped) 1.22 · IMS city 1.29 · app 1.31 · ICON 1.41 · ECMWF 1.77 | IMS city: -0.02 [-0.17, +0.10], no clear difference |
| temperature | INCA hours | today | 2,536 | 9 | 50/50 app & INCA 0.89 · app + IMS blend (shipped) 0.97 · IMS INCA 0.98 · app 1.05 · ICON 1.09 · ECMWF 1.50 | IMS INCA: -0.08 [-0.17, +0.04], no clear difference |
| temperature | INCA hours | tomorrow | 4,992 | 8 | 50/50 app & INCA 0.99 · app + IMS blend (shipped) 1.04 · IMS INCA 1.08 · app 1.11 · ICON 1.17 · ECMWF 1.61 | IMS INCA: -0.03 [-0.13, +0.09], no clear difference |
| temperature | INCA hours | day after | 4,352 | 7 | 50/50 app & INCA 1.05 · app + IMS blend (shipped) 1.10 · IMS INCA 1.15 · app 1.18 · ICON 1.25 · ECMWF 1.72 | IMS INCA: -0.03 [-0.17, +0.12], no clear difference |
| temperature | city and INCA hours | today | 234 | 9 | app + IMS blend (shipped) 0.91 · mean of city & INCA 0.92 · app 0.99 · ICON 1.05 · IMS INCA 1.08 · IMS city 1.15 · ECMWF 1.30 | IMS city: +0.16 [-0.02, +0.31], no clear difference; IMS INCA: +0.09 [-0.00, +0.20], no clear difference |
| temperature | city and INCA hours | tomorrow | 630 | 8 | mean of city & INCA 0.96 · app + IMS blend (shipped) 1.00 · IMS INCA 1.05 · app 1.09 · ICON 1.16 · IMS city 1.18 · ECMWF 1.49 | IMS city: +0.09 [-0.01, +0.17], no clear difference; IMS INCA: -0.04 [-0.19, +0.11], no clear difference |
| temperature | city and INCA hours | day after | 552 | 7 | mean of city & INCA 0.95 · app + IMS blend (shipped) 1.05 · IMS INCA 1.09 · app 1.15 · IMS city 1.18 · ICON 1.24 · ECMWF 1.55 | IMS city: +0.03 [-0.07, +0.14], no clear difference; IMS INCA: -0.06 [-0.19, +0.09], no clear difference |
| humidity | city hours | today | 1,170 | 9 | 50/50 app & city 6.09 · app + IMS blend (shipped) 6.38 · app 6.98 · IMS city 7.00 · ICON 7.22 · ECMWF 9.68 | IMS city: +0.02 [-1.80, +1.52], no clear difference |
| humidity | city hours | tomorrow | 3,150 | 8 | 50/50 app & city 6.85 · app + IMS blend (shipped) 7.17 · IMS city 7.44 · app 7.66 · ICON 7.97 · ECMWF 9.87 | IMS city: -0.22 [-1.04, +0.46], no clear difference |
| humidity | city hours | day after | 2,760 | 7 | 50/50 app & city 7.36 · app + IMS blend (shipped) 7.60 · IMS city 7.88 · app 8.03 · ICON 8.54 · ECMWF 10.16 | IMS city: -0.15 [-0.85, +0.52], no clear difference |
| humidity | INCA hours | today | 2,536 | 9 | app + IMS blend (shipped) 5.69 · 50/50 app & INCA 5.86 · app 5.90 · ICON 6.26 · IMS INCA 7.38 · ECMWF 8.18 | IMS INCA: +1.48 [+0.83, +2.27], worse, consistent |
| humidity | INCA hours | tomorrow | 4,992 | 8 | app + IMS blend (shipped) 6.22 · app 6.37 · 50/50 app & INCA 6.69 · ICON 6.76 · IMS INCA 8.45 · ECMWF 8.59 | IMS INCA: +2.08 [+1.39, +2.68], worse, consistent |
| humidity | INCA hours | day after | 4,352 | 7 | app + IMS blend (shipped) 7.17 · app 7.26 · 50/50 app & INCA 7.42 · ICON 7.81 · IMS INCA 9.09 · ECMWF 9.36 | IMS INCA: +1.83 [+0.76, +2.73], worse, consistent |
| humidity | city and INCA hours | today | 234 | 9 | app + IMS blend (shipped) 5.25 · app 5.56 · ICON 6.00 · mean of city & INCA 6.17 · IMS city 7.24 · ECMWF 7.82 · IMS INCA 8.12 | IMS city: +1.69 [+0.27, +2.99], worse, consistent; IMS INCA: +2.56 [+1.21, +3.83], worse, consistent |
| humidity | city and INCA hours | tomorrow | 630 | 8 | app + IMS blend (shipped) 5.62 · app 5.91 · ICON 6.31 · mean of city & INCA 6.42 · IMS city 7.01 · ECMWF 8.13 · IMS INCA 8.55 | IMS city: +1.10 [+0.01, +2.08], worse, consistent; IMS INCA: +2.64 [+1.49, +3.66], worse, consistent |
| humidity | city and INCA hours | day after | 552 | 7 | app + IMS blend (shipped) 6.48 · app 6.66 · mean of city & INCA 6.94 · ICON 7.22 · IMS city 7.83 · ECMWF 8.74 · IMS INCA 8.98 | IMS city: +1.17 [+0.03, +2.14], worse, consistent; IMS INCA: +2.32 [+0.72, +3.93], worse, consistent |
| wind | city hours | today | 1,014 | 9 | 50/50 app & city 3.75 · IMS city 3.79 · app + IMS blend (shipped) 3.83 · app 4.30 · ICON 4.48 · ECMWF 4.95 | IMS city: -0.51 [-1.14, +0.01], no clear difference |
| wind | city hours | tomorrow | 2,730 | 8 | IMS city 4.03 · 50/50 app & city 4.05 · app + IMS blend (shipped) 4.12 · app 4.67 · ICON 4.84 · ECMWF 5.20 | IMS city: -0.65 [-1.17, -0.17], better, consistent |
| wind | city hours | day after | 2,392 | 7 | IMS city 4.20 · 50/50 app & city 4.26 · app + IMS blend (shipped) 4.34 · app 4.88 · ICON 5.01 · ECMWF 5.41 | IMS city: -0.68 [-1.19, -0.11], better, consistent |
| wind | INCA hours | today | 2,219 | 9 | IMS INCA 3.96 · 50/50 app & INCA 4.15 · app + IMS blend (shipped) 4.39 · app 5.07 · ICON 5.11 · ECMWF 5.75 | IMS INCA: -1.10 [-1.41, -0.73], better, consistent |
| wind | INCA hours | tomorrow | 4,368 | 8 | IMS INCA 4.40 · 50/50 app & INCA 4.54 · app + IMS blend (shipped) 4.67 · app 5.31 · ICON 5.34 · ECMWF 5.93 | IMS INCA: -0.92 [-1.12, -0.67], better, consistent |
| wind | INCA hours | day after | 3,808 | 7 | IMS INCA 4.57 · 50/50 app & INCA 4.75 · app + IMS blend (shipped) 4.88 · app 5.50 · ICON 5.51 · ECMWF 6.13 | IMS INCA: -0.93 [-1.19, -0.59], better, consistent |
| wind | city and INCA hours | today | 195 | 9 | mean of city & INCA 3.51 · IMS INCA 3.82 · IMS city 3.90 · app + IMS blend (shipped) 4.29 · app 4.99 · ICON 5.05 · ECMWF 5.77 | IMS city: -1.09 [-1.92, -0.22], better, consistent; IMS INCA: -1.18 [-1.72, -0.55], better, consistent |
| wind | city and INCA hours | tomorrow | 525 | 8 | mean of city & INCA 3.96 · IMS INCA 4.08 · IMS city 4.36 · app + IMS blend (shipped) 4.73 · app 5.42 · ICON 5.45 · ECMWF 6.11 | IMS city: -1.06 [-1.71, -0.41], better, consistent; IMS INCA: -1.34 [-1.61, -1.03], better, consistent |
| wind | city and INCA hours | day after | 460 | 7 | mean of city & INCA 4.12 · IMS INCA 4.26 · IMS city 4.49 · app + IMS blend (shipped) 4.90 · app 5.59 · ICON 5.59 · ECMWF 6.20 | IMS city: -1.10 [-1.72, -0.45], better, consistent; IMS INCA: -1.33 [-1.69, -0.82], better, consistent |
| gust | all logged hours | today | 8,876 | 9 | app 5.28 · ICON 5.96 · ECMWF 6.81 | – |
| gust | all logged hours | tomorrow | 17,472 | 8 | app 5.77 · ICON 6.40 · ECMWF 7.12 | – |
| gust | all logged hours | day after | 15,232 | 7 | app 6.04 · ICON 6.60 · ECMWF 7.52 | – |

### temperature, city hours, today (n = 1,170, 30 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 1.083 | -0.35 | -0.115 [-0.196, -0.058] | -0.088 / -0.158 | 19/30 | better, consistent |
| app + IMS blend (shipped) | 1.095 | -0.28 | -0.103 [-0.139, -0.075] | -0.093 / -0.119 | 23/30 | better, consistent |
| IMS city | 1.196 | -0.49 | -0.002 [-0.189, +0.146] | +0.017 / -0.033 | 16/30 | no clear difference |
| app | 1.198 | -0.22 | reference | | | |
| ICON | 1.226 | -0.32 | +0.028 [+0.005, +0.050] | +0.039 / +0.009 | 11/30 | worse, consistent |
| ECMWF | 1.559 | -0.74 | +0.360 [+0.259, +0.457] | +0.297 / +0.461 | 3/30 | worse, consistent |

### temperature, city hours, tomorrow (n = 3,150, 30 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 1.180 | -0.29 | -0.109 [-0.163, -0.065] | -0.086 / -0.135 | 20/30 | better, consistent |
| app + IMS blend (shipped) | 1.189 | -0.24 | -0.099 [-0.127, -0.073] | -0.095 / -0.104 | 24/30 | better, consistent |
| IMS city | 1.273 | -0.39 | -0.015 [-0.122, +0.065] | +0.041 / -0.080 | 16/30 | no clear difference |
| app | 1.288 | -0.20 | reference | | | |
| ICON | 1.369 | -0.46 | +0.080 [+0.049, +0.109] | +0.070 / +0.092 | 8/30 | worse, consistent |
| ECMWF | 1.697 | -0.76 | +0.408 [+0.346, +0.467] | +0.386 / +0.433 | 4/30 | worse, consistent |

### temperature, city hours, day after (n = 2,760, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 1.206 | -0.28 | -0.105 [-0.179, -0.036] | -0.112 / -0.095 | 20/30 | better, consistent |
| app + IMS blend (shipped) | 1.215 | -0.22 | -0.096 [-0.132, -0.064] | -0.109 / -0.077 | 24/30 | better, consistent |
| IMS city | 1.293 | -0.40 | -0.018 [-0.172, +0.102] | -0.022 / -0.011 | 17/30 | no clear difference |
| app | 1.311 | -0.16 | reference | | | |
| ICON | 1.413 | -0.52 | +0.101 [+0.087, +0.119] | +0.091 / +0.117 | 7/30 | worse, consistent |
| ECMWF | 1.769 | -0.91 | +0.457 [+0.397, +0.512] | +0.489 / +0.407 | 2/30 | worse, consistent |

### temperature, INCA hours, today (n = 2,536, 8 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 0.888 | -0.30 | -0.165 [-0.218, -0.099] | -0.199 / -0.111 | 7/8 | better, consistent |
| app + IMS blend (shipped) | 0.966 | -0.36 | -0.087 [-0.103, -0.068] | -0.084 / -0.092 | 7/8 | better, consistent |
| IMS INCA | 0.978 | -0.27 | -0.076 [-0.171, +0.043] | -0.150 / +0.044 | 3/8 | no clear difference |
| app | 1.054 | -0.32 | reference | | | |
| ICON | 1.086 | -0.41 | +0.033 [+0.016, +0.048] | +0.043 / +0.015 | 3/8 | worse, consistent |
| ECMWF | 1.496 | -0.81 | +0.442 [+0.360, +0.545] | +0.402 / +0.507 | 0/8 | worse, consistent |

### temperature, INCA hours, tomorrow (n = 4,992, 8 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 0.990 | -0.33 | -0.121 [-0.178, -0.053] | -0.178 / -0.056 | 7/8 | better, consistent |
| app + IMS blend (shipped) | 1.044 | -0.32 | -0.067 [-0.093, -0.035] | -0.084 / -0.047 | 5/8 | better, consistent |
| IMS INCA | 1.081 | -0.41 | -0.030 [-0.134, +0.087] | -0.127 / +0.082 | 5/8 | no clear difference |
| app | 1.111 | -0.26 | reference | | | |
| ICON | 1.167 | -0.49 | +0.055 [+0.026, +0.084] | +0.037 / +0.078 | 3/8 | worse, consistent |
| ECMWF | 1.614 | -0.80 | +0.502 [+0.438, +0.574] | +0.496 / +0.509 | 0/8 | worse, consistent |

### temperature, INCA hours, day after (n = 4,352, 8 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & INCA | 1.046 | -0.37 | -0.130 [-0.194, -0.054] | -0.179 / -0.052 | 7/8 | better, consistent |
| app + IMS blend (shipped) | 1.101 | -0.34 | -0.075 [-0.106, -0.048] | -0.096 / -0.041 | 6/8 | better, consistent |
| IMS INCA | 1.147 | -0.47 | -0.029 [-0.171, +0.116] | -0.107 / +0.096 | 4/8 | no clear difference |
| app | 1.176 | -0.27 | reference | | | |
| ICON | 1.250 | -0.58 | +0.074 [+0.041, +0.108] | +0.064 / +0.091 | 3/8 | worse, consistent |
| ECMWF | 1.723 | -0.97 | +0.547 [+0.417, +0.655] | +0.631 / +0.410 | 0/8 | worse, consistent |

### temperature, city and INCA hours, today (n = 234, 6 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 0.912 | -0.25 | -0.079 [-0.111, -0.050] | -0.060 / -0.111 | 5/6 | better, consistent |
| mean of city & INCA | 0.916 | -0.40 | -0.075 [-0.159, +0.005] | -0.055 / -0.107 | 3/6 | no clear difference |
| app | 0.991 | -0.19 | reference | | | |
| ICON | 1.051 | -0.33 | +0.060 [+0.034, +0.079] | +0.076 / +0.035 | 2/6 | worse, consistent |
| IMS INCA | 1.083 | -0.21 | +0.092 [-0.002, +0.199] | +0.038 / +0.178 | 1/6 | no clear difference |
| IMS city | 1.148 | -0.59 | +0.157 [-0.017, +0.314] | +0.213 / +0.067 | 2/6 | no clear difference |
| ECMWF | 1.305 | -0.55 | +0.314 [+0.213, +0.434] | +0.238 / +0.435 | 0/6 | worse, consistent |

### temperature, city and INCA hours, tomorrow (n = 630, 6 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 0.956 | -0.34 | -0.139 [-0.204, -0.065] | -0.195 / -0.074 | 4/6 | better, consistent |
| app + IMS blend (shipped) | 1.001 | -0.18 | -0.094 [-0.123, -0.067] | -0.114 / -0.071 | 5/6 | better, consistent |
| IMS INCA | 1.052 | -0.22 | -0.043 [-0.192, +0.110] | -0.215 / +0.153 | 4/6 | no clear difference |
| app | 1.095 | -0.10 | reference | | | |
| ICON | 1.160 | -0.42 | +0.065 [+0.021, +0.102] | +0.035 / +0.100 | 3/6 | worse, consistent |
| IMS city | 1.181 | -0.47 | +0.087 [-0.011, +0.169] | +0.130 / +0.037 | 2/6 | no clear difference |
| ECMWF | 1.492 | -0.45 | +0.398 [+0.304, +0.492] | +0.372 / +0.427 | 0/6 | worse, consistent |

### temperature, city and INCA hours, day after (n = 552, 6 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 0.949 | -0.32 | -0.202 [-0.277, -0.124] | -0.249 / -0.128 | 4/6 | better, consistent |
| app + IMS blend (shipped) | 1.053 | -0.14 | -0.098 [-0.119, -0.075] | -0.118 / -0.066 | 5/6 | better, consistent |
| IMS INCA | 1.086 | -0.21 | -0.064 [-0.191, +0.085] | -0.163 / +0.090 | 4/6 | no clear difference |
| app | 1.151 | -0.06 | reference | | | |
| IMS city | 1.182 | -0.44 | +0.032 [-0.073, +0.144] | +0.048 / +0.006 | 3/6 | no clear difference |
| ICON | 1.238 | -0.47 | +0.088 [+0.029, +0.137] | +0.069 / +0.116 | 3/6 | worse, consistent |
| ECMWF | 1.550 | -0.58 | +0.399 [+0.280, +0.532] | +0.500 / +0.243 | 0/6 | worse, consistent |

### humidity, city hours, today (n = 1,170, 30 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 6.090 | +2.89 | -0.888 [-1.905, -0.030] | -0.354 / -1.742 | 21/30 | better, consistent |
| app + IMS blend (shipped) | 6.379 | +2.11 | -0.599 [-1.016, -0.239] | -0.344 / -1.007 | 26/30 | better, consistent |
| app | 6.978 | +1.60 | reference | | | |
| IMS city | 6.995 | +4.17 | +0.017 [-1.799, +1.518] | +0.581 / -0.885 | 14/30 | no clear difference |
| ICON | 7.217 | +0.78 | +0.239 [+0.008, +0.454] | +0.314 / +0.120 | 10/30 | worse, consistent |
| ECMWF | 9.678 | +3.97 | +2.700 [+1.743, +3.464] | +2.574 / +2.902 | 3/30 | worse, consistent |

### humidity, city hours, tomorrow (n = 3,150, 30 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 6.846 | +2.66 | -0.813 [-1.316, -0.390] | -0.684 / -0.961 | 21/30 | better, consistent |
| app + IMS blend (shipped) | 7.170 | +2.24 | -0.489 [-0.668, -0.317] | -0.435 / -0.551 | 29/30 | better, consistent |
| IMS city | 7.442 | +3.37 | -0.216 [-1.041, +0.460] | -0.086 / -0.365 | 13/30 | no clear difference |
| app | 7.659 | +1.96 | reference | | | |
| ICON | 7.968 | +2.12 | +0.310 [+0.189, +0.449] | +0.259 / +0.368 | 8/30 | worse, consistent |
| ECMWF | 9.867 | +3.66 | +2.208 [+1.203, +2.975] | +2.221 / +2.194 | 3/30 | worse, consistent |

### humidity, city hours, day after (n = 2,760, 30 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 7.356 | +2.18 | -0.670 [-1.134, -0.233] | -0.580 / -0.809 | 22/30 | better, consistent |
| app + IMS blend (shipped) | 7.602 | +1.82 | -0.424 [-0.608, -0.246] | -0.385 / -0.483 | 25/30 | better, consistent |
| IMS city | 7.875 | +2.79 | -0.150 [-0.846, +0.515] | -0.096 / -0.234 | 14/30 | no clear difference |
| app | 8.025 | +1.58 | reference | | | |
| ICON | 8.537 | +2.13 | +0.512 [+0.359, +0.709] | +0.356 / +0.755 | 5/30 | worse, consistent |
| ECMWF | 10.159 | +3.51 | +2.134 [+1.014, +3.045] | +2.766 / +1.150 | 1/30 | worse, consistent |

### humidity, INCA hours, today (n = 2,536, 8 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.686 | +2.10 | -0.217 [-0.495, +0.067] | -0.038 / -0.505 | 6/8 | no clear difference |
| 50/50 app & INCA | 5.864 | +0.33 | -0.039 [-0.433, +0.410] | +0.176 / -0.384 | 4/8 | no clear difference |
| app | 5.903 | +1.40 | reference | | | |
| ICON | 6.261 | +0.66 | +0.358 [+0.145, +0.574] | +0.423 / +0.255 | 3/8 | worse, consistent |
| IMS INCA | 7.385 | -0.73 | +1.482 [+0.827, +2.266] | +1.911 / +0.796 | 1/8 | worse, consistent |
| ECMWF | 8.178 | +3.59 | +2.275 [+1.370, +3.437] | +2.170 / +2.443 | 0/8 | worse, consistent |

### humidity, INCA hours, tomorrow (n = 4,992, 8 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.217 | +2.06 | -0.150 [-0.318, +0.001] | -0.144 / -0.157 | 6/8 | no clear difference |
| app | 6.367 | +1.58 | reference | | | |
| 50/50 app & INCA | 6.691 | +0.36 | +0.324 [-0.022, +0.620] | +0.647 / -0.052 | 3/8 | no clear difference |
| ICON | 6.760 | +1.78 | +0.394 [+0.291, +0.492] | +0.303 / +0.500 | 1/8 | worse, consistent |
| IMS INCA | 8.449 | -0.86 | +2.082 [+1.385, +2.684] | +2.667 / +1.399 | 1/8 | worse, consistent |
| ECMWF | 8.588 | +3.35 | +2.221 [+1.454, +3.004] | +2.045 / +2.427 | 0/8 | worse, consistent |

### humidity, INCA hours, day after (n = 4,352, 8 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 7.173 | +1.94 | -0.090 [-0.300, +0.073] | -0.018 / -0.208 | 6/8 | no clear difference |
| app | 7.264 | +1.51 | reference | | | |
| 50/50 app & INCA | 7.418 | +0.06 | +0.155 [-0.378, +0.617] | +0.481 / -0.373 | 4/8 | no clear difference |
| ICON | 7.806 | +2.10 | +0.542 [+0.368, +0.713] | +0.432 / +0.721 | 1/8 | worse, consistent |
| IMS INCA | 9.092 | -1.40 | +1.829 [+0.760, +2.735] | +2.385 / +0.931 | 1/8 | worse, consistent |
| ECMWF | 9.360 | +3.34 | +2.096 [+1.080, +3.061] | +2.598 / +1.285 | 0/8 | worse, consistent |

### humidity, city and INCA hours, today (n = 234, 6 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.252 | +1.56 | -0.304 [-0.751, +0.175] | +0.019 / -0.819 | 4/6 | no clear difference |
| app | 5.556 | +0.71 | reference | | | |
| ICON | 6.000 | -0.17 | +0.444 [+0.078, +0.782] | +0.588 / +0.214 | 0/6 | worse, consistent |
| mean of city & INCA | 6.171 | +1.43 | +0.615 [-0.297, +1.336] | +1.484 / -0.775 | 3/6 | no clear difference |
| IMS city | 7.244 | +4.88 | +1.688 [+0.271, +2.989] | +2.255 / +0.781 | 2/6 | worse, consistent |
| ECMWF | 7.821 | +3.32 | +2.265 [+0.747, +4.018] | +2.178 / +2.403 | 0/6 | worse, consistent |
| IMS INCA | 8.115 | -2.01 | +2.560 [+1.212, +3.833] | +3.213 / +1.514 | 0/6 | worse, consistent |

### humidity, city and INCA hours, tomorrow (n = 630, 6 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 5.622 | +1.44 | -0.285 [-0.482, -0.096] | -0.371 / -0.186 | 6/6 | better, consistent |
| app | 5.907 | +0.85 | reference | | | |
| ICON | 6.311 | +1.04 | +0.404 [+0.287, +0.552] | +0.308 / +0.515 | 0/6 | worse, consistent |
| mean of city & INCA | 6.421 | +0.41 | +0.514 [+0.034, +0.869] | +0.686 / +0.317 | 2/6 | worse, consistent |
| IMS city | 7.011 | +3.81 | +1.104 [+0.013, +2.084] | +1.040 / +1.178 | 1/6 | worse, consistent |
| ECMWF | 8.130 | +2.45 | +2.223 [+1.260, +3.146] | +1.796 / +2.712 | 0/6 | worse, consistent |
| IMS INCA | 8.548 | -2.98 | +2.641 [+1.490, +3.657] | +3.075 / +2.144 | 0/6 | worse, consistent |

### humidity, city and INCA hours, day after (n = 552, 6 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app + IMS blend (shipped) | 6.482 | +1.13 | -0.177 [-0.449, +0.047] | -0.108 / -0.284 | 5/6 | no clear difference |
| app | 6.659 | +0.64 | reference | | | |
| mean of city & INCA | 6.941 | -0.46 | +0.282 [-0.385, +0.841] | +0.546 / -0.129 | 4/6 | no clear difference |
| ICON | 7.219 | +1.29 | +0.560 [+0.270, +0.866] | +0.532 / +0.605 | 0/6 | worse, consistent |
| IMS city | 7.832 | +3.15 | +1.173 [+0.030, +2.142] | +1.389 / +0.836 | 1/6 | worse, consistent |
| ECMWF | 8.736 | +2.15 | +2.077 [+0.772, +3.170] | +2.511 / +1.401 | 0/6 | worse, consistent |
| IMS INCA | 8.982 | -4.06 | +2.323 [+0.718, +3.926] | +2.829 / +1.536 | 0/6 | worse, consistent |

### wind, city hours, today (n = 1,014, 26 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| 50/50 app & city | 3.754 | -0.66 | -0.543 [-0.907, -0.234] | -0.741 / -0.226 | 20/26 | better, consistent |
| IMS city | 3.789 | +0.01 | -0.508 [-1.142, +0.006] | -0.875 / +0.080 | 15/26 | no clear difference |
| app + IMS blend (shipped) | 3.825 | -0.91 | -0.472 [-0.738, -0.244] | -0.639 / -0.204 | 23/26 | better, consistent |
| app | 4.297 | -1.34 | reference | | | |
| ICON | 4.484 | -0.83 | +0.188 [-0.009, +0.376] | +0.118 / +0.300 | 8/26 | no clear difference |
| ECMWF | 4.946 | -2.10 | +0.650 [+0.352, +1.008] | +0.733 / +0.518 | 7/26 | worse, consistent |

### wind, city hours, tomorrow (n = 2,730, 26 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS city | 4.025 | -0.28 | -0.646 [-1.171, -0.170] | -0.957 / -0.291 | 17/26 | better, consistent |
| 50/50 app & city | 4.047 | -1.02 | -0.624 [-0.883, -0.374] | -0.801 / -0.422 | 23/26 | better, consistent |
| app + IMS blend (shipped) | 4.121 | -1.28 | -0.551 [-0.745, -0.380] | -0.678 / -0.406 | 23/26 | better, consistent |
| app | 4.672 | -1.77 | reference | | | |
| ICON | 4.840 | -1.40 | +0.169 [-0.033, +0.342] | +0.065 / +0.287 | 11/26 | no clear difference |
| ECMWF | 5.199 | -2.32 | +0.528 [+0.261, +0.795] | +0.721 / +0.306 | 6/26 | worse, consistent |

### wind, city hours, day after (n = 2,392, 26 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS city | 4.204 | -0.56 | -0.677 [-1.189, -0.106] | -1.044 / -0.107 | 17/26 | better, consistent |
| 50/50 app & city | 4.261 | -1.34 | -0.620 [-0.909, -0.309] | -0.810 / -0.326 | 23/26 | better, consistent |
| app + IMS blend (shipped) | 4.339 | -1.58 | -0.542 [-0.757, -0.320] | -0.674 / -0.337 | 22/26 | better, consistent |
| app | 4.881 | -2.11 | reference | | | |
| ICON | 5.014 | -1.81 | +0.133 [-0.061, +0.343] | -0.002 / +0.343 | 10/26 | no clear difference |
| ECMWF | 5.408 | -2.56 | +0.527 [+0.214, +0.887] | +0.735 / +0.204 | 7/26 | worse, consistent |

### wind, INCA hours, today (n = 2,219, 7 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 3.964 | -2.10 | -1.101 [-1.412, -0.732] | -1.269 / -0.833 | 5/7 | better, consistent |
| 50/50 app & INCA | 4.154 | -2.81 | -0.912 [-1.101, -0.667] | -1.013 / -0.750 | 6/7 | better, consistent |
| app + IMS blend (shipped) | 4.393 | -3.04 | -0.672 [-0.867, -0.497] | -0.738 / -0.566 | 6/7 | better, consistent |
| app | 5.065 | -3.51 | reference | | | |
| ICON | 5.106 | -2.86 | +0.041 [-0.107, +0.188] | -0.006 / +0.115 | 3/7 | no clear difference |
| ECMWF | 5.747 | -4.49 | +0.682 [+0.496, +0.873] | +0.794 / +0.503 | 2/7 | worse, consistent |

### wind, INCA hours, tomorrow (n = 4,368, 7 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.396 | -2.40 | -0.916 [-1.123, -0.672] | -1.130 / -0.666 | 5/7 | better, consistent |
| 50/50 app & INCA | 4.539 | -3.07 | -0.774 [-0.892, -0.644] | -0.883 / -0.646 | 5/7 | better, consistent |
| app + IMS blend (shipped) | 4.669 | -3.25 | -0.643 [-0.798, -0.498] | -0.722 / -0.551 | 6/7 | better, consistent |
| app | 5.312 | -3.74 | reference | | | |
| ICON | 5.342 | -3.18 | +0.030 [-0.159, +0.245] | -0.105 / +0.186 | 4/7 | no clear difference |
| ECMWF | 5.929 | -4.60 | +0.617 [+0.377, +0.793] | +0.811 / +0.390 | 2/7 | worse, consistent |

### wind, INCA hours, day after (n = 3,808, 7 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| IMS INCA | 4.571 | -2.54 | -0.927 [-1.191, -0.595] | -1.135 / -0.591 | 5/7 | better, consistent |
| 50/50 app & INCA | 4.748 | -3.27 | -0.750 [-0.948, -0.533] | -0.820 / -0.635 | 5/7 | better, consistent |
| app + IMS blend (shipped) | 4.879 | -3.47 | -0.618 [-0.778, -0.469] | -0.702 / -0.484 | 6/7 | better, consistent |
| app | 5.498 | -3.98 | reference | | | |
| ICON | 5.508 | -3.44 | +0.010 [-0.200, +0.300] | -0.168 / +0.298 | 3/7 | no clear difference |
| ECMWF | 6.128 | -4.79 | +0.630 [+0.257, +0.900] | +0.857 / +0.263 | 2/7 | worse, consistent |

### wind, city and INCA hours, today (n = 195, 5 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 3.512 | -2.30 | -1.479 [-2.069, -0.948] | -1.640 / -1.222 | 5/5 | better, consistent |
| IMS INCA | 3.816 | -2.80 | -1.175 [-1.716, -0.548] | -1.448 / -0.738 | 4/5 | better, consistent |
| IMS city | 3.903 | -1.80 | -1.088 [-1.918, -0.221] | -1.175 / -0.949 | 4/5 | better, consistent |
| app + IMS blend (shipped) | 4.293 | -2.65 | -0.698 [-0.977, -0.459] | -0.760 / -0.599 | 5/5 | better, consistent |
| app | 4.991 | -2.88 | reference | | | |
| ICON | 5.047 | -2.22 | +0.057 [-0.233, +0.331] | +0.036 / +0.089 | 3/5 | no clear difference |
| ECMWF | 5.767 | -3.88 | +0.776 [+0.405, +1.226] | +0.930 / +0.531 | 2/5 | worse, consistent |

### wind, city and INCA hours, tomorrow (n = 525, 5 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 3.957 | -2.28 | -1.466 [-1.853, -1.031] | -1.662 / -1.242 | 4/5 | better, consistent |
| IMS INCA | 4.079 | -2.68 | -1.344 [-1.613, -1.034] | -1.503 / -1.162 | 4/5 | better, consistent |
| IMS city | 4.358 | -1.88 | -1.065 [-1.709, -0.413] | -1.384 / -0.700 | 4/5 | better, consistent |
| app + IMS blend (shipped) | 4.726 | -2.88 | -0.696 [-0.870, -0.523] | -0.743 / -0.644 | 5/5 | better, consistent |
| app | 5.423 | -3.27 | reference | | | |
| ICON | 5.454 | -2.79 | +0.032 [-0.334, +0.303] | -0.196 / +0.292 | 3/5 | no clear difference |
| ECMWF | 6.111 | -4.00 | +0.688 [+0.327, +1.032] | +1.006 / +0.325 | 1/5 | worse, consistent |

### wind, city and INCA hours, day after (n = 460, 5 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| mean of city & INCA | 4.118 | -2.33 | -1.471 [-1.856, -1.058] | -1.736 / -1.059 | 5/5 | better, consistent |
| IMS INCA | 4.262 | -2.67 | -1.326 [-1.692, -0.820] | -1.533 / -1.005 | 4/5 | better, consistent |
| IMS city | 4.493 | -1.98 | -1.096 [-1.723, -0.445] | -1.573 / -0.353 | 3/5 | better, consistent |
| app + IMS blend (shipped) | 4.896 | -3.06 | -0.692 [-0.854, -0.527] | -0.791 / -0.538 | 5/5 | better, consistent |
| app | 5.589 | -3.55 | reference | | | |
| ICON | 5.590 | -3.12 | +0.001 [-0.399, +0.384] | -0.204 / +0.321 | 2/5 | no clear difference |
| ECMWF | 6.195 | -4.20 | +0.606 [+0.194, +1.036] | +0.905 / +0.141 | 1/5 | worse, consistent |

### gust, all logged hours, today (n = 8,876, 28 stations, 9 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 5.284 | -0.51 | reference | | | |
| ICON | 5.964 | +1.00 | +0.680 [+0.490, +0.903] | +0.561 / +0.870 | 6/28 | worse, consistent |
| ECMWF | 6.811 | -0.35 | +1.528 [+1.134, +1.992] | +1.630 / +1.364 | 3/28 | worse, consistent |

### gust, all logged hours, tomorrow (n = 17,472, 28 stations, 8 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 5.767 | -0.76 | reference | | | |
| ICON | 6.398 | +0.28 | +0.631 [+0.409, +0.863] | +0.518 / +0.762 | 6/28 | worse, consistent |
| ECMWF | 7.115 | -1.21 | +1.348 [+0.916, +1.777] | +1.594 / +1.060 | 6/28 | worse, consistent |

### gust, all logged hours, day after (n = 15,232, 28 stations, 7 days)

| source | MAE | bias | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app | 6.044 | -1.27 | reference | | | |
| ICON | 6.599 | -0.33 | +0.555 [+0.242, +0.879] | +0.370 / +0.855 | 7/28 | worse, consistent |
| ECMWF | 7.522 | -1.85 | +1.478 [+0.945, +1.989] | +1.566 / +1.337 | 4/28 | worse, consistent |

## Beyond bias

The app with its mean error on the first half of the days removed, scored on the second half (MAE).

| variable | IMS source | lead | n | app | app debiased | IMS | 50/50 | 50/50 with debiased app |
|---|---|---|---:|---:|---:|---:|---:|---:|
| temperature | city | today | 600 | 1.277 | 1.267 | 1.263 | 1.129 | 1.119 |
| temperature | city | tomorrow | 1,950 | 1.38 | 1.397 | 1.334 | 1.253 | 1.263 |
| temperature | city | day after | 2,040 | 1.386 | 1.421 | 1.333 | 1.264 | 1.285 |
| temperature | inca | today | 1,288 | 1.123 | 1.076 | 1.101 | 0.981 | 0.951 |
| temperature | inca | tomorrow | 3,072 | 1.15 | 1.147 | 1.219 | 1.077 | 1.074 |
| temperature | inca | day after | 3,200 | 1.203 | 1.221 | 1.25 | 1.112 | 1.122 |
| humidity | city | today | 600 | 8.315 | 8.463 | 8.237 | 7.197 | 7.317 |
| humidity | city | tomorrow | 1,950 | 8.693 | 8.997 | 8.625 | 7.967 | 8.133 |
| humidity | city | day after | 2,040 | 8.807 | 9.342 | 8.773 | 8.248 | 8.507 |
| humidity | inca | today | 1,288 | 7.08 | 7.054 | 7.941 | 6.758 | 6.75 |
| humidity | inca | tomorrow | 3,072 | 7.252 | 7.42 | 8.689 | 7.296 | 7.339 |
| humidity | inca | day after | 3,200 | 8.042 | 8.375 | 9.39 | 7.955 | 8.032 |
| wind | city | today | 520 | 4.251 | 4.372 | 4.151 | 3.93 | 4.01 |
| wind | city | tomorrow | 1,690 | 4.869 | 4.829 | 4.336 | 4.302 | 4.316 |
| wind | city | day after | 1,768 | 4.911 | 4.857 | 4.382 | 4.38 | 4.353 |
| wind | inca | today | 1,127 | 5.207 | 4.881 | 4.394 | 4.493 | 4.078 |
| wind | inca | tomorrow | 2,688 | 5.467 | 4.943 | 4.633 | 4.762 | 4.335 |
| wind | inca | day after | 2,800 | 5.494 | 4.862 | 4.716 | 4.857 | 4.3 |

## Chance of rain in the hour (> 0.1 mm)

### today (n = 10,097, 204 wet hours on 4 days, 2.02 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app (calibrated, shown) | 0.0239 | -0.209 | reference | | | |
| ICON | 0.0327 | -0.653 | +0.0088 [+0.0000, +0.0213] | +0.0002 / +0.0226 | 2/32 | worse, consistent |
| raw blend | 0.0412 | -1.083 | +0.0173 [+0.0001, +0.0448] | +0.0008 / +0.0440 | 1/32 | worse, consistent |
| ECMWF | 0.0715 | -2.610 | +0.0475 [+0.0021, +0.1208] | +0.0040 / +0.1181 | 1/32 | worse, consistent |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 9,121: 1.2 → 0.7 %, 20-40% 504: 29.4 → 14.9 %, 40-60% 472: 45.3 → 13.8 %; raw blend: 0-20% 8,748: 0.9 → 0.2 %, 20-40% 523: 29.8 → 12.8 %, 40-60% 361: 49.5 → 14.4 %, 60-80% 363: 70.4 → 14.9 %, 80-100% 102: 84.1 → 9.8 %; ICON: 0-20% 9,081: 0.7 → 0.8 %, 20-40% 436: 28.6 → 11.2 %, 40-60% 306: 49.3 → 16.0 %, 60-80% 237: 68.6 → 14.3 %, 80-100% 37: 82.7 → 5.4 %; ECMWF: 0-20% 8,512: 0.6 → 0.2 %, 20-40% 346: 28.9 → 5.2 %, 40-60% 310: 50.0 → 9.0 %, 60-80% 301: 69.3 → 15.3 %, 80-100% 628: 91.9 → 14.8 %

### tomorrow (n = 19,828, 595 wet hours on 4 days, 3.0 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app (calibrated, shown) | 0.0260 | +0.106 | reference | | | |
| ICON | 0.0320 | -0.099 | +0.0060 [+0.0004, +0.0150] | +0.0005 / +0.0125 | 3/32 | worse, consistent |
| raw blend | 0.0335 | -0.152 | +0.0075 [-0.0015, +0.0216] | +0.0014 / +0.0147 | 2/32 | no clear difference |
| ECMWF | 0.0471 | -0.617 | +0.0211 [+0.0020, +0.0501] | +0.0066 / +0.0382 | 4/32 | worse, consistent |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 18,457: 1.7 → 1.5 %, 20-40% 936: 29.8 → 23.6 %, 40-60% 435: 44.1 → 23.2 %; raw blend: 0-20% 17,478: 1.5 → 0.9 %, 20-40% 1,225: 28.4 → 13.4 %, 40-60% 697: 49.5 → 25.1 %, 60-80% 381: 68.3 → 23.4 %, 80-100% 47: 82.9 → 21.3 %; ICON: 0-20% 17,846: 1.1 → 1.3 %, 20-40% 1,141: 27.9 → 16.6 %, 40-60% 575: 47.4 → 20.5 %, 60-80% 247: 67.0 → 19.8 %; ECMWF: 0-20% 16,972: 1.0 → 0.6 %, 20-40% 1,118: 28.7 → 9.1 %, 40-60% 637: 49.6 → 16.0 %, 60-80% 590: 69.6 → 23.4 %, 80-100% 511: 88.2 → 28.0 %

### day after (n = 17,275, 626 wet hours on 4 days, 3.62 %)

| source | Brier | skill | Δ app [95 %] | Δ halves | stations | verdict |
|---|---:|---:|---|---|---:|---|
| app (calibrated, shown) | 0.0294 | +0.157 | reference | | | |
| raw blend | 0.0324 | +0.072 | +0.0030 [-0.0050, +0.0116] | +0.0007 / +0.0067 | 11/32 | no clear difference |
| ECMWF | 0.0336 | +0.037 | +0.0042 [-0.0063, +0.0152] | +0.0027 / +0.0067 | 6/32 | no clear difference |
| ICON | 0.0362 | -0.037 | +0.0068 [+0.0007, +0.0171] | +0.0004 / +0.0174 | 4/32 | worse, consistent |

Reliability (bin: n, mean shown → rained): app (calibrated, shown): 0-20% 16,279: 1.8 → 2.0 %, 20-40% 854: 29.1 → 33.0 %, 40-60% 142: 42.8 → 14.8 %; raw blend: 0-20% 15,480: 1.6 → 1.2 %, 20-40% 1,049: 29.1 → 19.3 %, 40-60% 606: 48.4 → 35.8 %, 60-80% 139: 66.6 → 15.1 %; ICON: 0-20% 15,606: 1.3 → 1.8 %, 20-40% 993: 28.4 → 22.7 %, 40-60% 517: 47.6 → 22.2 %, 60-80% 157: 66.6 → 6.4 %; ECMWF: 0-20% 15,284: 1.2 → 1.0 %, 20-40% 967: 28.7 → 12.8 %, 40-60% 544: 49.4 → 26.8 %, 60-80% 388: 68.7 → 40.7 %, 80-100% 92: 85.5 → 46.7 %

## Rain per 6 hours at the IMS city steps

Window ending at the step: correlation of the city amount with the gauges 0.13.

| lead | threshold | source | events | hits | false alarms | misses | freq. bias | ETS |
|---|---|---|---:|---:|---:|---:|---:|---:|
| today | >= 0.2 mm | app | 53 | 47 | 136 | 6 | 3.45 | 0.214 |
| today | >= 0.2 mm | ICON | 53 | 35 | 96 | 18 | 2.47 | 0.203 |
| today | >= 0.2 mm | ECMWF | 53 | 50 | 155 | 3 | 3.87 | 0.205 |
| today | >= 0.2 mm | IMS city amount | 53 | 6 | 26 | 47 | 0.6 | 0.059 |
| today | >= 1.0 mm | app | 22 | 9 | 76 | 13 | 3.86 | 0.077 |
| today | >= 1.0 mm | ICON | 22 | 6 | 64 | 16 | 3.18 | 0.055 |
| today | >= 1.0 mm | ECMWF | 22 | 17 | 82 | 5 | 4.5 | 0.148 |
| today | >= 1.0 mm | IMS city amount | 22 | 1 | 10 | 21 | 0.5 | 0.025 |
| today | >= 0.2 mm | IMS city rain code | 53 | 15 | 54 | 38 | 1.3 | 0.114 |
| tomorrow | >= 0.2 mm | app | 205 | 157 | 306 | 48 | 2.26 | 0.263 |
| tomorrow | >= 0.2 mm | ICON | 205 | 130 | 245 | 75 | 1.83 | 0.248 |
| tomorrow | >= 0.2 mm | ECMWF | 205 | 159 | 339 | 46 | 2.43 | 0.247 |
| tomorrow | >= 0.2 mm | IMS city amount | 205 | 31 | 36 | 174 | 0.33 | 0.112 |
| tomorrow | >= 1.0 mm | app | 105 | 39 | 139 | 66 | 1.7 | 0.139 |
| tomorrow | >= 1.0 mm | ICON | 105 | 35 | 126 | 70 | 1.53 | 0.131 |
| tomorrow | >= 1.0 mm | ECMWF | 105 | 41 | 150 | 64 | 1.82 | 0.139 |
| tomorrow | >= 1.0 mm | IMS city amount | 105 | 9 | 19 | 96 | 0.27 | 0.065 |
| tomorrow | >= 0.2 mm | IMS city rain code | 205 | 59 | 85 | 146 | 0.7 | 0.177 |
| day after | >= 0.2 mm | app | 222 | 141 | 236 | 81 | 1.7 | 0.258 |
| day after | >= 0.2 mm | ICON | 222 | 107 | 223 | 115 | 1.49 | 0.192 |
| day after | >= 0.2 mm | ECMWF | 222 | 150 | 230 | 72 | 1.71 | 0.283 |
| day after | >= 0.2 mm | IMS city amount | 222 | 22 | 37 | 200 | 0.27 | 0.068 |
| day after | >= 1.0 mm | app | 132 | 36 | 106 | 96 | 1.08 | 0.126 |
| day after | >= 1.0 mm | ICON | 132 | 23 | 110 | 109 | 1.01 | 0.07 |
| day after | >= 1.0 mm | ECMWF | 132 | 46 | 67 | 86 | 0.86 | 0.209 |
| day after | >= 1.0 mm | IMS city amount | 132 | 9 | 10 | 123 | 0.14 | 0.057 |
| day after | >= 0.2 mm | IMS city rain code | 222 | 52 | 61 | 170 | 0.51 | 0.156 |

Window starting at the step: correlation of the city amount with the gauges 0.207.

| lead | threshold | source | events | hits | false alarms | misses | freq. bias | ETS |
|---|---|---|---:|---:|---:|---:|---:|---:|
| today | >= 0.2 mm | app | 64 | 53 | 125 | 11 | 2.78 | 0.24 |
| today | >= 0.2 mm | ICON | 64 | 44 | 78 | 20 | 1.91 | 0.275 |
| today | >= 0.2 mm | ECMWF | 64 | 53 | 135 | 11 | 2.94 | 0.225 |
| today | >= 0.2 mm | IMS city amount | 64 | 23 | 8 | 41 | 0.48 | 0.302 |
| today | >= 1.0 mm | app | 40 | 19 | 43 | 21 | 1.55 | 0.208 |
| today | >= 1.0 mm | ICON | 40 | 16 | 35 | 24 | 1.27 | 0.194 |
| today | >= 1.0 mm | ECMWF | 40 | 25 | 58 | 15 | 2.08 | 0.232 |
| today | >= 1.0 mm | IMS city amount | 40 | 5 | 5 | 35 | 0.25 | 0.104 |
| today | >= 0.2 mm | IMS city rain code | 64 | 39 | 23 | 25 | 0.97 | 0.425 |
| tomorrow | >= 0.2 mm | app | 223 | 174 | 291 | 49 | 2.09 | 0.291 |
| tomorrow | >= 0.2 mm | ICON | 223 | 128 | 247 | 95 | 1.68 | 0.227 |
| tomorrow | >= 0.2 mm | ECMWF | 223 | 180 | 314 | 43 | 2.22 | 0.287 |
| tomorrow | >= 0.2 mm | IMS city amount | 223 | 50 | 17 | 173 | 0.3 | 0.192 |
| tomorrow | >= 1.0 mm | app | 119 | 38 | 136 | 81 | 1.46 | 0.126 |
| tomorrow | >= 1.0 mm | ICON | 119 | 24 | 124 | 95 | 1.24 | 0.077 |
| tomorrow | >= 1.0 mm | ECMWF | 119 | 56 | 138 | 63 | 1.63 | 0.194 |
| tomorrow | >= 1.0 mm | IMS city amount | 119 | 19 | 9 | 100 | 0.24 | 0.141 |
| tomorrow | >= 0.2 mm | IMS city rain code | 223 | 81 | 63 | 142 | 0.65 | 0.256 |
| day after | >= 0.2 mm | app | 144 | 77 | 200 | 67 | 1.92 | 0.177 |
| day after | >= 0.2 mm | ICON | 144 | 64 | 190 | 80 | 1.76 | 0.145 |
| day after | >= 0.2 mm | ECMWF | 144 | 82 | 195 | 62 | 1.92 | 0.195 |
| day after | >= 0.2 mm | IMS city amount | 144 | 21 | 8 | 123 | 0.2 | 0.126 |
| day after | >= 1.0 mm | app | 76 | 8 | 99 | 68 | 1.41 | 0.023 |
| day after | >= 1.0 mm | ICON | 76 | 8 | 102 | 68 | 1.45 | 0.022 |
| day after | >= 1.0 mm | ECMWF | 76 | 5 | 62 | 71 | 0.88 | 0.018 |
| day after | >= 1.0 mm | IMS city amount | 76 | 12 | 5 | 64 | 0.22 | 0.141 |
| day after | >= 0.2 mm | IMS city rain code | 144 | 41 | 26 | 103 | 0.47 | 0.219 |

