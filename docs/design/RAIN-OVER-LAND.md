# Rain over the land (design note, prototype)

Owner, 2 Dec 2026, thinking aloud: today rain is mostly drops stuck to the screen; perhaps it should be seen falling
over the town and the landscape. Not decided. This note explores it; the prototype is behind `?rainLook=b|c` (dev only),
the default look is unchanged. Stills: `node e2e/rainLook.stills.mjs <dir>`.

## How rain reads from the ground

1. **Streaks are a near thing.** Drops are seen only within some tens of metres, and only against something dark
   (a wall, a hillside), hardly against the bright sky. They mean one thing: it rains *on me*.
2. **Distant rain is a veil, not drops.** A grey curtain hanging from a cloud base, soft at its sides, slightly
   leaning with the wind, a little darker than the low sky. It stands over a particular ridge or quarter of town.
3. **Land behind rain loses contrast; land in front of it does not.** This is what places the rain in depth: the far
   ridge fades to the veil's grey while the nearer slope stays crisp. In heavy rain on the place itself the far
   ridges nearly vanish and the town goes pale.
4. **The ground answers.** Wet stone and roofs are darker and richer, flats send back the sky in short level glints,
   and in heavy rain a pale spray lies along the ground at the near edge.

## Layers and their data

| Layer | Shown when | Strength from |
|---|---|---|
| Near streaks (over land, faint over sky) | radar has rain over the place (`Forecast.radarRain`, grid centre) | band → count, alpha |
| Veils from the cloud base | radar echoes along that direction (`RadarOutlook.grid`) | sum of band extinction along the ray |
| Fading of each land plane | echoes between the eye and that plane | the same sum, cut at the plane's distance |
| Wet ground, sheen | rain here now or in the last hours (`world.ground.wet`, exists) | rate, later the gauge (R3) |
| Splash haze at the near edge | band 2–3 over the place | band |

"Here" and "there" then look different by construction: here = streaks + wet ground + pale town + lost ridges;
there = dry, crisp foreground and a veil over the direction where it really rains. Without a fresh radar picture
(stale, uncovered, or a picked future hour) the scene falls back to today's look: cloud-field shafts and streaks.

## Variants prototyped

- **A, today.** Streaks over the whole column under raining banks; shafts under the cloud field's own raining cells
  (seeded, not where the radar has rain). With rain only nearby and a dry "now", nothing is drawn.
- **B, veils from radar.** The radar grid is walked along each direction of the view; echoes become an optical depth
  (bands ≈ 40, 12 and 5 km visibility). The sky gets the whole depth as a veil; each land plane gets the depth in
  front of it (`source-atop`, capped so the near ground and town stay readable). Near streaks are kept only with rain
  over the place, at 0.75 over land and 0.3 over sky. Cloud-field shafts are dropped while a radar grid is present.
- **C, B + ground.** A pale splash band at the near edge when it rains here. Wet darkening and sheen already follow
  the rate, so C adds little beyond B.

## Recommendation

**B**, as R4's "curtains where echoes are", after R0's log has scored the bands. It answers the owner's question
directly: rain is seen over the land where it falls, and the streaks become the sign of "on me" only. Keep from today:
the streak tile and its slant, the curtain painter (reused as is), wet ground and sheen, the edge mark for rain out of
view. C's splash is not worth a layer yet.

## Open before building it properly

- Veils should hang from drawn cloud: a radar echo under a clear patch of the cloud field looks detached. The
  observed-sky map (sky-now §B) or a forced deck over echoes would fix it.
- One alpha per run of directions is coarse; a per-column raster would follow the echo's real shape and edge.
- Veils should drift with the radar's motion and fade with frame age; here they stand still.
- The drawn (woodblock) hand was not checked. Caps and extinctions were chosen by eye in one round.
