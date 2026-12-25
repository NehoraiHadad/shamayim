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
dry      no echo of RAIN_DBZ (15) or more within HERE_KM (5 km) of the place, after moving the picture
         on by the rain's motion × (the frame's age + FRAME_LAG_MIN, 10 min: its label runs ahead of its rain;
         docs/audits/rain-now-2026-12-25.md)
rain     a gauge within 15 km caught ≥ 0.1 mm in its last two 10-minute records, or the echo
         (of any strength) is in air of humidity ≥ RH_WET (75 %)
aloft    an echo over the place in drier air: "גשם בגובה, כנראה לא מגיע לקרקע"; the reading is dry,
         the hours stay the models'
ending   would be rain, but the picture moved on ENDING_MIN (10) more minutes has none over the place:
         the tail of a band passing, "הגשם עובר, נגמר בדקות הקרובות"; the forecast stays the models'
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

**Replay (`rainNow.test.ts`).** The 14:20 UTC frame at Shadmot Mehola, read at 14:30, finds a light echo (22 dBZ
within 5 km), with humidity 74 % at Sede Eliyyahu and its gauge dry. The answer is "aloft", not "raining now".

## The week from the archive (2–7 Dec 2026)

Scored with R2 read access on 7 Dec: 722 frames of the archive's smoothed zoom-6 tiles, 91 IMS rain stations, about
50,000 station-frames outside the Negev (shamayim-data `scripts/rain_now/features_r2.py`,
`scorecard_log/rain-now-2026-12.md`). Rain reached the gauge within 20 minutes in 34 % of them.

**Humidity decides more than echo strength.** Share of cases wet, by the station's humidity, with an echo within 5 km:

| RH | light echo | moderate | strong |
|---|---|---|---|
| < 65 % | 20 % | 28 % | 20 % |
| 65–75 % | 34–35 % | 30–36 % | 34–37 % |
| 75–80 % | 47 % | 55 % | 57 % |
| 80–85 % | 50 % | 61 % | 67 % |
| ≥ 85 % | 65 % | 78 % | 78 % |

(Bands of the smoothed picture, whose peaks read about 10 dBZ under the unsmoothed one on the 7 Dec frames: "strong"
here is about 40 dBZ and more unsmoothed.) Each row spans 4–6 days and 8–70 stations. So the first guess that moderate
rain needs only 55 % and heavy rain none was wrong: **every band now needs RH_WET**.

**5 km beats 3 km.** Detection rose from 0.51 to 0.59 for a false-alarm rate of 0.33 instead of 0.30 (CSI 0.42 →
0.46). The unsmoothed 7 Dec frames agree (CSI 0.36 → 0.40). The frame's age and the motion leave a few km of doubt
anyway. HERE_KM is now 5.

**Kept.** 15 dBZ (unsmoothed) and RH_WET 75 %: 10 dBZ added false calls on the unsmoothed frames, and 80 % lost
more rain than it saved false calls.

**The false-alarm floor (~0.3) is the gauge.** In the Jordan Valley, echoes in air of 75 % and more reached the
gauge in only about half the cases, at every humidity above that. A 0.1 mm tipping bucket misses drizzle, so part of
that floor is not a false call.

## The app's own timing, and rain that is ending (R6)

**The week replayed as the app sees it.** Each frame was read 10–20 minutes after its time, moved on by the motion
from the frame 30 minutes older, with the gauges as the IMS publishes them (shamayim-data
`scripts/rain_now/replay_week.py`).

- **The motion step works.** Without it there are 10–14 % more false calls.
- **About a third of the readings that the picture, moved on 10 minutes more, no longer covers were wet** (35 %;
  coast 32 %, hills 39 %, valley 19 %). These are the tails of bands passing: the "it just stopped" calls.
- **`rainNow` now answers `ending` for them.** False "raining now" fell by 22 % (frame read at 10 minutes) and 18 % (at
  20 minutes), for about 4 points of detection.
- **Not adopted.** A weakening echo, and "no rain 5 km upwind", cost more detection for less.

## What is still a first guess

- The week was a wet one: humidity was 85 % or more in most cases, so the dry-air rows rest on a few hundred cases.
- The week is the smoothed picture. Once the Worker change is deployed, the archive keeps the unsmoothed zoom-7
  tiles (`_7raw_`), and the thresholds should be scored again on exactly what the app reads.
