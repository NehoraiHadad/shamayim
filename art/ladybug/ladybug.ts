// LADYBIRD, READING ALONG. The Shamayim feedback form's companion (ink + line-wash; art in ladybugArt.ts).
//
// The idea in one sentence: telling someone what went wrong is easier when a small, real creature listens, so a
// seven-spot ladybird on a grass blade follows what you write, and carries the report off when you send it.
//   - untouched: she wanders a little along the blade, antennae working (the loop, 480 ticks);
//   - writing (targets "text", "contact"): she walks along the blade toward the caret and turns her head to it;
//     every keystroke flicks her antennae. Only the length and caret of the text reach the log, never the text;
//   - state "idea": the sun comes out over the blade, and she looks up at it;
//   - state "busy" (sending): she lifts her elytra, ready;
//   - state "success": she flies off with it, out of the frame, the sun comes out, and she comes back to land;
//   - state "error": she plays dead, as ladybirds do: legs and antennae pulled in, until the page sets another state.
// Reduced motion: no walking and no flight; poses change in place and the sun fades in.
import type { Ctx, Env, P } from "./core";
import { bake, blit, usePaper, type Sprite } from "./bake";
import { attentionOf, clip, ease, lookTarget, type Discrete, type InputState, type Piece } from "./input";
import { abdomen, background, bladeY, elytra, front, grass, H, INK_M, legs, PAPER, REST, SHEETS, spatter, sun, W, wings } from "./ladybugArt";

const LOOP = 480;
const SUN: P = [420, 36];
const ANGLES = [-18, -12, -6, 0, 6, 12, 18, 24];
const PHASES = 8;
const STRIDE = 14;             // sheet px a full gait cycle carries her
const FLIGHT = 300;            // ticks: lift, fly out, away, back, land
const NEAR: [number, number] = [232, 372]; // how far along the blade she will walk

type Antenna = "fwd" | "up" | "down" | "tucked";

// ---------------------------------------------------------------- sprites (baked once, at rest position)
const sprite = (env: Env, id: string, fn: Parameters<typeof bake>[2], full = false): Sprite => bake(env, `lady:${id}`, fn, { medium: INK_M, full });
const bgSprite = (env: Env) => sprite(env, "bg", (g) => {
  g.main.fillStyle = PAPER; g.main.fillRect(-2, -2, W + 4, H + 4); g.touch(0, 0, W, H); // past the edges: at a fractional scale the last row is only part-covered
  background(g); grass(g); spatter(g);
}, true);
const sunSprite = (env: Env) => sprite(env, "sun", (g) => sun(g, SUN[0], SUN[1]));
const legSprite = (env: Env, phase: number, tucked = false) => sprite(env, `legs:${tucked ? "t" : phase}`, (g) => legs(g, REST, phase / PHASES, tucked));
const shellSprite = (env: Env, open: 0 | 1 | 2) => sprite(env, `shell:${open}`, (g) => { if (open) abdomen(g, REST); if (open === 2) wings(g, REST, 0); elytra(g, REST, open === 2 ? 0.55 : open * 0.3); });
const frontSprite = (env: Env, angle: number, antenna: Antenna, tuck = 0) => sprite(env, `front:${angle}:${antenna}:${tuck}`, (g) => front(g, REST, angle, antenna, tuck));
/** The whole insect in flight, nose up, one sprite per wing beat. */
const flyerSprite = (env: Env, beat: 0 | 1) => sprite(env, `fly:${beat}`, (g) => {
  g.push(REST[0], REST[1] - 18, 1, (-16 * Math.PI) / 180);
  const o: P = [0, 18];
  abdomen(g, o); wings(g, o, beat); elytra(g, o, 1); front(g, o, -6, "up"); legs(g, o, 0.25, true);
  g.pop();
});

// ---------------------------------------------------------------- the springs' targets (discrete state only)
const writing = (d: Discrete) => { const a = attentionOf(d); return a === "text" || a === "contact" ? a : null; };
const walkTarget = (d: Discrete): number => {
  if (d.reduced || d.state === "error" || d.state === "busy" || d.state === "success") return REST[0];
  const a = writing(d), caret = a ? d.fields[a]?.caret ?? null : null;
  return caret ? Math.min(NEAR[1], Math.max(NEAR[0], caret[0])) : REST[0];
};

export const ladybug: Piece = {
  meta: { title: "A ladybird, reading along", W, H, loop: LOOP,
    alt: "A seven-spot ladybird in ink and watercolour on a grass blade, who follows what you write, and flies off with your message when you send it." },
  input: {
    springs: {
      look: { omega: 0.22, target: (d) => lookTarget(d, [REST[0] - 80, REST[1] + 10]) },
      walk: { omega: 0.035, target: walkTarget },
      sun: { omega: 0.05, target: (d) => (d.state === "idea" || d.state === "success" ? 1 : 0) },
    },
    init: { state: "bug" },
  },
  bake: function* (env) {
    yield "paper"; usePaper(env, SHEETS);
    yield "bg"; bgSprite(env); sunSprite(env);
    for (let p = 0; p < PHASES; p++) { yield `legs ${p}`; legSprite(env, p); }
    legSprite(env, 0, true);
    for (const o of [0, 1, 2] as const) shellSprite(env, o);
    for (const a of ANGLES) { yield `front ${a}`; for (const n of ["fwd", "up", "down"] as const) frontSprite(env, a, n); }
    frontSprite(env, 18, "tucked", 1);
    flyerSprite(env, 0); flyerSprite(env, 1);
  },
  draw: (ctx: Ctx, t: number, env: Env, s: InputState) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    usePaper(env, SHEETS);
    const k = env.scale, R = s.reduced, st = s.state;
    blit(ctx, bgSprite(env));
    const sunUp = s.spring.sun as number;
    if (sunUp > 0.01) {
      if (R) blit(ctx, sunSprite(env), 0, 0, Math.min(1, sunUp));
      else blit(ctx, sunSprite(env), 0, (1 - ease(sunUp)) * -80 * k);
    }

    // where she stands: the walk spring plus a small wander when untouched, a whole loop long
    const idle = R ? 0 : 7 * Math.sin((2 * Math.PI * t) / LOOP) + 3 * Math.sin((4 * Math.PI * t) / LOOP);
    const x = (s.spring.walk as number) + idle, y = bladeY(x);
    const dx = (x - REST[0]) * k, dy = (y - REST[1]) * k;

    // the flight: a fixed clip from the success state
    const fl = st === "success" && !R ? clip(s, "state:success", FLIGHT) : null;
    if (fl && fl.f >= 16 && fl.f < FLIGHT - 12) {
      const f = fl.f, beat = (Math.floor(f / 2) % 2) as 0 | 1;
      let px: number, py: number;
      if (f < 120) { const u = ease((f - 16) / 104); px = 220 * u * u + 30 * u; py = -150 * u + 12 * Math.sin(u * Math.PI); }       // up and out, right
      else if (f < 190) { px = 400; py = -200; }                                                                               // away
      else { const u = ease((f - 190) / (FLIGHT - 12 - 190)); px = -260 * (1 - u) - 10 * Math.sin(u * Math.PI); py = -150 * (1 - u) * (1 - u); } // back from the left
      if (px < 300 && py > -200) blit(ctx, flyerSprite(env, beat), dx + px * k, dy + py * k);
      return;
    }

    // at rest, walking, or playing dead
    const dead = st === "error";
    const open: 0 | 1 | 2 = dead ? 0 : st === "busy" ? (R ? 1 : 2) : fl ? (fl.f < 8 || fl.f >= FLIGHT - 12 ? 1 : 2) : 0;
    const phase = dead || R ? 0 : ((Math.round((x / STRIDE) * PHASES) % PHASES) + PHASES) % PHASES;
    const sink = dead ? 2 * k : 0;
    blit(ctx, legSprite(env, phase, dead), dx, dy + sink);
    blit(ctx, shellSprite(env, open), dx, dy + sink);

    if (dead) { blit(ctx, frontSprite(env, 18, "tucked", 1), dx, dy + sink); return; }
    // the head turns toward what she is reading; the antennae follow, and flick at every keystroke
    const head: P = [x - 46, y - 26], lk = s.spring.look as P;
    const ang = (Math.atan2(lk[1] - head[1], head[0] - lk[0]) * 180) / Math.PI;   // 0 ahead (left), + down
    const look = sunUp > 0.5 && !writing(s) ? -12 : Math.max(-18, Math.min(24, ang * 0.6));
    const cel = ANGLES.reduce((a, b) => (Math.abs(b - look) < Math.abs(a - look) ? b : a));
    const typed = s.attention ? clip(s, `key:${s.attention}`, 10) : null;
    const twitch = !R && (t % 160 < 8 || (t + 70) % 240 < 6); // periods that divide the loop
    const antenna: Antenna = typed || twitch || st === "busy" ? "up" : cel >= 12 ? "down" : cel <= -12 ? "up" : "fwd";
    const bob = typed && !R ? -Math.round(k * Math.sin(typed.u * Math.PI)) : 0;
    blit(ctx, frontSprite(env, cel, antenna), dx, dy + bob);
  },
};
