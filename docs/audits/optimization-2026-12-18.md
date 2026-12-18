# Shamayim — optimization brief (18 Dec 2026)

Read-only review of `/home/user/shamayim` at `42097ed`, plus measurements against the build and production.
Scratch evidence is in `(session scratch, not kept)`:
- `build.log`
- `prod.log`: production cold load, then warm (SW) load. Playwright, 375×812 px at dpr 2.75, CPU ×4.
- `prod2.log`: a second cold load.
- `perf.log` and `perf2.log`: `npm run test:perf`.
- `load.cjs`, `idle.cjs`, `ab.cjs`, `trace.cjs`, `smsize.cjs`: the measurement scripts.

Caveat: the first `perf.log` overlapped with the Playwright runs. `perf2.log` (Shadmot only) ran alone and is the clean number.

## Measured baseline

| What | Value |
|---|---|
| Build | index 584 kB (206 kB gz), CanvasScene 807 kB (334 kB gz), paintWorker 394 kB, maplibre 1.03 MB (lazy), precache 38 entries / 2.2 MB |
| Main chunk by source | react-dom 202 kB, src/data 153 kB (land 45, landmarks 26, city 20, openMeteo 13, overhead 12, terrain 11), src/ui 77 kB (overhead 23), domain 47 kB |
| CanvasScene by source | scene/paint 358 kB, scene/model 216 kB, world 70 kB |
| Prod cold, place with normals not cached | FCP 0.64 s, **first numbers 10.4 s**, LCP 10.1 s, canvas 12.5 s, 112 requests, **11.5 MB** |
| Prod cold, normals cached | FCP 0.27 s, numbers 1.58 s, LCP 1.2 s, canvas 3.8 s |
| Prod warm (SW + localStorage) | FCP 0.14 s, numbers 1.49 s, canvas 4.2 s, 50 requests, 1.7 kB from the network (all else from SW or cache) |
| Long tasks over 25 s (×4) | 122–135 tasks, 15.7–17.3 s in total; the longest is 0.7–1.05 s |
| Idle, top of page, unthrottled headless (software raster) | main thread **75 % busy** at 60 rAF/s and 60 layouts/s |
| Same, with `prefers-reduced-motion` | 0 % |
| Same, scrolled to the week list (canvases fully off-screen) | still **76 % busy** |
| test:perf Shadmot, now vs perf.md's last entry (20 Nov) | modelCold 304 ms (was 25–51), scrub.model p95 66 ms (was 19–26), worldCold 757 ms (was 579–688), anim frame p95 8.6 ms (budget 4), living-land firstFallbackPaint **11.2 s**, exit 1 (OVER) |
| Worker logs, last 24 h | /v1/normals 63 requests (more than /v1/forecast's 50), `[fallback] none /v1/normals` 24×; one GPS place seen at full precision (31.3919471, 35.1135364) |

## Ranked items

### 1. `/v1/normals` blocks the first numbers and spends Open-Meteo quota
**What.** `openMeteoIcon.getForecast` waits for all six fetches with `Promise.allSettled`. That includes normals, which has an 8 s timeout.

The Worker's normals call asks the archive API for 30 years of daily data (1991–2020, 10,958 days, 3 variables). By Open-Meteo's counting rule (over 2 weeks counts as more than one call) that is **about 783 calls per request**. The per-minute limit is 600, so one miss can exceed it alone.

**Evidence.**
- `curl /v1/normals` for Shadmot returned 429 "Minutely API request limit exceeded" three times.
- The cold browser load aborted normals at 8 s. The numbers appeared at 10.4 s, against 1.6 s when normals was a HIT.
- Failures are `no-store` and the client caches only successes. So every refresh and every open retries: 63 normals requests a day against 50 for the forecast.
- Every GPS user gets a unique key (rounded to 4 decimals), so each one triggers a fresh 783-call archive request.

**Fix, in this order.**
- (a) Show the forecast without waiting for normals, live and ims. Either merge them in when they arrive, or give them a grace of about 1 s. Effort S.
- (b) Cache normals failures: about 6 h in the client, about 10 min in the Worker. Effort S.
- (c) Snap the normals coordinates to 0.1° (ERA5-Land's grid) and keep the reduced table (2.7 kB) in R2/KV. Better still, ship a precomputed static table for Israel built from `research/`. Effort M.

**Gain.** New-place first paint goes from about 10 s to about 1.6 s. The archive calls stop.

**Risk.** Low. Normals only feed the "unusual for the season" wording.

### 2. The scene animates when nobody can see it
**What.** The 30 fps `makeLoop` stops only on `visibilitychange`.

**Evidence.**
- Scrolled down, all three canvases are off-screen (bottom −110 px) and the main thread stays 76 % busy.
- With reduced motion it is 0 %.
- Most of the cost is `Commit` (2.8 s of every 4 s in the trace): full-screen bitmaps at dpr 2.75 (1032×2233 px) handed to the compositor every frame.

**Fix.**
- Add an IntersectionObserver on the scene host that calls `loop.stop()` and `loop.start()`.
- Cap the animated layers' backing store at dpr ≤ 2. The sky is soft.
- Consider 20 fps when only slow life is moving.

**Gain.** About zero CPU and GPU cost while the user reads the week or hours. That covers most of a session's dwell time. It is the biggest battery item on phones.

**Effort / risk.** S for the observer, M for the dpr cap (needs a pixel-test review).

### 3. 11 MB of Sentinel-2 data on first open of each place
**What.** `fetchNearLand` reads COG windows from `sentinel-cogs` (TCI, B03, B04, B08, B11, SCL). It runs on the default page, at the same time as the forecast, and again every 5 days (`NEAR_TTL_MS`).

**Evidence.**
- 18 ranged reads of 0.85–1.38 MB each, 11.5 MB in total.
- Plus about 24 GIBS tile probes that 404 (12-16, 12-14, 12-11) before an older date answers.

**Fix.**
- Compute the 100×100 near-land grid in the Worker (or offline for named places) and serve about 20–40 kB from R2. Cache it per 0.01° cell.
- Remember GIBS' latest available date for the session instead of probing.
- At least: skip it when `saveData` is on or the connection is 2g/3g.

**Gain.** About 11 MB less per new place on cellular, and less contention with the forecast.

**Effort / risk.** M–L. Low risk to the numbers; the scene's land colours need a check.

### 4. The scene's CPU cost has regressed since 20 Nov and is not documented
See the table above: modelCold is ×6–10, scrub.model p95 ×3. The land's first canopy paints at **11 s** (×4). `perf.md`'s last entry is from 20 Nov, before the 8 Dec paint upgrade.

**Fix.**
- Bisect with `test:perf --place=shadmot-mehola`.
- Update `perf.md`.
- Consider gating `test:perf` in CI.

**Effort.** M.

### 5. Bundle splitting
- **CanvasScene carries the whole painter (`scene/paint` 358 kB min, about 150 kB gz).** On the main thread it is needed only for `?paint=main` or browsers without a worker or OffscreenCanvas. `layerCache.ts` imports `painterOf` and `HAND` statically. Make `painters` a dynamic import on the main-thread path. That brings CanvasScene from about 807 to about 450 kB and saves about 140 kB gz plus parse time on the path to the scene. Effort M.
- **The main chunk holds scene-only data code** (src/data/land 45, landmarks 26, city 20, terrain 11, ui/overhead 23 kB). The OverheadPage UI is imported eagerly in `App.tsx`. Lazy-load the overhead page, and keep only the fetch kick-off in the main chunk. Gain: about 100 kB min off the boot parse, which at ×4 is about 0.6–1 s of the boot long task.
- **The CanvasScene import starts only after the forecast resolves.** It fetched at 1.1 s in the normal cold run and at 10 s when normals blocked. Start `import('./scene/react/CanvasScene')` at boot. Gain: 0.3–0.5 s earlier scene on a cold network. Effort S.
- **Three paint workers** each load the 394 kB worker script. Fine from the SW cache, but each parses and holds the code: about +20 MB. Check whether two would do on low-memory devices (`navigator.deviceMemory`).
- **The compile-hint plugin** prepends a line after the source map is made. The CanvasScene `.map` is off by one line (it attributed 682 of 740 kB to "?"). Debugging only. Fix: add `;` on the same line, or adjust the map. Effort S.
- **Fonts.** Nothing is preloaded: the Hebrew woff2 files start at 1.35 s, after the JS runs. Add `<link rel=preload>` for `assistant-hebrew-400` and `frank-ruhl-libre-hebrew-500` (about 11 kB) to avoid the late swap. The precache includes three latin-ext woff2 files (about 21 kB) that unicode-range never asks for. Exclude them.

### 6. Polling while hidden, and fetches without timeouts
- `useGround` and `useRainOutlook` poll every 5 min with no `document.hidden` check. A background desktop tab keeps fetching RainViewer (index plus 3–4 tiles) and `/v1/ground`.
- `useRainOutlook` has no busy guard. Its RainViewer fetches (index, tiles, coverage) carry only the unmount signal, with **no timeout**, so a hung host stacks a run every 5 min.
- The older frame (newest − 30 min) is fetched again each cycle. Keep the decoded grid by path; that saves 1 of 3 tiles.

**Fix.** Add the hidden check, a busy flag, and `AbortSignal.timeout(8000)`. Effort S.

**Requests per open.** The forecast bundle is 5–6 requests. Every 5 min: ground, rainfall, sky-now and RainViewer (5) come to about 8. So about 29 requests per 15 min while visible. Acceptable once hidden tabs stop polling.

### 7. Open-Meteo quota exposure (free tier: 600/min, 5,000/h, 10,000/day, per IP)
**Forecast request.** 48 variables over 8 days counts about 4.8 calls. If the two models count double (the pricing page does not say), about 9.6. One continuously watched place is 96 refreshes a day, so about 460–920 a day.

**Cron.**
- live: 84 locations every 3 h, about 670–720 a day.
- Forecast log: 185 points × 10 variables × 4 runs, about 740 a day (more if models count).
- land-weather: 60 past days, about 4.4 per call, per place every 6 h.

**Key spread.** GPS places use full-precision coordinates, rounded only to 4 decimals (11 m). So each GPS user is a separate cache key, upstream call and R2 backup object.

**Fix.**
- Snap GPS places to the reverse-geocoded locality's coordinates, or to 0.01°. Keep elevation: Open-Meteo downscales by elevation, so pass `elevation=` from the terrain panorama if you snap.
- Do item 1.
- A paid API key (also needed for the commercial / store release the README mentions) removes the shared-IP problem. Workers' egress IPs are shared with other tenants.

**Effort.** S–M.

### 8. Cron budget (Free plan: 50 subrequests per invocation; Cloudflare's docs count R2, KV and Cache API calls too)
**Hourly run, fetches alone: 45–46.**
- IMS forecast: 2
- IMS live: 9
- Open-Meteo: 1 every 3 h
- RainViewer: 1 + 18
- IMS radar: 1 + 14

**Bindings on top.** About 18 + 26 R2 `head`, 33 R2 `put`, and 2–3 KV puts. Logs show every run succeeding (24/24: "18 stored", "14 stored, 12 kept", "80 stations"). So binding calls do not appear to be enforced at 50 today. That is undocumented and could change.

**Fix.**
- Stop re-`head`ing frames already archived. Keep a "last archived stamp" in the run, KV or an R2 marker. That saves 12+ heads per run.
- Move the radar archive into its own invocation (a self-fetch to a protected internal route gets a fresh budget).

**Gain.** Headroom for new sources. Today only 4 fetches are left.

**Note.** "80 stations" of 84 are reporting in every live run.

### 9. Storage growth
- **KV writes a day.** ims 24 + live 24 + forecasts 8 + log 4 + comets 1, about 61, plus feedback (≤100) and votes. Under 20 % of the 1,000 limit. OK.
- **R2.** The radar archive grows about 1 GB a month with no lifecycle rule, so the free 10 GB fills around Oct 2027. Class A ops are about 33 a run (about 24k a month), fine.
- **Backups.** Unbounded per GPS key (about 100 kB each).

**Fix.** An R2 lifecycle rule (for example, delete `radar/` and `imsradar/` after 13 months, once copied to the research store) and coordinate snapping (item 7). Effort S.

### 10. Robustness, what already holds and what is missing
**Good.**
- The forecast chain: Cache API → R2 (48 h) → MET Norway.
- The localStorage forecast and horizon.
- Stale-while-revalidate in the client.

**Missing.**
- Auxiliary sources gate the forecast (item 1).
- Normals have no backup and no negative cache.
- RainViewer fetches have no timeout (item 6).
- `/v1/sky-now` and `/v1/rainfall` took 4.4 s on a cold miss. They do not block the numbers, but `sky-now` decodes EUMETView in the Worker, and the 10 ms Free CPU limit is close for PNG decoding.
- GIBS date probing (item 3).
- **Fetch failures are not logged** client-side. The feedback context has "forecast source and freshness" but nothing about the auxiliary feeds.

## Quick wins (S effort, in order)
1. Stop gating the forecast on normals, live and ims.
2. Negative-cache normals.
3. IntersectionObserver pause for the scene loop.
4. Hidden check, busy flag and timeouts in `useGround` and `useRainOutlook`.
5. Start the CanvasScene import at boot.
6. Preload the two Hebrew fonts; drop latin-ext from the precache.
7. Skip archive `head`s for frames already stored.
8. R2 lifecycle rule.
