import { Gfx, rng, tube, type Medium, type P } from "./core";
import { blob, bounds, clamp, clipped, fillShape, mix, smooth } from "./gallery";

// LADYBIRD ON A GRASS BLADE · ink + line-wash (the wren plate's hand). The art for the Shamayim feedback form.
//
// The insect is a seven-spot ladybird, Coccinella septempunctata, seen from the side, facing left. Reference:
// the standard dorsal/lateral habitus (Majerus, "Ladybirds", Collins New Naturalist 2016, figs. of C. 7-punctata):
//   - the elytra a high red dome, glossy, three black spots on each elytron (one near the shoulder, one large
//     mid-disc, one towards the apex) and the shared scutellar spot at the front of the suture, half hidden;
//   - the pronotum black, narrower and lower, with a white patch at each front corner;
//   - the head small, black, tucked under the pronotum, a pale mark beside each eye; short clubbed antennae;
//   - six legs, short and black, mostly hidden under the dome: from the side the near three show, femur
//     out and down, tibia back to the tarsus on the leaf; the far three only as darker stubs.
//   - in flight the elytra lift and spread, and the long folded hind wings unfold from under them,
//     membranous, smoky amber, with a few dark veins; the body tilts up.
// Light from the upper left: the highlight on the dome is lifted paper, top front.
//
// Order of marks (line-wash): washes first and wet, pigment pooling to the bottom of every shape, then the pen.

export const W = 480, H = 150;
export const INK_M: Medium = { nib: 1.5, taper: 1, pressure: 1.75, retrace: false, wobble: 1.3, rough: 0.6 };
export const INK = "#16131f", PAPER = "#fbf8f0";
const RED = "#cc2f26", DEEP = "#8f1d1c", SAP = "#6f8f3e", SAP2 = "#4f7a5a", SKY = "#9fb7cf", CLOUD = "#a9b6c6", SUN = "#e7ae3c", AMBER = "#c9a46a";
export const SHEETS: [string, number][] = [["coldpress", 0.16], ["paper", 0.08]];

// ---------------------------------------------------------------- wet media and the pen (as in wren.ts)
export const wet = (g: Gfx, pts: P[], color: string, o: { alpha: number; seed: number; pool?: number; dx?: number; dy?: number }) => {
  const { alpha, seed, pool = 0.55, dx = 3, dy = 3 } = o, b = bounds(pts);
  g.group("paint", () => {
    g.wash(pts, color, { alpha, seed, dx, dy, shrink: 1.05, rim: true });
    clipped(g, pts, () => {
      const c = g.cur, gr = c.createLinearGradient(0, b.y0 + (b.y1 - b.y0) * 0.45, 0, b.y1 + 1);
      gr.addColorStop(0, color + "00");
      gr.addColorStop(0.75, color + Math.round(255 * alpha * pool * 0.6).toString(16).padStart(2, "0"));
      gr.addColorStop(1, color + Math.round(255 * clamp(alpha * pool * 1.3)).toString(16).padStart(2, "0"));
      c.fillStyle = gr; c.fillRect(b.x0 - 8, b.y0, b.x1 - b.x0 + 16, b.y1 - b.y0 + 8);
    });
  });
};
export const pen = (g: Gfx, pts: P[], w: number, seed: number, op = 0.95, wob = 0.8) =>
  g.pen(pts, { w, color: INK, seed, wobble: wob, boil: 0, taper: 1, opacity: op, retrace: false });
const at = (o: P, pts: P[]): P[] => pts.map(([x, y]) => [o[0] + x, o[1] + y]);
const rot = (pts: P[], c: P, deg: number): P[] => { const a = (deg * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a); return pts.map(([x, y]) => [c[0] + (x - c[0]) * co - (y - c[1]) * si, c[1] + (x - c[0]) * si + (y - c[1]) * co]); };

// ---------------------------------------------------------------- the place: sky, a cloud, the grass
/** The leaf the ladybird walks on: its top edge at x, in sheet coordinates. */
const BLADE: P[] = [[-12, 152], [90, 130], [200, 116], [300, 110], [390, 112], [460, 121], [496, 132]];
export const bladeY = (x: number) => { for (let i = 1; i < BLADE.length; i++) { const [x0, y0] = BLADE[i - 1], [x1, y1] = BLADE[i]; if (x <= x1) { const u = (x - x0) / (x1 - x0); return y0 + (y1 - y0) * u * u * (3 - 2 * u) - 3; } } return BLADE[BLADE.length - 1][1]; };

export const background = (g: Gfx) => {
  g.group("paint", () => {
    g.wash(blob(260, 34, 250, 52, 10, 0.32, 22, 0.05), SKY, { alpha: 0.15, seed: 10, dx: 0, dy: 4, shrink: 1 });
    g.wash(blob(330, 136, 200, 30, 11, 0.3, 16), "#d8c39a", { alpha: 0.2, seed: 11, dx: 0, dy: 3, shrink: 1 });
  });
  // one cumulus, left: a pale grey bead pulled down, the grey pooling under its flat base
  const cloud = smooth([[40, 70], [44, 54], [62, 44], [78, 46], [92, 30], [118, 24], [140, 34], [150, 46], [170, 48], [182, 62], [176, 72], [120, 75], [70, 75]], true, 5);
  wet(g, cloud, CLOUD, { alpha: 0.34, seed: 12, pool: 0.9, dy: 2 });
  g.group("plain", () => pen(g, smooth([[62, 50], [79, 50], [93, 35], [118, 29], [140, 38], [150, 50], [168, 52]], false, 5), 1.1, 13, 0.55, 1.2));
};

export const grass = (g: Gfx) => {
  const far = tube([[150, 160], [230, 128], [300, 104], [340, 84]], 3.2, 1, true);
  wet(g, far, mix(SAP2, SKY, 0.35), { alpha: 0.38, seed: 20, pool: 0.5 });
  const blade = tube(BLADE, 7, 2.2, true);
  wet(g, blade, SAP, { alpha: 0.62, seed: 21, pool: 0.75 });
  g.group("plain", () => {
    pen(g, BLADE.slice(0, 6).map(([x, y]) => [x, y - 4.5] as P), 1.4, 22, 0.85, 0.5);
    pen(g, BLADE.slice(1).map(([x, y]) => [x, y + 3.8] as P), 1.0, 23, 0.6, 0.6);
    pen(g, [[96, 129], [210, 115], [330, 109]], 0.6, 24, 0.45, 0.4); // the midrib
    pen(g, [[232, 128], [300, 104], [340, 84]], 0.9, 25, 0.55, 0.6);
  });
};

/** The sun for an idea: a warm wash, a loose pen ring, short rays. Centred on (cx, cy). */
export const sun = (g: Gfx, cx: number, cy: number) => {
  wet(g, blob(cx, cy, 15, 15, 30, 0.08, 14), SUN, { alpha: 0.72, seed: 30, pool: 0.5, dx: 1, dy: 1 });
  g.group("plain", () => {
    pen(g, smooth(blob(cx, cy, 15.5, 15.5, 31, 0.05, 10), false, 4).slice(2, 34), 1.2, 32, 0.8, 0.6);
    for (let i = 0; i < 9; i++) { const a = -0.2 + (i / 9) * Math.PI * 2, r0 = 21, r1 = 27 + (i % 2) * 3; pen(g, [[cx + Math.cos(a) * r0, cy + Math.sin(a) * r0], [cx + Math.cos(a) * r1, cy + Math.sin(a) * r1]], 1.3, 33 + i, 0.8, 0.3); }
  });
};

// ---------------------------------------------------------------- the ladybird, in body coordinates
// Origin: on the leaf under the middle leg. Facing left (-x). 1 unit = 1 sheet px.
const ELYTRA: P[] = [[-30, -19], [-29, -34], [-19, -46], [0, -51], [18, -48], [31, -38], [37, -26], [36, -18], [20, -14.5], [0, -14], [-18, -15.5]];
const PRONOTUM: P[] = [[-43, -20], [-42, -29], [-36, -36], [-28, -37.5], [-25, -30], [-26, -19], [-34, -17]];
const HEAD: P[] = [[-51, -22], [-50, -28], [-45, -31], [-41, -28], [-41, -20], [-46, -16.5], [-50, -18]];
const SPOTS: [number, number, number, number][] = [[-21, -45, 5.5, 3.5], [-13, -27, 5, 5.5], [5, -39, 7, 6.5], [23, -28, 5.5, 5.5]];
export const LEG_ROOTS: P[] = [[-33, -17], [-10, -14], [13, -14]];

/** The dome alone (elytra), drawn about its hinge at the pronotum. `open` 0..1 lifts it for flight. */
export const elytra = (g: Gfx, o: P, open = 0) => {
  const hinge: P = [-27, -40], deg = -30 * open;
  const shape = at(o, rot(smooth(ELYTRA, true, 6), hinge, deg));
  wet(g, shape, RED, { alpha: 0.86, seed: 40, pool: 0.7, dx: 1.5, dy: 1.5 });
  g.group("paint", () => clipped(g, shape, () => {
    // the shade side pooled under the dome, then the highlight lifted back to bare paper, top front
    const sh = at(o, rot(smooth([[-28, -20], [0, -22], [34, -22], [36, -16], [0, -13], [-28, -16]], true, 4), hinge, deg));
    g.wash(sh, DEEP, { alpha: 0.45, seed: 41, dx: 1, dy: 1, shrink: 1 });
    fillShape(g, at(o, rot(blob(-12, -43, 8, 3.2, 42, 0.2, 10, -0.35), hinge, deg)), PAPER, 0.82);
  }));
  g.group("plain", () => {
    SPOTS.forEach(([x, y, rx, ry], i) => fillShape(g, at(o, rot(blob(x, y, rx, ry, 50 + i, 0.14, 10), hinge, deg)), INK, 0.93));
    const s = at(o, rot(smooth(ELYTRA, true, 6), hinge, deg)), n = s.length;
    pen(g, s.slice(Math.round(n * 0.2), Math.round(n * 0.62)), 1.7, 55, 0.92);            // back and rump, firm
    pen(g, s.slice(Math.round(n * 0.6), Math.round(n * 0.98)), 1.4, 56, 0.85);             // the lower rim of the elytron
    pen(g, s.slice(0, Math.round(n * 0.1)), 1.0, 57, 0.7);                                 // the front, open where the light eats it
  });
};

/** Pronotum and head, facing left; `look` turns the head a few degrees (+ down), `tuck` pulls it in. */
export const front = (g: Gfx, o: P, look = 0, antenna: "fwd" | "up" | "down" | "tucked" = "fwd", tuck = 0) => {
  const neck: P = [-41, -24], hp = (pts: P[]) => at([o[0] + 4 * tuck, o[1] + tuck], rot(pts, neck, look));
  wet(g, at(o, smooth(PRONOTUM, true, 5)), INK, { alpha: 0.82, seed: 60, pool: 0.3, dx: 1, dy: 1 });
  wet(g, hp(smooth(HEAD, true, 5)), INK, { alpha: 0.86, seed: 61, pool: 0.3, dx: 1, dy: 1 });
  g.group("plain", () => {
    fillShape(g, at(o, blob(-37.5, -25, 3.2, 4.2, 62, 0.15, 9)), PAPER, 0.93);              // the white corner of the pronotum
    fillShape(g, hp(blob(-47.8, -26.5, 0.9, 1.4, 63, 0.1, 8)), "#d9d2c4", 0.75);             // the pale mark by the eye
    fillShape(g, hp(blob(-46.4, -28.3, 0.6, 0.6, 64, 0.05, 6)), PAPER, 0.95);               // the eye's catchlight
    pen(g, at(o, smooth(PRONOTUM, true, 5)).slice(2, 14), 1.2, 65, 0.9);
    const tip: Record<typeof antenna, P[]> = {
      fwd: [[-50, -28], [-56, -32], [-61, -32]], up: [[-50, -29], [-53, -35], [-55, -40]],
      down: [[-50, -26], [-56, -25], [-60, -21]], tucked: [[-49, -27], [-51, -29], [-52, -28]],
    };
    const a = hp(tip[antenna]); pen(g, a, 0.9, 66, 0.95, 0.2);
    if (antenna !== "tucked") fillShape(g, blob(a[2][0], a[2][1], 1.5, 1.2, 67, 0.1, 7), INK, 0.95); // the club
  });
};

/** The near legs at a walking phase (0..1, a tripod gait), or tucked under the body. */
export const legs = (g: Gfx, o: P, phase = 0, tucked = false) => {
  g.group("plain", () => LEG_ROOTS.forEach(([rx, ry], i) => {
    const lift = (i % 2 === 0 ? 1 : -1) * Math.sin(phase * Math.PI * 2), up = Math.max(0, lift) * 3.2, dx = lift * 3.5;
    const foot: P = tucked ? [rx + (i - 1) * 1.5 - 3, ry + 3] : [rx - 7 + i * 3.5 + dx, -up];
    const knee: P = tucked ? [rx - 5, ry + 2] : [(rx + foot[0]) / 2 - 5 + i * 2.5, ry + 6 - up * 0.5];
    // the far leg, a stub of darker ink behind
    if (!tucked) pen(g, at(o, [[rx + 3, ry], [knee[0] + 5, knee[1] - 1], [foot[0] + 6, foot[1] - 0.5]]), 1.1, 70 + i, 0.45, 0.2);
    pen(g, at(o, [[rx, ry], knee]), 2.1, 73 + i, 0.95, 0.15);
    pen(g, at(o, [knee, foot]), 1.6, 76 + i, 0.95, 0.15);
    if (!tucked) pen(g, at(o, [foot, [foot[0] - 2.5, foot[1] + 0.2]]), 1.1, 79 + i, 0.9, 0.1); // the tarsus
  }));
};

/** The abdomen, black, seen only when the elytra are lifted for flight. */
export const abdomen = (g: Gfx, o: P) => {
  wet(g, at(o, smooth([[-28, -18], [-22, -34], [0, -38], [22, -33], [33, -22], [28, -14], [0, -12], [-20, -13]], true, 5)), INK, { alpha: 0.8, seed: 85, pool: 0.3, dx: 1, dy: 1 });
  g.group("plain", () => [-8, 4, 16].forEach((x, i) => pen(g, at(o, [[x, -36 + i], [x + 2, -24], [x + 1, -13]]), 0.6, 86 + i, 0.35, 0.2))); // the segments
};

/** The hind wings, unfolded for flight: `beat` 0 (up) or 1 (down). Drawn under the lifted elytra. */
export const wings = (g: Gfx, o: P, beat: 0 | 1) => {
  const root: P = [-20, -38], tilt = beat ? 26 : -22;
  const shape = at(o, rot(smooth([[-20, -38], [-2, -54], [26, -64], [56, -64], [64, -56], [44, -46], [8, -40]], true, 5), root, tilt));
  wet(g, shape, AMBER, { alpha: 0.32, seed: 80 + beat, pool: 0.4, dx: 1, dy: 1 });
  g.group("plain", () => {
    pen(g, shape.slice(0, Math.round(shape.length * 0.55)), 0.9, 82, 0.6, 0.4);
    pen(g, at(o, rot([[-18, -40], [16, -54], [52, -60]], root, tilt)), 0.7, 83, 0.55, 0.3);
    pen(g, at(o, rot([[-12, -41], [18, -47], [42, -50]], root, tilt)), 0.6, 84, 0.45, 0.3);
  });
};

/** Spatters flicked off the nib, kept clear of the subject. */
export const spatter = (g: Gfx) => g.group("plain", () => {
  const r = rng(90);
  for (let i = 0; i < 9; i++) {
    const x = 20 + r() * 440, y = 12 + r() * 120, big = r() < 0.25;
    if (Math.hypot(x - 300, y - 85) < 70 || Math.hypot(x - 420, y - 34) < 40) continue;
    fillShape(g, blob(x, y, big ? 1.8 : 0.8 + r() * 0.5, big ? 1.5 : 0.7 + r() * 0.4, 91 + i, 0.3, 8), INK, 0.6 + r() * 0.3);
  }
});

/** Where the ladybird rests: on the leaf, under the middle leg. */
export const REST: P = [300, bladeY(300)];
