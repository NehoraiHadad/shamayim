# Plan: important landmarks are recognisable and in proportion

## Owner's rules (2 Dec 2026)

- **Prefer Jewish and Israeli elements, not Christian or Muslim ones.** "We live in the State of Israel. Other
  elements being here does not make them the main thing that must be shown."
- **Integrate important sites properly.** A site must never become a building raised out of proportion, but it must
  be recognisable.
  - The Western Wall is barely visible in Jerusalem.
  - The Chords Bridge is shown but hardly recognised; give it a little emphasis.
- **Earlier decision (17 Nov 2026):** mosques and minarets are hidden, and the Wall is drawn without the Dome of the
  Rock.

A second model reviewed this plan before it was written (2 Dec). Each task is sized for one subagent. Keep to one
critique round and one fix round per glyph.

## What the stills show

Stills were taken from Jerusalem centre, from 31.78/35.217, from Talpiot and from the Old City.

- **The Wall is always selected:** it is a curated icon (`src/data/landmarks/curated.ts`). The problem is how it is
  painted:
  - its box is fixed at 18×9 px (`scene/paint/shared/town/glyphSpecs.ts:41`), lower than the 10–25 px blocks
    around it;
  - its fill is pale grey (`icons/westernWall.ts:21`);
  - vertical joints form a window grid, so it reads as a glazed office block or a car park.
- **Where the Wall is hidden or missing:**
  - From Talpiot, the blocks hide it.
  - From the Old City it is absent, because the viewer stands on it.
- **The Chords Bridge is drawn about 26 px tall but is not recognisable:**
  - the pylon uses `t.stone`, the same as every block (`icons/chordsBridge.ts`);
  - the stays are 0.22 px lines, which vanish.
- **Ranking:**
  - The Tower of David is a `castle` with fame 1, so it is not famous. The Monastery of the Cross, a castle with
    fame 2, is drawn instead.
  - A church (25 m by default) and a synagogue (9 m) score almost the same (`rank.ts:4-8`). Jerusalem has 9 fame-2
    churches within 2 km.
- **Labels:** the scene paints no text labels (there is no `fillText` in `src`). Names go only to the spoken
  description (`scene/react/sceneLabel.ts`).

## Principles

1. **Recognisable through shape, colour and light, not height.** A national icon is never taller than about 3× its
   true angular height. Beyond that it is dropped: no Wall seen from Tel Aviv.
2. **No painted labels.** Hebrew at 5–6 px is unreadable. The name goes into `sceneLabel`.
3. **The national list is curated by coordinates** in `curated.ts`, not keyed by Wikidata. The tiles carry no
   Wikidata, and most national sites are not in the tiles at all. This also needs no new source credit.
4. **Jewish and Israeli sites first, in one policy module.** Curated icons are exempt from the religion rules. The Báb
   shrine is Haifa's sign and the owner kept it; it gets a test.
5. **Clutter:** curated marks take at most 3 of a place's 4 landmark slots (`placeMarks.ts:80`,
   `PORTRAIT_LANDMARKS`). Each one pushes out a generic mark; it never adds to the count.

## Tasks

### L1: paint the Wall so it reads as the Wall (highest value)

- Warm lit Jerusalem stone (`stoneLit`), with 3–4 horizontal courses and no vertical joints.
- A darker plaza strip at its foot, and a small flagpole with a blue-white flag (the cue that survives at 2 px).
- Box about 18×13 px, no taller than the church glyph (15.5).
- ~~Seat it on the near edge of its cluster~~ (owner, 2 Dec 2026: pasted in front, it does not blend in). It stands
  at its true depth; the blocks in front of it within its span give way, cut to its foot or dropped, as the Western
  Wall Plaza is open ground (`world/place.ts` `openedAround`, `curated.ts` `OPENS_AROUND`, the same for the bridge
  and the citadel). Marks paint back to front by base (`town/marks.ts:57`).
- From the Old City viewpoint, an own-place rule offers the icon even at about 0 km.

Accept:
- In stills from Jerusalem centre, Talpiot and the Old City at 2×, a viewer who does not know the scene names the
  Wall.
- Tel Aviv and Haifa are pixel-identical to before.

### L2: make the Chords Bridge read as itself (paint only)

- A white pylon, in a dedicated white tone.
- The stays as a translucent filled fan (one polygon) plus 3–4 lines at least 0.5 px wide.
- Height unchanged. Check that it is not seated behind a high-rise.

Accept: in the Jerusalem still the bridge is recognisable at 2×, and its height is unchanged.

### L3: ranking — Jewish and Israeli sites first

- A policy module next to `neighbourPolicy.ts`, `heritageBonus(mark)`:
  - synagogue and Jewish heritage: +2;
  - national curated icons: +2;
  - church: −3, with at most one church per frame.
- At build time, `historic=castle` with `religion=christian` or `amenity=monastery` is classified as a church
  (`overpass.ts` classify), so monasteries stop competing as castles.
- Add the Tower of David as a curated entry with a generic kind:
  - allow `icon()` in `curated.ts` to take a kind other than `custom`;
  - add `replaces` for its OSM twin.
- Check that "קבר דוד" and yeshivot rising under the bonus do not crowd the 4 slots.

Accept:
- Jerusalem centre shows the Wall and the Tower of David, with no monastery ahead of them and at most one church.
- Haifa still shows the Báb.
- `landmarkPolicy.test.ts` and `worshipAssertions.ts` are updated.

### L4: optional, one icon at a time

- Candidates: the Hurva dome (the most far-readable Jewish sign of the Old City), the Montefiore windmill, the
  Knesset, the Shrine of the Book.
- Skip Masada, which is terrain rather than a glyph, and Yad Vashem, which is low and has no silhouette.
- One critique round and one fix round each.

## Owner decisions (2 Dec 2026)

1. **The Tower of David's silhouette:** the citadel with crenellations only, without the spire (an Ottoman minaret).
2. **Arab, Druze and Christian towns' own view** (Nazareth, Mi'ilya, Daliyat al-Karmel): the demotion applies only to
   the contest between landmarks. In Arab towns and the like, the place's own mosque may be shown: a place keeps its
   own single most important building, a mosque included. The mosque veto (`neighbourPolicy.ts:31-33`) stays for
   neighbours and for Jewish places.
