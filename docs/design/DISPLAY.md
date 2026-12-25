# The display page (`/display`)

The place alone, full screen: for a wall tablet, a television, a computer's second screen, or a frame in another site.

## How it draws the same picture

No image is sent. The display loads the same scene code and the same data as the app, and paints on the device that shows it.

- `src/useSkyNow.ts` turns a place into everything the screen knows (forecast corrected by radar, gauges and satellite; light;
  the scene's world input). `App.tsx` and `display/Display.tsx` both read it, so they cannot tell different stories.
- `display/stage.ts` lays a small stage (480 px tall, at least 360 px wide) and enlarges it to the frame. The scene's proportions are
  real angles, so it is enlarged whole, never stretched; a wider frame sees more land to the sides. The canvas is painted at the
  screen's own pixels (up to 2560 × 1440), so it stays sharp.
- Server load is the app's: the Worker's shared, cached answers. Nothing is rendered on the server.

## The link

`display?name=…&lat=…&lon=…&tz=…` carries the place, so it opens the same on another device. `placeLink.ts` checks every field and gives
the place an id of its own (`link:lat,lon`), so a made-up link cannot write over a real place's cache. A GPS place is shared to 0.01°
only. Without a place in the link, the display shows the device's saved place.

In another site: `<iframe src="https://<app>/display?…" allow="fullscreen; screen-wake-lock"></iframe>`.

## Staying on for days

- The clock ticks each minute; data refreshes on the app's schedule, and the words say so when it is old or offline.
- The screen is kept awake where the browser allows (`useWakeLock.ts`).
- A new app version reloads the page only out of full screen (a reload would drop it out of full screen with nobody there).
  A display left in full screen keeps its version until it is left or reopened; an installed app or a kiosk browser updates itself.

## Credits

The IMS credit with both disclaimers and the forecast's source are always visible, with a link to the app's full list.

## Not here

A phone's home-screen widget cannot run this page: it needs a native app, or a still image drawn by a server.
