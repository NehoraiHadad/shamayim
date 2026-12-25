# Live check, 25 Dec 2026: now, rain and a week of production

What the app says about now and about rain, against what was measured. Aggregates only; station data and the rain
replays are in `shamayim-data` (`rain_timing/RESULTS.md`, `scorecard_log/rain-now-2026-12-25.md`).

## In short

- "Now" is right: temperature within 0.7 °C on average, sky clear where it was clear.
- "Raining now" held on 12 days it was never tuned on. "Rain in about N minutes" was wrong 329 times in a week without
  rain; light rain coming into dry air no longer gets a time.
- The changes of 19 Dec (halved stop time, 20-minute margin) are **not confirmed**: no rain has fallen since.
- One hourly run lost the whole live correction, and one gauge had gone silent under a new number. Both are fixed.

## Live check

The app's own pipeline against production, at 24 IMS stations and Shadmot Mehola, at 09:54, 10:07 and 10:33 local, on a
hot, dry, clear morning with an east wind. All 75 runs finished. All three are within 40 minutes, so they are nearly
one sample, and nothing here tests the afternoon, clouds or rain.

| | n per run | MAE, three runs | bias, three runs | worst |
|---|---|---|---|---|
| Temperature, °C | 24 | 0.55 / 0.66 / 0.79 | −0.20 / −0.23 / −0.22 | 1.6 |
| Humidity, points | 24 | 6.5 / 6.0 / 5.3 | +5.5 / +5.3 / +3.6 | 22 |
| Mean wind, km/h | 21 | 3.8 / 4.5 / 4.0 | +0.1 / +0.2 / +1.7 | 14 |
| Gust, km/h (hour's against the 10-min maximum) | 21 | 7.1 / 5.7 / 5.4 | +2.1 / +2.7 / +2.5 | 23 |
| Today's low against the low so far, °C | 24 | 2.2 | −0.2 … −0.3 | 5.7 |

- **Humidity too high in the dry east wind** (17–20 points at the central coast). The number is not shown; it feeds heat
  load and the rain gates, which read the gauges first.
- **Today's low** missed most where the night split: calm hollows fell to 4–6 °C under the app (Golan, Jordan Valley, Bet
  She'an valley), windy hills and the coast stayed 3–6 °C above it. The low is already past in the morning, yet the app
  still shows the forecast one. See Open.
- **Today's high** could not be scored in the morning. It is 1.7–1.8 °C above the IMS city forecast (13 cities), up to
  4.5 °C at Tiberias; one station had already passed the app's high by 1 °C at 10:30.
- **Tomorrow** against the IMS forecast: high MAE 1.5 (bias +1.4), low MAE 1.5 (bias −1.4). That compares two
  forecasts; it does not say which is right.
- **Sky.** "שמשי" at all places; the METARs of Ben Gurion, Haifa and Ramon said CAVOK.
- **Feels-like** equalled the temperature everywhere, as it should at 16–25 °C in dry air. Wind chill was not tested.
- **Rain now** was dry everywhere, as measured; Eilat is `unknown` because the radar does not cover it.
- **False rain nearby.** At 10:07, 12 of 25 places read "גשם קרוב, אבל לא בדרך אליך" and one hill town "ייתכן גשם קל
  בעוד כשעה", under a clear sky, from a few radar specks. The second is fixed below, the first is open.

### Do the surfaces agree?

- Live: strip against "now", high and low against "now", summary against the rain map: no contradiction in 75 runs.
- Wet days: 12 forecasts kept in the R2 backup were replayed for up to 18 h each with that day's radar and gauges,
  1,190 clocks, 148 of them raining. The summary and the map agreed on raining or not and on every start time. In 90 clocks
  the condition read "טפטוף" while the radar said dry. That is the deliberate exception for low overcast the
  radar cannot see (`DRIZZLE_DECK`); a gauge had caught rain in the half hour before in about 1 of 6.

## Rain

| Change | New data | Held? |
|---|---|---|
| 15 dBZ, 5 km, RH ≥ 75 (7 Dec) | 8–19 Dec, 122,215 station-clocks | Yes: POD 0.61, FAR 0.40, CSI 0.43 (0.36–0.50), the same CSI as when chosen |
| `STOP_SCALE`, `ARRIVAL_MARGIN_MIN` (19 Dec) | 19–25 Dec, 80,910 station-clocks, no rain | Unknown |
| 60 dry minutes with no rain near | same | Never broken, and could not be |
| Start times | same | 329 false ones |

No threshold was re-tuned. RH ≥ 70 gains 0.005 CSI with an interval above zero, but it was one of 16 rules
compared and 56 % of its extra calls were wrong. Leaving small radar specks out of the timing raises precision but loses
true arrivals and weakens the dry window; not taken.

## Production, 18 Dec 08:25 – 25 Dec 07:51 UTC

- 196 of 196 scheduled runs finished; no CPU cuts (median 127 ms, highest 949 ms). Forecast log 28 of 28.
- 12 × 429 and 13 × 504, all from `/v1/normals` on 18 Dec before its fix. One `/v1/land-near` 503 (too many upstream
  requests in one invocation). Archive: one tile write and one IMS radar frame failed.
- 24 Dec 02:25 UTC: all nine IMS regions failed at once and the empty result replaced the good one.
- 25 Dec 07:50: a 22-hour-old forecast was served from the backup (handled separately).

## Fixed

| Bug | Cause | Fix |
|---|---|---|
| Live correction gone for an hour everywhere | A failed IMS region stored nothing over the last good run | The last run's anomalies stay for a failed region up to 3 h; failures are logged in words |
| Jerusalem Givat Ram silent since 21 Dec | IMS moved station 22 to number 512 | 22 → 512 in the live and rain tables; 512 had sent no data yet |
| A silent gauge was asked again on every request | IMS answers 204 with no body, read as broken JSON | Counted as silent, cached an hour; stations silent for a day are named in the log |
| Rain-only gauge hid the measured humidity | The nearest gauge was read even without a humidity sensor | The next gauge that measures humidity is read |
| Light rain "in about N minutes" in dry air | Humidity was asked for rain now, not for rain on its way | Under 60 %: "גשם קל מתקרב, כנראה לא יגיע לקרקע", no time in the summary (`RH_ARRIVE`) |

Also: Newe Yaar (186) left the rain gauges, Haifa Port (510) joined. On 7–19 Dec the humidity gate would have removed 10 % of the
false arrivals and 2 % of the true ones; in the dry week, 329 → 156. The threshold was chosen on those same December
days (it holds on each half of them); real rain has yet to test it.

## Open

- Re-run the rain timing after the next wet week; it is the first test of the 19 Dec changes and of `RH_ARRIVE`.
- Moderate and heavy arrivals in very dry air (under 40 %): 34 in the dry week, on two days, none true. Over 7–19 Dec a
  gate on them did not help, so they keep their time.
- "גשם קרוב" on a clear day, from specks up to 80 km away: needs a second source (the IMS radar is in the archive).
- Today's low once the night is over: done the same day, at places on a station ([lows-2026-12-25.md](lows-2026-12-25.md)).
- Score the high of 25 Dec, and repeat the live check on a cloudy or wet afternoon.
- `build_live_tables.py` was changed for 512 but not re-run; station 512 needs its own data first.
