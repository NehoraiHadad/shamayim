import { Gfx, type Ctx, type Env } from "./core";
import type { Film } from "./film";
import { abdomen, background, elytra, front, grass, H, INK_M, legs, PAPER, REST, spatter, sun, W, wings } from "./ladybugArt";

// The look still for the ladybird piece: four frames, one per pose the form needs.
//   0 at rest · 1 an idea (the sun is out) · 2 flying off · 3 playing dead (a refused send)
const scene = (ctx: Ctx, f: number, env: Env) => {
  const g = new Gfx(ctx, env, 0, INK_M);
  ctx.setTransform(env.scale, 0, 0, env.scale, 0, 0); ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
  background(g);
  if (f === 1) sun(g, 420, 36);
  grass(g);
  const o = REST;
  if (f === 2) {
    // in flight the body tilts nose-up: draw it in a turned frame about its middle
    g.push(o[0] + 70, o[1] - 34, 1, (-16 * Math.PI) / 180);
    abdomen(g, [0, 0]); wings(g, [0, 0], 1); elytra(g, [0, 0], 1); front(g, [0, 0], -6, "up"); legs(g, [0, 0], 0.25, true);
    g.pop();
  } else if (f === 3) {
    const low: [number, number] = [o[0], o[1] + 2];
    legs(g, low, 0, true); elytra(g, low); front(g, low, 18, "tucked", 1);
  } else {
    legs(g, o, 0); elytra(g, o); front(g, o, f === 1 ? -10 : 8, f === 1 ? "up" : "fwd");
  }
  spatter(g);
  g.paper("coldpress", 0.16); g.paper("paper", 0.08);
};

export const ladybugLook: Film = {
  meta: { title: "Ladybird · look", W, H, fps: 30, bpm: 120, durationFrames: 4 },
  assets: { images: {} },
  shots: [{ id: "look", start: 0, end: 4, draw: scene }],
};
