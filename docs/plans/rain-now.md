# Plan: rain now is what is falling now

Owner, 2 Dec 2026: the display should show the weather that is happening *now*, not only what the models said.
Rain is the main case; the same rule applies to drizzle, showers, snow, thunder, fog and dust. The owner also asked
how rain chances (50 %, 60 % …) and rain amounts affect what is shown.

This plan was reviewed by a second model before writing (consult, 2 Dec). Each task is sized for one subagent. Every
task ends with its acceptance check. Keep to one critique and one fix round on anything visual.

> **7 Dec 2026:** a false "יורד עכשיו גשם קל" at Shadmot Mehola led to one decision for rain now: radar decoded to
> dBZ, moved on to now, and weighed by humidity and the nearest gauge (R3 done as `/v1/ground`). See
> [rain-now-evidence.md](rain-now-evidence.md).

## Why: the case that started it

Jerusalem, 2 Dec 2026. These are 10-minute IMS gauge readings at JERUSALEM CENTRE (station 23), with Givat Ram and
Ma'ale Adumim showing the same pattern. They are set against the forecast rows the app received.

| Local hour | Gauge | ICON | ECMWF (probability) |
|---|---|---|---|
| 07–08 | ≈4 mm | 0 | 0.73 mm (86 %) |
| 08–09 | **≈21 mm**, 8.3 mm in the 10 minutes to 08:20 | 0.7 | 0.27 (92 %) |
| 09–10 | ≈1.5 mm | 0.8 | 0.27 (94 %) |
| rest of the day | showers on and off | 0.1–0.6 each hour | 0.2–1 mm each hour at 96–100 % |

The models spread a showery day into "light rain every hour". The app followed them: drizzle during a downpour, and
drizzle when it was dry.

## How it works today

- **Scene.**
  - It draws rain only under a blended rain code (`src/world/airParts.ts:56-77`). The amount is the blended mm/h.
  - A wet code with under 0.1 mm/h is drawn as 0.2 mm/h. Shaft opacity is already full at 0.2 mm/h
    (`src/scene/model/shafts.ts:20`), so drizzle looks like rain.
  - The chance of rain never reaches the scene.
- **Hero, theme and the strip's "now" icon** read `f.current`. That is the provider's 15-minute model value
  (`mapCurrent.ts:34`), which skips the blend's checks (`blend.ts:46-52,71-76`).
- **The chance of rain appears as three different numbers:**
  - the sentence uses the raw window maximum (`text/facts.ts:30`, `hazard.ts:31-33`);
  - the strip uses the calibrated hourly chance at 20 % or more (`ui/hourly/timeline.ts:58-66`);
  - the radar row uses the calibrated chance at 30 % or more.
  - The raw maximum for windows is deliberate (`domain/correction/rain.ts:7-9`). Keep it.
- **Radar (RainViewer) can only *remove* rain** (`domain/observedRain.ts:98-115`, wired at `App.tsx:90`).
  - When it sees rain, only the entry row "יורד עכשיו גשם…" says so.
  - `data/world/rainView.ts` (`rainColumns`, `rainMark`) is built but never called.
- **`/v1/live`** reads only TD from IMS (`worker/src/live.ts:63-71`). The `Rain` channel in the same answer is
  thrown away.

## Principles

1. **"Now" is observed where an observation exists.** It is yes or no plus a strength. Future hours are forecast.
2. **The chance of rain is never drawn as patchy rain.** It appears as a number in the strip and as words in the
   sentence. The scene draws rain only when rain is observed now, or under a wet code for later hours.
3. **Radar never gives millimetres.** Its bands map to nominal rates and to words.
4. **A false rain alarm is worse than a missed shower:** people look out of the window. A weak echo alone adds
   nothing.
5. **Score before trusting.** Every threshold here is a first guess until the log in R0 scores it.

## Tasks

### R0: radar-at-gauges log (data repo; start the same day as R1)

- An hourly job in `shamayim-data` (not a Worker cron) samples the last 2 h of RainViewer frames at the pixels of
  the IMS gauge stations. The frames come from its index.
- It stores them next to the 10-minute gauges as `radar_log/<YYYY-MM>.csv`.
- Credit RainViewer if anything new is shown. It is already credited (`src/ui/credits.ts`).
- 2 Dec 2026: GitHub Actions in the data repo is blocked by billing, so the Worker's hourly cron archives the frames'
  tiles in R2 (`worker/src/radarArchive.ts`) and `shamayim-data/scripts/radar_from_r2.py` samples them offline.

Accept: after the 2–7 Dec storm, a table of hit and false-alarm rates per band and per station.

### R1: radar adds rain now (app; the first deliverable)

- **Where:** in `withObservedRain` (`src/domain/observedRain.ts`), so that hero, theme, strip slot, sentence and
  scene all follow one rewritten `Forecast`.
- **When rain is added:**
  - A fresh frame (≤ 20 min) shows band ≥ 2 over the place.
  - Or it shows band 1 and either the model is also wet or two frames agree.
  - Then "now" gets a rain code and a nominal rate: band 1 ≈ 0.5 mm/h (קל), band 2 ≈ 3 (גשם), band 3 ≈ 10 (חזק).
  - It fades to the model by +60 min, the same fade as the veto.
- **What goes with it:**
  - Observed rain forces a cloud deck overhead, at least the drizzle deck. The satellite cloud correction must not
    then thin it away, because the scene paints rain from cloud cells.
  - Near 0 °C (station TD from `/v1/live`), the observed code is snow.
- **Other cases:**
  - Stale or uncovered radar: the model, unchanged.
  - Radar dry against a wet model: the existing veto.
- **Labelling:** the sentence says it is observed, for example "יורד עכשיו גשם (מכ״ם)". Wording is checked with the
  owner.
- **Tests:** use `syntheticRain.ts` (`?rain=here`) for unit and replay tests.

Accept:
- A replay of 2 Dec 08:20 with a synthetic band 3: hero, strip slot and scene all show heavy rain.
- At 09:40 with no echo: all dry.
- Stale radar leaves the model untouched.
- A band-1 echo with a dry model and a single frame adds nothing.

### R2: words and consistency (app; small)

- Run `supportedCode` and the ≥ 40 % rule on `current.weather_code` too (`mapCurrent.ts`).
- Name two quantities and never show both for the same moment:
  - **chance this hour:** calibrated, shown in the strip;
  - **chance in the window:** the raw maximum, used by the sentence.
  - Score the 30 / 55 window thresholds against `ims_hourly.parquet` (rain-hour hits). Change them only if a
    held-out year improves.
- Showers: in the parquet, find the share of gauge-wet hours inside "long low-rate wet stretches at high chance".
  - If that share is low, call such a day "ממטרים לסירוגין, לעיתים חזקים" and quote the day's total, not hourly mm.

Accept:
- No screen shows two different chances for the same hour.
- The thresholds are kept or changed with a scored table in `research/verification/results/`.

### R3: gauge rain in `/v1/live` (Worker; small)

- `parseRegionLatest` keeps `Rain`.
- `/v1/live` answers the nearest gauge's rain over the last hour.
  - Fetch on request, with a 10-minute Worker cache.
  - Do not add a cron: the free plan allows 5, and 3 are already used.
- The app uses it only for words and wet ground:
  - "ירדו 21 מ״מ בשעה האחרונה";
  - "ירד גשם בשעה האחרונה" when the radar is dry;
  - never to draw rain now.

Accept: Worker tests with an IMS fixture holding Rain, and the app's text test for the last-hour sentence.

### R4: after the log is scored (from about 8 Dec)

The band rule was tuned on 2–7 Dec (`rain-now-evidence.md`). What follows is in `rain-now-next.md` (R5–R11).


- Tune R1's band rule from R0's table.
- Then decide whether to:
  - widen the drizzle look (shaft opacity ramp 0–1 mm/h instead of 0–0.2);
  - ~~wire `rainColumns` curtains where echoes are~~ (dropped, see below);
  - add intermittent rain for future showery hours.
- These are separate paint tasks, each with one critique round.

### Tried and dropped: rain veils over the land (2 Dec 2026)

Two prototypes were built and shown to the owner as stills: grey veils from the radar over the land, first with softer near
drops when it rains here, then only for rain elsewhere in view, hanging from drawn cloud. The owner's verdict was that the
first made rain on the place feel disconnected, and that the veils do not look good. Both were removed. Do not reopen this
without a new idea from the owner. The near drops when it rains here stay as they are.

## Other weather types

- **Snow:** comes with R1 (radar echo plus station temperature).
- **Thunder:** radar strength is not lightning. Keep the model's code and CAPE wording until there is a lightning
  feed.
- **Fog and dust:** they need visibility or PM10 observations, which the current feeds do not give. Deferred.

## Not in scope

- IMS radar: it has no documented API. The next steps (archive it, decode it, score it against RainViewer) are R7–R10
  in `rain-now-next.md`.
- Paid sources.
