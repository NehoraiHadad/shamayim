# Plan: rain now, the next steps (IMS radar, rain that is ending, a fair test)

Written 7 Dec 2026, after the week's calibration (`rain-now-evidence.md`, PR #27). It continues `rain-now.md` (tasks
R0–R4) with R5–R11. Every step is scored before it is trusted, as before.

## Where things stand

- **The rule (PR #27).**
  - "Raining now" needs an echo of 15 dBZ or more within 5 km, after moving the picture on to now.
  - It also needs humid air near the ground (RH ≥ 75 %) or a nearby gauge that caught rain.
  - Over 2–7 Dec, false calls fell from 43 % to 33 %.
- **What the remaining false calls are** (about 5,000 over the week):

  | What happened | Share | Notes |
  |---|---|---|
  | The rain had just ended at that gauge, in the 40 minutes before | 86 % | |
  | The rain arrived 30–60 minutes later | 6 % | |
  | No rain at the gauge within an hour either way | 8 % | Mostly weak echoes |

  So the problem left is less "is it raining" than "has it just stopped".
- **Why we lag.**
  - RainViewer publishes a frame every 10 minutes, about 10 minutes late.
  - IMS publishes gauges 20–30 minutes late.
  - A 0.1 mm tipping bucket does not see the drizzle at the end of a band.
- **Where the radar comes from.** RainViewer's Israel sources are the IMS and Daronet DBS2004 (Ems Mekorot), two
  stations, IDs ILDL and ILBG.
- **The radar is blind in places.** Stations in the Hula and the Golan were wet with no echo at all in about 30–40 % of
  cases.
- **The IMS radar itself**, checked on 7 Dec. It has no documented API. The website reads a JSON list:

  ```
  GET https://ims.gov.il/he/radar_satellite      (Accept: application/json)
    data.types.IMSRadar[]  { forecast_time (Israel time), created (UTC), file_name, type: IMSRadar4GIS }
    data.types.radar[]     the composite radar ("מכ״ם משולב"), radarComposite_*.gif
    data.radar_colorbar    16 colours with mm/h stops: 0.1, 0.2, 0.7, 1.2, 2, 4, 6, 9, 13, 18, 24, 30, 40, 50, 100, 200
    data.rain_radar_is_active, data.summer
  ```

  - **`IMSRadar4GIS`** is a 940×940 indexed PNG, about 0.6 km a pixel, one every **5 minutes**. It is on the site
    about 5 minutes after the scan (the 20:50 frame's file is stamped 18:55:10 UTC), and the list keeps about 2 h.
    The status code in its name (`_0.png` means OK) is the radar's own health flag.
  - **The composite** is 1122×1122, every 10 minutes.
  - **Bounds** are hard-coded in the site's script (`radar-satellite.events.js`). For `IMSRadar`: north 34.532,
    east 37.865, south 29.447, west 31.766, laid on a Leaflet (Web Mercator) map. The projection of the image itself
    is not stated.
  - **No CORS headers**: the app cannot read the pixels in the browser. It must go through the Worker.
  - **Terms of use** (`/he/info_page_data/226`):
    - copying, distribution and derived works are allowed, with a prominent credit and a statement that the IMS
      bears no responsibility;
    - there is no promise of continuity: a continuous service must monitor the feed and keep a backup;
    - the format may change without notice.

## Order

```
R5  perf-test fix (own small PR)            independent; unblocks green CI
R6  "is it ending" on the archived week     now, no deploy needed
R7  archive the IMS radar (Worker)          built 7 Dec; starts the clock once deployed
R8  decode and place the IMS image          done 8 Dec (data repo)
R9  head-to-head: IMS vs RainViewer         after ≥ 7 rainy days in the archive
R10 app reads the IMS radar                 only if R9 says so
R11 re-score the thresholds on what the app reads   with R9's data
```

The owner's part:

- merge PR #27, so the Worker deploys;
- merge R5's PR;
- later, merge R7 and R10.

Nothing else needs a decision until R9's result.

## Tasks

### R5: the warm-scrub perf test judges the runner, not the code (app; small)

**Done 7 Dec**, on PR #27's branch: the budgets are now the ratio to the reference loop, 1.34 and 1.54 (p95 + 15 % of
37 CI runs), with an 8 ms ceiling. All 37 past runs pass; three failed the old budget. A scrub made about 50 % slower
locally passed in some runs: the ratio, like the old budget, catches only large regressions. The real speed gate stays
`npm run test:perf`.

`src/world/field/density.perf.test.ts › …observed map… 3.9 ms` failed on PR #27 (3.91, then 3.99 ms) and on
`main` on 2 Dec (4.05 ms). The code it measures is untouched. The test compares absolute milliseconds with a budget
taken from a runner-bound spread of 1.75–3.41 ms.

1. Print the ratio to `referenceLoop()` that `pairedSamples` already measures, in CI as well. The CI log is silent
   today, so the console output needs to be visible.
2. Collect it from 5 CI runs of `main`, and from a deliberately slowed build (an extra layer pass) to see that the
   ratio does catch a real regression.
3. Budget the two warm-scrub tests on that ratio (p95 + 15 %, the rule the file already uses). Keep a generous absolute
   ceiling (for example 8 ms) so a broken runner still fails.

Accept:

- 5 re-runs green on `main`;
- the slowed build fails;
- no other perf test changed.

### R6: "the rain is ending" (data repo first, then app)

**Done 7 Dec.**

- The motion step is confirmed.
- "Gone 10 min on" is adopted as `rainNow`'s `ending` state: 22 % fewer false "raining now", about 4 points of
  detection lost. The scores are in `rain-now-evidence.md`.
- The gauge's newest record alone, a weakening echo and "no rain upwind" are not adopted.
- **Left open.** No replay of a real ending frame: the 7 Dec fixture's rain moves at 8 km/h and stays. Add one from
  the archive's unsmoothed frames once they exist.

The biggest share of the false calls, measured on the week we already have (`radar_features/2026-12-02_07_r2.csv.gz`
plus the frames in R2). No deploy is needed.

**1. Score the app's own timing, not frame-time against gauge-time.**

- In the app, a frame is 10–20 minutes old when read, and the picture is moved on by the motion.
- Port the app's motion estimate (`rainOutlook` in `rainNowcast.ts`, cross-correlation of the last two grids) to
  `scripts/rain_now/` and check it on the archived frames.
- Score the rule as the app runs it: frame age 10 and 20 min, with and without the motion step.
- This also tests the advection itself, which no score has yet.

**2. Candidates against the "just ended" calls:**

- **Trend.** The strongest echo near the place, now against the frame before. Is a falling or vanishing echo followed
  by dry gauges? Also: is the echo on the downwind side of the place, so the band has passed?
- **Gauge.** Only the newest record, not the newest two. And a gauge that was wet but has its newest record dry while
  the echo weakens: should that read as "ending"?
- **Edge of the echo.** The place within 1–2 km of the echo's upwind edge (the band's tail): the share wet.

**3. Words.** If a state is told apart reliably, give it its own text and do not call it "raining now":

- "הגשם נחלש" or "הגשם עובר", for a band leaving;
- "טפטוף אחרון" only if the gauges show drizzle after band tails.

Scored as a calibrated share, like the RH table, not by feel.

Accept:

- a table in `scorecard_log/rain-now-2026-12.md`;
- a rule change in `rainNow.ts` only if it cuts false calls by at least 15 % for at most 5 points of detection, on two
  separate rain days;
- new states get their own tests and a replay case.

### R7: archive the IMS radar (Worker)

**Built 7 Dec** (`worker/src/imsRadarArchive.ts`, tests `worker/test/imsRadarArchive.test.ts`); live from its deploy.

- **What it stores.** Every `IMSRadar4GIS` frame (5 min) and the composite at minute 0 and 30, as R2 objects
  `imsradar/<YYYY>/<MM>/<DD>/<YYYYMMDDTHHMMZ>_<ims|composite>.<png|gif>`.
  - The frame time is `forecast_time` (Israel time → UTC, the offset checked against `Asia/Jerusalem`).
  - The custom metadata holds the source path, `created`, `fetchedAt` and the status code from the name (`_0.png`).
  - The JSON list is kept once a run, `imsradar/index/<run>.json`, so the colour bar and the radar's on/off state are
    known for every hour.
- **Fetch budget** (free plan, 50 external a run). Both options in the plan were set aside:
  - a service binding to the same Worker counts as a subrequest of the caller and could not be test-deployed from here
    (the token has no Workers permission);
  - storing IMS frames every 10 min only would halve the frames R9 can compare.

  Instead the RainViewer archive drops its two smoothed zoom-6 tiles a frame, from 8 Dec. The app no longer reads them;
  the three unsmoothed zoom-7 tiles cover all of Israel (north to 34.3° N). The run is now 12 (other jobs) + 1 + 3 × 6
  (RainViewer) + 1 + 12 + 2 (IMS) = 46 of 50. The research's `radar_log` CSV, sampled from the smoothed zoom-6 tiles by
  the data repo's `radar_from_r2.py`, ends on 7 Dec; `scripts/rain_now/features_r2.py` (unsmoothed zoom 7) replaces it.
- **Newest first.** The list holds about 2 h, and a run takes at most 12 IMS frames (one hour). Newest first, a missed
  run loses only its own hour, and the archive does not fall behind.
- **Robustness.** The listing's shape and every path are checked (under `/sites/default/files/ims_data/map_images/`, no
  `..`, png or gif); anything else is skipped. It never throws into the rest of the cron. With
  `rain_radar_is_active` 1 and no IMS frame for over 30 minutes it logs `[ims-radar] radar on but no frame for N min`,
  the monitoring the terms ask for.
- **Size.** About 33 KB a frame and 175 KB a composite: ~750 KB an hour, ~0.55 GB a month, inside the free 10 GB.
  Nothing is deleted yet.
- **Checked.** Worker tests on a trimmed real listing; `tsc`; one run of `archiveImsRadar` against the live site
  (7 Dec 21:05 UTC) stored 12 frames, 2 composites and the list, 15 fetches.

Still to accept, after deploy: the first day's objects listed from R2 and counted against the listing.

### R8: decode and place the IMS image (data repo)

**Done 8 Dec** in the data repo (`scripts/rain_now/ims_radar.py`; results in `scorecard_log/rain-now-2026-12.md`),
on the archive's first night (72 frames, 91 gauges, 1,200 wet 10-minute intervals):

- **Colour → mm/h → dBZ.** All colours in use lie near the colour bar's path. IMS reads +2.6 dBZ over RainViewer;
  RainViewer's 15/30/40 dBZ match IMS 16/34/39 by share, so the app's bands carry over provisionally.
- **Placement.** Web Mercator between the site's bounds, as the site overlays it, with no correction. Against the
  gauges it is within ~1–2 km of the best shift. A radar-centred grid fitted to RainViewer fit RainViewer better and the
  gauges worse.
- **Time.** Frame T shows the rain of T..T+10 min and matches RainViewer's frame T+10, so the IMS picture is about
  10 minutes fresher at the same label.
- **Left for R9:** the coverage map (blind sectors), which needs many more frames.

The original task:


1. **Colour → mm/h.**
   - The PNG's palette is smooth, not the 16 stops.
   - Decode by the nearest point on the piecewise-linear colour path through the 16 stops, in RGB, interpolating mm/h
     in log space between the stops.
   - Flag colours further than a set distance from the path (labels, borders) and treat them as no echo.
   - Check on several days that nothing common is flagged.
2. **mm/h ↔ dBZ** with Marshall–Palmer (Z = 200 R^1.6), so the same 15 / 30 / 40 dBZ bands apply. 15 dBZ is about
   0.3 mm/h.
3. **Where each pixel is.** The bounds are known; the projection is not.
   - Test equirectangular against Web Mercator by cross-correlating the decoded field with RainViewer's raw zoom-7
     picture of the same minute: the shift and stretch that fits best.
   - Confirm with the coastline in a frame with sea clutter, if there is one.
   - Write the result into the script and the plan.
4. **Coverage.** Mark where the IMS image never shows an echo in rain (blind sectors). Compare with the Hula/Golan gap
   in RainViewer.

Accept:

- `scripts/rain_now/ims_radar.py` with a self-test on a stored frame;
- a note with the fitted projection and its residual (pixels).

### R9: head-to-head, IMS radar against RainViewer (data repo)

**Scored 25 Dec** on 8–19 Dec (7 events, 10,411 wet station-clocks): the IMS radar at 16 dBZ within 3 km beats RainViewer, also after
RainViewer's label lag was corrected (CSI 0.49 → 0.54, FAR 0.32 → 0.25), in coast, hills, valley and north. The bar is met on
the main measure. R10 waits for the owner. The composite was not scored. Details: `docs/audits/rain-now-2026-12-25.md`.

**When.** After at least 7 rainy days in the archive, or 5,000 wet station-frames over 3 separate systems, whichever
comes later.

**How.**

- The same stations, wet definition and rule, with the app's frame age and motion step (from R6).
- Sources, each alone and side by side at the gauges (the data repo's `scripts/rain_now/cross_sources.py` builds the
  table, `score_cross.py` scores it; first night in `scorecard_log/rain-now-2026-12.md`):
  - IMS 5-min;
  - IMS on the 10-min frames only, so the gain from the cadence is seen apart from the gain from the radar;
  - RainViewer raw zoom 7 (the zoom-6 tiles are no longer archived, from 8 Dec);
  - the IMS composite (:00 and :30 only);
  - Meteosat cloud mask and cloud-top height (EUMETView, served months back);
  - Open-Meteo's precipitation (historical forecast API);
  - the gauges' own humidity, as the app's rule uses it.
- Combinations worth a decision:
  - both radars, and either radar;
  - a radius narrower than 5 km on IMS (2 km led on the first night);
  - echo under a clear sky or low cloud tops as clutter;
  - the composite instead of the IMS radar alone.
- By region: coast, hills, valley, north (Hula, Golan, Upper Galilee).

**First night (7–8 Dec, 84 gauges, 564 wet intervals): leads, not results.**

- IMS equals RainViewer at 5 km (CSI 0.60). It is better under the app's rule (0.66 vs 0.62) and at 2 km (0.70 vs
  0.60).
- The composite led on its rows (0.63).
- The satellite's "no cloud" ruled out rain well.
- The model added nothing.

**Also measure.**

- **Latency.** `created`/`fetchedAt` against the frame time, for both sources.
- **Availability.** The share of the rainy hours each source had a fresh frame.

**Decide.** The IMS radar becomes the main source if both hold:

1. its CSI is at least 0.03 above RainViewer's, with no worse false-alarm rate;
2. it does so overall and in at least two regions.

Otherwise RainViewer stays, and the IMS archive is stopped. Any combination above that passes the same test (CSI
+0.03, no worse false-alarm rate, overall and in two regions) is adopted the same way, through R10 and R11.

Accept: a scorecard section with the tables and the decision.

### R10: the app reads the IMS radar (app + Worker; only if R9 says so)

- **Worker** `/v1/radar-ims`:
  - lists the frames;
  - proxies the newest few images (no CORS on ims.gov.il), with an edge cache of 5 minutes for the list and a day for
    images;
  - validates the listing as in R7;
  - answers 503 when the feed is stale (newest frame older than 20 min while `rain_radar_is_active`).
- **App**:
  - `src/data/overhead/imsRadar.ts` decodes the image to the same `HereEcho` / grid in dBZ that `rainNow` reads.
    `rainNow.ts` does not change; the source does.
  - RainViewer stays as the fallback, used whenever the IMS frame is missing, stale or flagged. This is the backup the
    terms ask for.
  - The motion still comes from the last two frames, now 5 minutes apart.
- **Credit.**
  - "מכ״ם: השירות המטאורולוגי" next to the rain row and on the rain map, where it can be seen;
  - the IMS no-liability line in the footer's data credits.
- **Freshness.** `FRESH_MIN` may drop from 20 to 15 with 5-minute frames. Score that in R9 before changing it.

Accept:

- unit tests for the decoder against R8's self-test frame;
- a replay test on an archived rainy minute: the same answer as R9's scoring code;
- a fallback test (no IMS → RainViewer);
- the credit visible in a screenshot.

### R11: re-score the thresholds on what the app reads

With R9's data:

- re-check 15 dBZ, 5 km and RH 75 % on the source the app will read (unsmoothed);
- fit the smoothed → unsmoothed scale (about 10 dBZ on 7 Dec) on the full week, not one afternoon.

Change only what moves CSI by 0.02 or more on two separate systems.

## Risks

- **The IMS listing is the website's, not an API.**
  - It can change or close without notice (the terms say so).
  - That is why the Worker validates it, R10 keeps RainViewer as the fallback, and the cron logs gaps.
  - If R9 favours the IMS, ask the IMS for an official feed (info@tehila.gov.il or the site's contact page). The
    terms already allow the use; this is about stability.
- **Projection doubt** (R8). Until the fit is confirmed on real rain, no IMS pixel is used for "here".
- **A dry spell.** R9 waits on the weather. R6 does not: it runs on the week already in hand.
- **Budget** (R7). Settled by dropping the smoothed zoom-6 RainViewer tiles: 46 of 50 a run. Any new fetch in the hourly cron must fit the 4 left.

## Not in scope

- Paid radar sources.
- Lightning (no feed).
- The satellite products in the same listing. They are noted for a later fog or dust look, not used here.
