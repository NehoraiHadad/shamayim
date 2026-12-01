# The feedback form's ladybird

A seven-spot ladybird on a grass blade at the top of the feedback form (`src/ui/feedback/LadybugStrip.tsx`), drawn in
code with [anidoodle](https://github.com/alexgreensh/anidoodle) 0.10.1 in its ink and line-wash hand (the `wren` plate):
washes first, pigment pooled at the bottom of every shape, then a flexible nib.

## Brief

- **Idea:** telling someone what went wrong is easier when a small, real creature listens.
- **Kind:** an interactive web piece, 480 × 150 sheet px, silent.
- **Character:** *Coccinella septempunctata* from the side, facing left. Anatomy in the header of `ladybugArt.ts`.
- **Behaviour** (`ladybug.ts`):
  - untouched, she wanders a little along the blade (loop of 480 ticks at 60 Hz);
  - writing in the text or contact field, she walks toward the caret and turns her head to it, and her antennae flick on
    every keystroke;
  - state `idea`: the sun comes out;
  - `busy` (sending): she lifts her elytra;
  - `success`: she flies off, out of the frame, and comes back to land;
  - `error`: she plays dead (legs and antennae in) until the page sets another state.
  - Reduced motion: no walking and no flight, the sun fades in.
- **Privacy:** the engine logs only the length and caret position of the fields marked `data-anidoodle`, never their text.

The look still was approved on 1 Dec 2026 (`ladybugLook.ts`: rest, idea, flying, playing dead).

## Measured

Headless Chromium, software canvas, emitted page:

- the replay gate passes 22/22;
- frame time is 0.5 ms p95 at DPR 2;
- at sheet scale 2.25: about 2.4 s to bake, 5.1 MB of sprites, 16 KB gzip for the module;
- the app caps the scale at 2.5.

In the app's own dialog the drawing appeared 3.4 s after the form opened. That figure is from the headless harness, not
a real phone. The form is usable while it bakes.

## Rebuild

The generated module is `src/ui/feedback/ladybug/ladybug.mjs`; do not edit it. To change the drawing:

```bash
# a working copy of the anidoodle 0.10.1 engine (from the plugin, or the repository's skills/anidoodle/engine)
cp art/ladybug/{ladybug,ladybugArt,ladybugLook}.ts <engine>/src/canvas-core/
cp art/ladybug/ladybug.html art/ladybug/ladybug.choreo.mjs <engine>/pages/
cd <engine> && npm install
node tools/still.mjs ladybugLook --frames 0,1,2,3 --scale 3 --sheet out/look.jpg      # the four poses
node tools/emit-interactive.mjs ladybug --page pages/ladybug.html --out out/ladybug.html
node tools/replay.mjs out/ladybug.html                                                # must PASS
node tools/record-interactive.mjs out/ladybug.html pages/ladybug.choreo.mjs --out out/ladybug.mp4 --size 420x620 --dpr 2
```

Then copy `out/ladybug.mjs` over `src/ui/feedback/ladybug/ladybug.mjs`, keeping its three-line licence header.

## Licence

The engine code bundled into the module is anidoodle's, under the Apache License 2.0: see `LICENSE-anidoodle` and
`NOTICE-anidoodle`. None of the sound pack's material is used. The drawing in this folder is this project's own.
