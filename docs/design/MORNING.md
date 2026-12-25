# The morning summary

One notification a day, at the hour the user picks (06:00–08:00): the day's range, the app's own sentences and what to wear.
Signed up for from the footer. Built 25 Dec 2026.

**How it works.** `worker/src/morning.ts` is a Durable Object that keeps each device's push address, hour and time zone. Its
alarm wakes it at the next hour due and sends an **empty** push. The device's service worker (`src/morning/pushWorker.ts`,
built to `push-worker.js` and imported by `sw.js`) then reads the forecast with the app's own code and words the note
(`summary.ts`). So the note cannot disagree with the app, and the server keeps no place.

**Limits.** Free plan: 45 pushes an alarm run, more devices take more runs; 5,000 devices at most. A push not delivered within
2 hours is dropped, and a run over 2 hours late sends nothing. An address that is gone is deleted at once, one refused five
mornings in a row too. A forecast copy over 18 hours old is not worded: the note says the forecast did not load.

**iPhone and iPad** give notifications only to an app on the home screen, so the dialog explains how to add it.

**Keys.** The VAPID pair is made by the object on first use and kept in its storage. No secret to set.

**Going back.** A deploy that added the class cannot be rolled back from the dashboard: revert the commit and deploy, keeping
the `[[migrations]]` entry and the class in the Worker.

**Not built.** Rain alerts: they wait until the rain fixes are seen to work on real rain days (docs/audits/README.md).
