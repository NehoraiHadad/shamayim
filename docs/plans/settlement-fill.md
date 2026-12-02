# Plan: under-mapped settlements read as the places they are

Owner, 2 Dec 2026: Shlomit, a young community in the western Negev, shows only a few lone houses. That is not
what the place looks like. The rule should cover every settlement with little building data, not only Shlomit.

A second model reviewed this plan before it was written (consult, 2 Dec 2026). Each task is sized for one subagent.

## Why: the case

Shlomit is at 31.1685, 34.3036 and is served by tile `public/data/village/il/311_343.json`.

- **Footprints:** its group holds 134, 89 % of them from OSM, covering about 510×410 m.
- **Residential area:** its one OSM `landuse=residential` polygon is 60.8 ha, about 1.05×0.8 km. The group covers
  about half of it. A typical density of 6–8 houses/ha would suggest roughly 350–500 houses. That figure is an
  estimate and does not account for plots that are planned but not yet built.
- **Drawn result:** about 20 small grey houses in a 110 px cluster on a land band about 15 px tall, with empty
  desert around them.
- **Why only 20 houses are drawn:**
  - A 0.51 km extent gets 0.28 of the width (`room.ts:2,10`).
  - The cap of one ellipse cover (`world/village/count.ts:10`), at the land band's depth, allows only 20–32.
- **Extent matters more than the count:** at the real extent of about 0.9 km, the cap allows about 85 houses with no
  change to the drawing.

## How it works today

- **Footprints** come from the Overture Maps buildings release pinned in `scripts/village/source.json` (OSM plus
  Microsoft ML).
  - Groups: `scripts/village/groups.py` seeds from the 5 nearest footprints within 250 m and links them at about 60 m.
  - The kept-group rule is in `scripts/village/rule.ts:10-18`.
- **Source choice:** a footprint group wins if one exists (`src/data/village/settlementOf.ts:23`).
  - Otherwise the app uses ESA WorldCover 2021 cells (`cellSource.ts`), which is too old for young communities.
- **No comparison:** nothing compares the group with the residential area or the population.
- **Fill already exists, but only for towns:** cells of `landuse=residential` without buildings are already filled in
  the city raster (`scripts/city/raster.ts:48-57`), not in villages.

## Principles

1. **Use what is there before inventing anything.** Half of Shlomit may already be in Overture, cut off from the group
   by a road or a gap wider than 60 m.
2. **Fill honestly.** Add houses only near mapped residential streets, never across a whole planned polygon, and at
   most half the typical density. Keep a record of what was synthesised.
3. **The drawing stays as it is** unless the stills after the data fix still look thin. Do not change `SMALL_SHARE`:
   it moves all 673 groups.
4. **No new source without a footer credit** (`src/ui/credits.ts`). Take land use from the same pinned Overture release
   (land-use theme) rather than Overpass. Overpass is unreliable from the build environment; only the maps.mail.ru
   mirror answered.

## Tasks

### S0: audit (offline, no app change)

- For every place in `public/data/city/bounds.json`, record:
  - the footprints in its group;
  - footprints inside its residential polygon that are not linked to the group;
  - the polygon's hectares;
  - the length of residential streets inside the polygon;
  - the group's verdict, including places with no group, groups dropped as "few" or "machine", and bare places.
- Output `research/village/audit.md` with the table and the 30 worst places.
- Check first that the Overture land-use theme covers `landuse=residential`. Use Overpass only if it does not.

Accept:
- Shlomit's gap is explained as unlinked footprints, unmapped houses, or both.
- We know how many places are affected.

### S1: merge groups that share one residential polygon

- In `groups.py`, join groups and loose footprints that lie inside the same residential polygon, still within the
  2 km rule.

Accept:
- If the footprints exist, Shlomit's extent is at least 0.8 km.
- No group changes its verdict to "wide" unexpectedly.
- Places with complete OSM data are byte-identical.

### S2: gated fill

- Only for places that S0 or S1 still show below half the typical density:
  - add houses on a jittered grid of about 30–35 m;
  - only within about 50 m of a mapped `highway=residential` street inside the polygon;
  - only more than about 40 m from any real footprint;
  - only up to half the typical density.
- The added houses are ordinary unrowed houses in the tile.
- Record the count in the build record and in the tile's `source` string.
- Count synthetic houses separately, so the 50 % OSM-share rule and `source.json` `expected` are not diluted.
- Update `committed.test.ts`.

Accept:
- Shlomit draws at least 60 houses.
- An unbuilt planned neighbourhood found by the audit gets none.
- Kibbutzim with complete OSM data are byte-identical.

### S3: optional, only if S1 and S2 stills still look thin

- Let rows overlap: cap × 1.5 in `count.ts`. One still per place, one critique round.

## Verification

- One before/after still each for:
  - Shlomit;
  - Shadmot Mehola;
  - one kibbutz;
  - one moshav.
- Use `node e2e/scene.app.mjs`. Custom coordinates need a small extension of `e2e/appPage.mjs`; one was used in
  the investigation.
- One critique round, then stop.

## Leftovers, not phases

- In the still, grey houses on grey-brown desert add to the "lone houses" look. Note it; do not tune it here.
- The fill must be redone at each re-pin of the Overture release, since releases are kept 60 days (`fetch.py:43`).
- CBS locality population would cap the fill better, but it is a new source that needs a credit. Use it only if the
  street gate is not enough.
