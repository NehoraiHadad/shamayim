# Load and interaction optimization, 25 Dec 2026

What was measured, what shipped and what was dropped. The scene's pixels, the world it draws and the app's wording are unchanged. Nothing here is deployed yet; the header rules take effect only with a deploy.

## Method

- `e2e/app.load.mjs`: production builds served by `e2e/appReplay.mjs`, which replays real answers recorded from the live site and the map hosts, over a simulated slow 4G (1.6 Mbps, 150 ms) and applies the build's `_headers`. Chromium, phone viewport, CPU ×4.
- *Cold* is a first visit with nothing stored, *warm* a second one, *INP* the slowest event of one tap on each control.
- Before is `3fd5ae0`, after is this branch. Runs alternate between the two builds; medians of 7, with [min–max].
- `node e2e/app.load.mjs --builds=before:<dist>,after:<dist> --runs=7` repeats it.

## Results

| Cold | Before | After |
|---|---|---|
| First paint (FCP), ms | 860 [824–896] | 864 [816–960] |
| Largest paint (LCP), ms | 3780 [3384–4180] | **2600** [2432–3188] |
| First numbers, ms | 3742 [3339–4119] | **2558** [2384–3124] |
| The place's own land known, ms | 11341 [10914–11695] | **10261** [9877–11849] |
| Scene painted, ms | 12552 [11768–12892] | 11982 [10817–14551] |
| Layout shift (CLS) | 0.247 | **0.001** |
| Blocking time (TBT), ms | 2128 [1676–2370] | 2356 [1536–4346] |
| Longest task, ms | 1188 [1010–1493] | **863** [731–1842] |
| Requests | 124 | **104** |
| Bytes, kB: all / scripts / other hosts | 2080 / 854 / 698 | **1953 / 731** / 693 |
| JS heap, MB | 20 | 19 |

| Warm | Before | After |
|---|---|---|
| FCP, ms | 172 [124–224] | 200 [136–252] |
| LCP, ms | 1120 [968–1500] | **884** [804–1056] |
| Place's own land known, ms | 3560 [3192–4704] | **2783** [2364–3201] |
| Scene painted, ms | 5807 [5464–9068] | **4974** [3974–7562] |
| CLS | 0.227 | **0.001** |
| TBT, ms | 3507 [3263–5612] | **2473** [2104–3230] |
| Longest task, ms | 1007 [884–1394] | **748** [564–910] |
| Requests | 55 [43–63] | **17** |

| INP, ms | Before | After |
|---|---|---|
| Pick an hour | 328 [192–560] | **120** [88–136] |
| Next hour | 232 [192–488] | **96** [64–112] |
| Back to now | 168 [120–240] | **64** [48–120] |
| Place picker | 128 [96–168] | 128 [104–200] |
| Rain map | 192 [112–232] | 184 [144–288] |
| Wear details | 56 [32–80] | 64 [40–104] |
| A day | 104 [72–208] | 112 [80–184] |
| Feedback | 72 [48–112] | 72 [56–104] |

Not improved: cold blocking time (the ranges overlap, the median is slightly higher), FCP, and the cards' INP. The cold scene time is better in the median but its range overlaps.

Scripts: the scene chunk 336 → 206 kB gz, the main chunk 212.6 → 205 kB gz, precache 2205 → 1904 KiB. The painters (130 kB gz) are a chunk of their own.

World building in Node (CPU ms, unthrottled, 5 alternating runs): the minute tick with an observed cloud map 130 → 2.0; the first world ~716 → 627; a rebuild ~175 → 159. The tick was a long task of about half a second every minute on a phone.

Scene frames (`scene.perf.mjs`, before and after alternating, 3 runs each) are the same within noise: animated frame, scrub, first paint and memory (Shadmot 35.7 MB in both).

## Shipped

- **Painters load only where the page paints.** With a paint worker the page needs just which layers are light and which a style owns (`scene/paint/hands.ts`, held to the painters by a test).
- **The forecast is asked for before the script loads.** An inline script in `index.html` sends the requests; the app takes each answer by its exact address (`data/earlyRequests.ts`). The first visit's addresses are written out there: a test fails if the app's own change.
- **The scene chunk is preloaded** at low priority, and its data and paint workers start beside it.
- **No layout shift**: the scene's fallback holds its place while the chunk loads.
- **Hour picks are transitions**: the strip marks the hour at once, the scene follows.
- **Arrivals are drawn together**: place data arriving within 250 ms (1 s at most) builds one world (`scene/react/useSettled.ts`).
- **Less work per world**: time-zone offsets, date formatters, the observed sky's reads, the life schedule's air and the skyline's lookup are cached or searched instead of recomputed.
- **Fewer requests**: a GIBS date without the place's own tile is skipped after one 404; satellite, cover, overpass and GIBS code load on use.
- **Caching** (`public/_headers`): `/data/city|land|landmarks` for an hour, then served stale while revalidating for up to a week; versioned `/data/village` files are immutable.

## Dropped

- Holding the terrain tiles until the scene chunk is in: the scene came 1.4 s sooner but the real land 1.3 s later.
- Fonts and the map library: already preloaded and already lazy, nothing to gain.

## Checks

- Typecheck clean, oxlint exit 0 (warnings only), vitest 416 files / 3193 tests passed. A skyline test was added after that run and passes.
- `test:pixels` 71/71 at 0.000 %, in the worker and with `SCENE_PAINT=main`.
- Worlds hashed over 270 cases (6 places, 5 times, 3 observations, 3 minutes): identical to before.
- `test:perf`, three full runs. (1) Busy machine, inconclusive: Shadmot `scrub.land` p95 47.3 ms over 42. (2) Quiet machine, **failed**: Haifa `loading` p95 7.7 ms over 7.5. (3) Within budget, on a machine that got busy.
  Both overs were re-run against the old code, alternating. `loading` p95: 4.0–4.8 ms after, 4.3–4.7 before. `scrub.land` p95 over six runs each: 28.7–48.6 ms after (median 34), 28.1–35.6 before (median 30.5). So `scrub.land` may be a few ms worse at its p95; its p50 is unchanged at ~0.8 ms.

## Open

- First-world long task, ~0.75–0.85 s at CPU ×4, and the cold blocking time with it: needs the world and model in a worker.
- About 630 kB of the first visit is terrain tiles from S3; a panorama made by the Worker would replace them.
- Landmark crops are ~125 kB a sector.
- `useSettled` has no unit test (the repo has no DOM test setup); the load bench and the pixel tests run through it.
