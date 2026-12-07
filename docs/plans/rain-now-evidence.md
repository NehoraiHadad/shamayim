# Rain now: what the radar may say (7 Dec 2026)

Follows [rain-now.md](rain-now.md) (R1, R3, R4). Owner's report, 7 Dec 2026, about 16:20 at Shadmot Mehola: the
app said "יורד עכשיו גשם קל", and no rain was falling.

## What happened

- **The text came from the radar.** It did not come from the models. The rain row (`entryHeadline` → `rainVerdict`)
  said "יורד עכשיו" whenever the RainViewer frame had any echo near the place.
- **The echo was weak.** Over the place, in the app's own picture (zoom 6, smoothed), the frames showed:

  | Local time | Strongest echo |
  |---|---|
  | 16:00 | 12 dBZ |
  | 16:10 | −1 dBZ |
  | 16:20 | −1 dBZ |

  Light rain starts at about 15–20 dBZ. These readings were the faint grey-tan tail of a light band that had crossed
  the valley between about 15:20 and 16:00.
- **The gauges agree.** Sede Eliyyahu, Eden Farm and Ma'ale Gilboa caught 0.1–0.2 mm in that half hour, then
  nothing. Sede Eliyyahu's humidity was 67–76 %.

## Root causes

1. **Any tint counted as rain.** `useRainOutlook` turned every pixel with alpha ≥ 40 into band `radarBand + 1`, so
   the weak-return tan meant "light rain". In practice the threshold was about −3 dBZ.
2. **The image was smoothed.** RainViewer's `1_1` smoothing spreads a shower into a faint halo. The app then took
   the single strongest pixel in a cross about 12 km wide.
3. **Two authorities disagreed.** `withObservedRain` held light echoes back: it needed a wet model or two frames.
   The rain row read the raw `o.now` with no freshness or coverage check, so the headline could rain while the
   forecast was dry.
4. **The frame's age was ignored.** A frame is 10–25 minutes old when it is read. The rain that was over the place
   then had moved on, although its motion was already measured.
5. **Nothing checked whether the rain reaches the ground.** The Jordan Valley is in a rain shadow. Below a light
   echo the air is often dry, and the drops evaporate on the way down (virga).

## Evidence (91 IMS gauges)

Each radar frame was sampled at every IMS rain gauge, unsmoothed at zoom 7 (≈1 km) and as the app read it.
"Wet" means at least 0.1 mm in the 20 minutes after the frame.

Tools and data are in shamayim-data:

- `scripts/rain_now/` (collector, features, score);
- `radar_features/`;
- the report `scorecard_log/rain-now-2026-12.md`.

### Weak echoes say nothing

| The app's old "light rain", by strongest echo | Wet, 2 Dec storm | Wet, 7 Dec |
|---|---|---|
| ≤ 0 dBZ | 49 % | 38 % |
| 15–20 dBZ | 89 % | 74 % |
| 20–25 dBZ | 91 % | 90 % |
| Base rate (any row) | 53 % | 41 % |

### Dry air takes the rain

On 7 Dec, with an echo of 15 dBZ or more within 5 km:

| Station humidity | Wet |
|---|---|
| < 60 % | 14 % |
| 60–70 % | 22 % |
| 70–80 % | 43 % |
| 80–90 % | 67 % |
| ≥ 90 % | 62 % |

On 2 Dec the air was saturated everywhere (≥ 80 %), and the echo alone was a good guide.

### The gauge is the best single clue

If the gauge was wet in the last 10 minutes, the next 20 were wet in 70 % of cases. If it was dry, in 23 %.

## The design

`src/domain/rainNow.ts` is the one answer. The rain row, the rain map, the forecast's "now" (hero, theme, strip,
sentence) and the scene all read it:

```
unknown  no picture fresh (≤ 20 min) and covering all round the place
dry      no echo of RAIN_DBZ (15) or more within HERE_KM (3 km) of the place, after moving the picture
         on by the rain's motion × the frame's age
rain     a gauge within 15 km caught ≥ 0.1 mm in its last two 10-minute records, or the echo is
         heavy (≥ 40), moderate (30–40) with humidity ≥ RH_DRY (55 %), or light (15–30) with
         humidity ≥ RH_WET (75 %)
aloft    an echo over the place in drier air: "גשם בגובה, כנראה לא מגיע לקרקע"; the reading is dry,
         the hours stay the models'
```

**Humidity comes from the nearest gauge's station.** Without one, it is the forecast's corrected humidity. With
neither, the old two-frame rule applies.

The data the decision needs:

- **The radar image.** Unsmoothed (`0_0`), decoded to dBZ through RainViewer's published colour table
  (`radarColour.ts`), not by hue. The wide zoom-6 grid keeps motion, arrival and the nearest rain. A zoom-7 square of
  ±30 km round the place decides "here now".
- **The gauges.** `/v1/ground` (Worker, `ground.ts`) gives the nearest two IMS gauges within 15 km: their last
  three 10-minute rain records, humidity and temperature. It reads them on request and caches them 10 minutes.
  IMS publishes each record 20–30 minutes late.
- **The archive.** The Worker's R2 radar archive now also keeps the three unsmoothed zoom-7 tiles of each frame,
  so the thresholds can be scored on exactly what the app reads.

**Replay (`rainNow.test.ts`).** The 14:20 UTC frame at Shadmot Mehola, read at 14:30, finds an echo of 17 dBZ over
the place, with humidity 74 % at Sede Eliyyahu and its gauge dry. The answer is "aloft", not "raining now".

## What is still a first guess

- The thresholds (15 dBZ, 3 km, 75 % / 55 %) rest on two afternoons. With few independent rain cells, a
  false-alarm rate (FAR) below about 0.33 could not be shown at any useful detection rate, partly because a 0.1 mm
  gauge misses drizzle.
- **Next step (R4).** Score them on a week or more of the R2 archive against IMS 10-minute Rain and RH, by station
  and by region: the valley, the coast and the hills.
- **Access needed for that.** Reading the archive needs a Cloudflare token with R2 read (`radar_from_r2.py`). The
  session's token had none.
