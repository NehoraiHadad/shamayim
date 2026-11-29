# Plan: the sky now, where the clouds really are

Owner, 29 Nov 2026: the scene should show the sky as it is, from the data we can get. That means where the clouds are,
how high they are, where they are going, and whether it is really raining. It should not spread one forecast number
over the whole dome. This plan only orders the work. Nothing in it ships before its verification step passes.

## Why: the case that started it

Shadmot Mehola, 29 Nov 2026, about 16:30. The owner saw clear sky to the south and over the place. A band of cloud
lay to the north and north-west, with more to the east, and it was coming in overhead. The app drew an almost
overcast sky: 56 % cover, the same in every direction. The 17:00 hour was labelled "טפטוף" (drizzle). Nothing fell.

What the data said, as read that afternoon:

| Source | Said |
|---|---|
| ICON | 42–79 % daytime cover, mostly low |
| ECMWF IFS | 9–16 % until 15:00, then 34–42 % (mid) at 16–17 |
| App, after the near-term fit | 56 % (the fit added about +10 pp) |
| Meteosat mask 14:15 UTC, sectors within 40 km | N 62 %, NW 46 %, NE 16 %, SE 8 %, E 1 %, S/SW/W 0 %, overhead clear |
| Meteosat cloud-top height 14:30 UTC | Around the place 2–3.5 km; to the north 4–7 km |
| MTG IR 10.5 µm (1 km, 10 min), two frame pairs | Cloud moving east at about 30 km/h. Models: wind at cloud height from 250–270° at 37–41 km/h |
| Both models | About 0.1 mm/h of drizzle; IFS at ≥ 90 % probability. So code 51 every daytime hour |

The satellite sectors match what the owner saw. The forecast number cannot tell north from south.

## What exists (extend it, do not duplicate it)

- `src/data/overhead/` (`fetchMask`, `cloudMask`, `maskSlots`, `observeCloud`, `useObservedCloud`): the client
  reads the EUMETView `msg_fes:clm` mask directly (CORS-open). It fetches a 24×24 px, 60 km box every 15 min, plus
  the two slots before it.
- `src/domain/observedCloud.ts`:
  - It takes the middle 30 km cover as one number.
  - That number corrects the model, capped at ±40 pp unless three slots agree, with a persistence weight and a fade
    to the model by 150 min.
  - It feeds the card and strip (`withObservedCloud`) and the scene (`airInput` → `correctCloudCover`).
- `src/domain/cloudSightings.ts`: at most 3 single patches, within 28 km, only when cover is under 50 %. They are
  drawn as `seenCells` in the low lattice, only in the live view.
- `src/domain/rainNowcast.ts` `motionBetween`: grid cross-correlation. Used for the radar today; it fits any binary
  grid.
- RainViewer radar (`useRainOutlook`) reaches only the rain headline and the map page. Nothing decides from it whether
  the scene is raining.
- Research (`research/verification/README.md`, nowcast section): persistence of the 30 km cover cut the error from
  about 16 pp (model) to 4.5–11 pp at 30–90 min. **An earlier try at moving the masks by measured motion did not
  consistently help the 30 km cover at 45–75 min.** That test scored one number, not where the clouds are. This plan
  must score placement, and keep motion only if it wins.

## What is missing

1. **Direction and distance.** The scene has one cover per layer for the whole sky. The satellite knows it per km.
2. **Height.** The mask is yes or no. Which layer (low, mid, high) comes from the models, even where the satellite
   measured the cloud top.
3. **Catching up to now.** An image is 15–35 min old when it arrives. Nothing moves it forward.
4. **Rain now.** Drawn rain comes from the model code and rate alone. Any rain code below 0.1 mm/h is drawn at
   0.2 mm/h (`airParts.ts` `rainRate`). One wet model makes the hour "drizzle" (`blend.ts` `blendWeatherCode`), even
   when that model shows almost no cloud.
5. **Near-term numbers.** The fit added cover where the satellite saw clear sky. The ICON share (40 %) carries
   ICON's valley low cloud. These belong to the scorecard (`docs/briefs/forecast-scorecard.md`, on branch
   `ccr-80d67d95-sjfxvc`); they are listed here so they are not lost.

## Design

### A. The observed sky map (data)

- **Area:** read a wider box, about 160 km at about 2.5 km per px (64×64), so cloud on its way in is seen before it
  arrives. Keep the middle 30 km cover for the existing correction, so nothing it was verified on changes by
  accident.
- **Layers:** in the same slot, read `msg_fes:cth` (cloud-top height, same grid, 15 min). Decode its colour ramp
  (legend: 320 m to 16 km) to metres. Each cloudy pixel goes to a layer by its top: low under about 2.5 km, mid
  2.5–6 km, high above that (the field's `GENERA` bases). Where the top is unknown, use the models' layer shares.
- **Motion:**
  - Measure it with `motionBetween` over the last three slots of the wide box, per layer where there is enough cloud.
    Optionally use MTG IR 10.5 µm (1 km, every 10 min) for a sharper vector, if the test below shows it wins.
  - Cross-check against the models' wind at the layer's height (850, 700 or 300 hPa). Where they disagree beyond a
    limit, or there is too little cloud to measure, use the model wind.
- **Catch up and look ahead:** move the map from its slot time to the minute shown. Its trust fades with lead, by a
  curve fitted on the archive (step E), toward the model's own field. Start from today's 150 min.
- **Night and low sun:** keep the existing doubt rules (`daylight`, `slotBeforeLowSun`, `NIGHT_DOUBT`). The night mask
  misses fog and takes cold ground for cloud.
- **Where it runs: the Worker** (owner, 29 Nov 2026).
  - Each slot, one upstream fetch of one image over all of Israel and the area around it (~2.5 km a pixel), per
    product. Decode it once, with a small pure-JS PNG decoder; the Worker has no canvas. Keep the decoded grid in the
    Cache API.
  - A route, say `/v1/sky-now?lat&lon`, cuts the place's box from it and adds the measured motion. It answers with a
    small JSON: the per-layer map, the slot time and the motion.
  - So EUMETView sees a few requests per slot in all, whatever the user count. The client stops fetching masks itself
    once the route is live.
  - Mind the Workers CPU limit: decode once per slot, never per request.
- **Night:** the mask is weakest where low cloud or fog is as cold as the ground. Add the night low-cloud test from
  the IR 3.9 µm − 10.8 µm difference (the "Fog / Low Clouds" product, MSG and MTG). Cloud-top height works at night as
  well. The replay scores night separately, and the night trust comes from it.

### B. The scene

- **The observed map enters the field.** Add `coverAt?(x, y)` per lattice to `FieldInput` → `FieldLayer`
  (`world/field/types.ts`), moved by the observed motion. It reaches three places:
  - `visitDay` (`shareOf(rank, Q(x,y))`)
  - `density.ts` `localIntensity` / `lambdaOf`
  - `farDensity.ts` `farStrips`

  Where the map is trusted it decides the cover there. Where it is not (beyond its box, at long lead, at night), the
  layer's forecast cover decides, as now. The 3 sightings and the 50 % limit then retire; `seenCells` stays only if
  the map cannot carry a single small cloud.
- **Already ray- or cell-based, so these follow by themselves:** the sun and moon discs through cloud
  (`transmitAlong`, `discThrough`), cloud shadows on the land (`projectCloudShadows`), and where rain curtains hang
  (`rainFrom` ranks the cells). Check them, but expect no new code.
- **Scalar consumers that need one decision.** These read one cover per layer:
  - diffuse light (`lightCloud`)
  - sky colour (`skyColour` `coversOf`, `theme/skyLight`)
  - stars (`night.ts`)
  - mist (`weatherMix` `cloudMist`)
  - water, Earth's shadow (`sky.ts`), optics (halo, rainbow), birds and contrails (`lifeSchedule`)

  They should take the cover **as seen from the place**: the map weighted by solid angle over the dome. Overhead
  counts more than the horizon, and every direction counts, not only the drawn view. Compute it once in the world and
  pass it as the layer's `cover`. The field keeps the map.
- **Cache keys:** `cloudField.ts` key, `cells.ts` `dayMatches`, and `memoOne(cloudFieldAt)` must include the map's
  slot and motion.
- **Scrub:** a picked future minute gets the map moved and faded by lead, the same as live. That replaces "sightings
  only in the live view". The past stays the model.

### B2. The day ahead: the models' own map

The observed map holds for about 1–2 h; after that, cloud forms and dies faster than motion explains. For the rest of
the 24 h, the scene takes the models' cover **by place**, not one number:
- The Worker asks Open-Meteo for the hourly layer covers on a ring of points around the place. For example 8
  directions × 2–3 distances (10, 25, 50 km), plus the place itself. ICON-EU is ~7 km and IFS ~25 km, so a finer
  ring adds nothing.
- The call is cached per area, like the forecast. Open-Meteo counts each point, so mind the daily quota; this
  environment was refused for the quota on 29 Nov.
- The field interpolates `coverAt(x, y)` from those points for each hour.
- **Hand-over:** at the minute shown, the observed map (moved, with its trust) sets the near hours. Its trust fades
  into the models' map, never into a uniform cover.
- **Calibrating the models' map:** before trust has faded, measure how far the models' map is off from the satellite
  (a band forecast too far south, say). Carry that shift or bias on, decaying with lead. Keep it only if the replay
  shows it beats the plain models' map.
- **Built (29 Nov 2026, branch `sky-ahead`), behind `ASK_SKY_AHEAD = false` in `request.ts`:**
  - Worker `GET /v1/sky-ahead?latitude&longitude&timezone` (`worker/src/skyAhead.ts`). The place is snapped to a 0.2°
    grid point, so nearby users share one answer. One multi-location call asks for that point and 8 directions at 15
    and 40 km (17 points), hourly total, low, mid and high cover of both models, 2 days, in the app's time zone.
    The answer is compact: the hours, and per model and layer a row a point. The models are blended in the app, where
    the cloud weights live. Cached like the forecast (Cache API and memory, coalesced), fresh 3 h (the models run every 3–6 h),
    stale-if-error 12 h, served only in the satellite area. Cost: 17 Open-Meteo calls a refresh, at most 136 a day per
    grid cell in use, and a daily budget of 3000 calls for the whole route (counted in the shared cache). Past it no
    refresh goes upstream: a stale copy, else a 429 and the app's own cover. The app's forecast, which draws on the
    same free 10 000 calls a day, is never starved by it. (First built with 0.1°, 25 points and 1 h: up to 600 a day
    per cell; cut on the owner's word, 29 Nov.)
  - `domain/modelsMap.ts`: **spatial differences only.** `cover(x, y) = clamp(appCover + w · (ring(x, y) −
    ring(place)))` with w = 1: the two models blended as for cloud (0.4/0.6), hours linear, points bilinear in radius
    and bearing round the grid point, the 40 km ring held beyond it. The place keeps the app's corrected cover (fit,
    IMS blend and the rest); the ring only moves cloud to where the models put it.
  - Hand-over: `skyAt` takes the models' map on the observed map's nodes and blends node by node,
    `w · observed + (1 − w) · models' map`, the night cap measured against it. Once the observed map has faded, or with
    no observation, the models' map stands alone for every hour it covers: `airInput` (scene, scrub) and
    `withObservedCloud` (card, strip) plug it in at the same seam, so the dome-weighted covers and the field follow.
  - Dev: `?skyAhead=1` in a dev build asks for it; `scene.html?ahead=band-north|flat` feeds a synthetic ring.
  - Waits: the replay `research/verification/verify_models_map.py` (models' map vs the uniform model cover against
    the mask, sector × ring and dome MAE, leads 1–24 h, holdout by date) needs Open-Meteo's previous-runs archive,
    refused for the quota on 29 Nov. The flag goes on only if the models' map wins there, with w from it; the Worker
    must be deployed first. The calibration above is not built.

### C. Text, card and labels

- "Now" on the card, the hero and the hourly strip's first slot should read the same dome-weighted cover as the
  scene. Then a sky clear overhead with a band on one horizon reads "partly", not "cloudy". The hours ahead keep
  `withObservedCloud`.
- `conditionOf` thresholds stay. Their input becomes truer.

### D. Rain and drizzle now

- **Rain now = observed.** For the current hour and the next 1–2 h, rain at the place comes from:
  - the radar (RainViewer, already fetched; ~4 km cells),
  - the IMS rain gauges near the place (`/v1/live`, which the Worker already reads),
  - and the satellite (no cloud overhead means no rain overhead).

  With no echo nearby and dry gauges, the scene draws no rain and the label says no drizzle, whatever the models'
  code says. Radar echoes moved by `rainOutlook` give the next hour. `rainView.ts` `rainColumns` (built, unused) can
  hang curtains where the echoes are.
- **Model code fix (all leads):** in `blendWeatherCode`, a single model's wet code does not decide when that model's
  own cover is low (e.g. under 30 %) and its rate is a trace (under 0.1 mm/h). The 0.2 mm/h floor in `rainRate`
  applies only when the hour's cover supports cloud thick enough to rain. Thresholds come from the scorecard's rain
  data (IMS gauges). Rain is the scorecard's first item anyway.

- **Built (29 Nov 2026, physical rules only; nothing fitted).**
  - Code check: a model's steady wet code (51–79) under 50 % of its own cover and below 0.3 mm/h (the top of light
    drizzle; Open-Meteo rounds to 0.1 mm, so the "under 0.1" of the first sketch never fires) gives way to its dry sky
    code, hourly and in the day's code. Showers, thunder, unknowns and any rate from 0.3 mm/h keep their codes.
  - Drawing: the 0.2 mm/h floor needs `thickCloud` ≥ 50, a shower/thunder code or an unknown deck; a dry code's trace
    under a thin sky is not drawn.
  - Radar veto: a frame no older than 20 min, RainViewer's coverage map clear within 20 km, no echo within 15 km, none
    due within the hour (no echo within 60 km when the motion is unknown). Now goes dry, fading to the models by
    +60 min; the card, strip and scene all read it. Drizzle under 80 %+ low cloud is left to the models (the beam can
    pass over it).
  - Not built: gauges (`/v1/live` carries temperature only) and the satellite "no cloud, no rain" test (waits for the
    scene's observed map).
  - Waits for the scorecard: the 50 %, 0.3 mm/h, 15 km and 60 min, fitted on IMS gauge hours (E3: false drizzle hours
    before and after).
- **Verified (29 Nov 2026, `research/verification/rain_rules_score.py`, `results/rain_rules.md`).** Today (l0) against
  IMS gauges (≥ 0.2 mm in the hour), held-out year from 2025-11-01, 86 stations:
  - Label (rain or drizzle): false alarms 47,548 → 37,091 hours, misses 2,990 → 3,892, ETS 0.237 → 0.269. Drawn rain:
    false alarms 72,841 → 54,182, misses 2,076 → 2,755, ETS 0.175 → 0.217. Day codes: ETS 0.470 → 0.503.
  - Fitted: the cover bound stays 50 %; the rate bound moved to 0.5 mm/h (`LIGHT_DRIZZLE_MM_H`). It gained label ETS
    +0.014 (95 % +0.010 … +0.018, days resampled) at stations the choice did not see, for about 9 % more missed rain
    hours. The deck bound stays 50 (tied to the cover bound; not archived, so only bounded).
  - Not verified: the deck rule exactly (no low/mid layers at the stations; total cover stood in), leads after today
    (no older runs of cover or chance), the forecast log (it keeps no cover or code), and the radar veto's 15 km and
    60 min (no radar archive). ICON's code is not archived; the result held under three versions of it.
- **Drawing tied to the word (29 Nov 2026, scored the same way).** The scene drew any blended rate above 0 under a deck
  whatever the code, down to 0.04 mm/h (ECMWF's lone 0.1 mm at its 0.4 share): 3.4 times as many hours as the gauges'
  rain hours. Now `rainRate` draws only under a rain code, so the picture never rains under a dry word, and under a thin
  sky only from 0.5 mm/h (`LIGHT_DRIZZLE_MM_H`, the code check's bound; no new constant). Candidates were a rate
  threshold with shower and deck exceptions, the code alone, and both; every station fold chose both, at 0.4 or
  0.5 mm/h (training ETS within 0.0005). Held-out year, unseen stations, gauge ≥ 0.2 mm: false alarms 51,785 → 31,079,
  misses 2,907 → 4,527 (+56 %), frequency bias 3.39 → 2.30, ETS 0.223 → 0.291 (95 % +0.056 … +0.081). Of the hours no
  longer drawn, 1,036 had 0.2–1 mm at the gauge and 584 had 1 mm or more. Where rain is drawn its rate is unchanged.
  A forced rate (`?wx=rain:`) brings its own rain code and deck, so dev weather draws what it forces. Not replayed: the
  provider's reading (its code is not archived), the minutes between hours, and the real deck.

### E. Verification (before anything ships)

All of it is replayable. The EUMETView archive keeps `clm` and `cth` since 2020 (15 min), MTG IR since 2024 (10 min),
and the radar for recent hours.

1. **Placement score.** For past place-times (the 7 places of `verify_cloud_nowcast.py`, plus Shadmot Mehola, plus
   days with fronts and with clear sky), build the map from slots up to T. Move it to T+15 … T+120 min, and compare
   with the real mask at that time:
   - per 8 sectors × 3 distance rings (0–10, 10–30, 30–60 km), and for the dome-weighted cover;
   - against three baselines: the model; today's method (one corrected number everywhere); the map held still
     (persistence).

   Keep motion only where it beats the map held still. Fit the trust-by-lead curve here.
2. **Layer check.** Compare `cth` layer shares with IMS observer reports (low, mid and high cloud amounts, where the
   stations report them) and the models.
3. **Rain check.** "Raining now", as radar plus gauges say and as the scene would draw it, against gauge hours. Count
   false drizzle hours before and after.
4. **The owner's eyes.** Keep logging cases like 24 Nov and 29 Nov (time, place, what was seen in which direction).
   Later, the app could offer a "what do you see?" tap.
5. **Scene checks.** Add a pixel still for the 29 Nov case: a fixture observation, Shadmot Mehola 16:30. It should
   show the north band and the clear south. Re-record the stills affected and look at them once (owner's rule: one
   critique and one fix round).

## Phases

1. **Data:** wide mask and height read, decode, per-layer map, motion, all with unit tests on recorded PNGs.
2. **Replay:** step E1 and E3 on the archive, written up in `research/verification/README.md`. Decision point: what
   ships, with which constants.
3. **Rain now and the drizzle fix** (D), with E3's numbers.
4. **The models' map** (B2): ring of points through the Worker, hand-over from the observed map. *Built 29 Nov 2026
   behind `ASK_SKY_AHEAD = false`*; waits for its replay (`verify_models_map.py`), then the flag.
5. **Scene:** `coverAt` in the field, dome-weighted covers for the scalar consumers, cache keys, scrub, the 29 Nov
   still. *Done 29 Nov 2026* (`domain/observedSky.ts`, `world/field/coverGrid.ts`; what is left is in `TASKS.md`).
6. **Card and labels** (C). *Done 29 Nov 2026*: now and the trusted hours read the dome-weighted total.
7. **Scorecard items** that are not this plan's: ICON weight, the near-term fit, b4432a3. These wait for the scorecard
   brief.

## Owner decisions

Decided 29 Nov 2026:
- Through the Worker.
- At night the map is weaker; use the IR low-cloud test and lean on the model where the replay says so.
- The text names no directions.
