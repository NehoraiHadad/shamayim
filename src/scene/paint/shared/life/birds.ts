import type { LayerOf, Pt } from '../../../model/types'
import { frameOf, shownPose } from '../../../model/birdFlight'
import { stroke } from './life'
import { css, mix, type Ctx2D, type PaintEnv } from '../base/hand'

/*
 * Birds in the hand (C10), each its own silhouette and way of flying (`birdFlight.ts`), drawn in its own frame as seen:
 * `u` ahead, `v` along the right wing, `h` up its back. A pure function of the desc and `env.phase` (a strip's frame).
 */

const TAU = Math.PI * 2

/** The wings' beat at `t`: −1 (down) … 1 (up); held (0.2) through a glide, a share `soar` of each strip's loop. */
function beatAt(beat: number, t: number, loop: number, flap: number, soar: number): number {
  if (!flap) return 0.15
  const cycle = ((t / loop + beat) % 1 + 1) % 1
  return soar > 0 && cycle < soar ? 0.2 : Math.sin(TAU * (flap * t + beat))
}

type Frame = (u: number, v: number, h?: number) => Pt

/** Both wings from the body at the beat `w` (−1 down … 1 up), the wrists bent `bend` (of `S`): an M seen from ahead. */
function wings(ctx: Ctx2D, f: Frame, S: number, w: number, ink: string, width: number, bend: number) {
  const wrist = w * 0.16 * S + bend * S, tip = w * 0.36 * S - 0.06 * S
  for (const side of [-1, 1]) stroke(ctx, [f(-0.04 * S, side * 0.5 * S, tip), f(0, side * 0.22 * S, wrist), f(0.03 * S, 0, 0)], width, ink)
}

/** A wing's lift (h, px) at span fraction `v` (0 body … 0.5 tip) for the beat `w`: the hand bends further than the arm. */
const wingLift = (w: number, amp: number) => (v: number) => w * amp * Math.min(1, Math.abs(v) / 0.5) ** 1.4

/** A filled planform of one side (points `[u, v]` in spans, v ≥ 0 outward), each point lifted by `lift(v)`. */
function fill(ctx: Ctx2D, f: Frame, S: number, side: number, lift: (v: number) => number, shape: readonly (readonly [number, number])[], colour: string) {
  ctx.fillStyle = colour
  ctx.beginPath()
  shape.forEach(([u, v], i) => {
    const [px, py] = f(u * S, side * v * S, lift(v))
    if (i) ctx.lineTo(px, py)
    else ctx.moveTo(px, py)
  })
  ctx.closePath()
  ctx.fill()
}

type Shape = readonly (readonly [number, number])[]
/* Planforms (u ahead, v out along the wing; in spans), drawn broader than life (~1.3×) to read at 4–10 px. */
const STORK_WING: Shape = [[0.08, 0.02], [0.1, 0.26], [0.075, 0.4], [0.04, 0.5], [0.0, 0.53], [-0.03, 0.47], [-0.06, 0.5], [-0.08, 0.42],
  [-0.12, 0.38], [-0.13, 0.24], [-0.12, 0.02]]
const STORK_COVERTS: Shape = [[0.08, 0.02], [0.1, 0.26], [0.085, 0.35], [0.0, 0.34], [-0.03, 0.2], [-0.04, 0.02]]
const STORK_BODY: Shape = [[0.14, 0], [0.1, 0.05], [-0.06, 0.06], [-0.2, 0.04], [-0.24, 0], [-0.2, -0.04], [-0.06, -0.06], [0.1, -0.05]]
const CRANE_WING: Shape = [[0.07, 0.02], [0.1, 0.25], [0.08, 0.38], [0.03, 0.5], [-0.01, 0.52], [-0.04, 0.46], [-0.08, 0.47], [-0.11, 0.38],
  [-0.13, 0.22], [-0.11, 0.02]]
const CRANE_COVERTS: Shape = [[0.07, 0.02], [0.1, 0.25], [0.08, 0.33], [-0.01, 0.31], [-0.04, 0.18], [-0.05, 0.02]]
const CRANE_BODY: Shape = [[0.12, 0], [0.08, 0.05], [-0.08, 0.06], [-0.18, 0.03], [-0.2, 0], [-0.18, -0.03], [-0.08, -0.06], [0.08, -0.05]]
const SWIFT_WING: Shape = [[0.05, 0.02], [0.1, 0.14], [0.1, 0.27], [0.02, 0.42], [-0.13, 0.54], [-0.36, 0.62], [-0.12, 0.46], [-0.04, 0.32],
  [-0.01, 0.16], [-0.04, 0.02]]
const SWIFT_BODY: Shape = [[0.16, 0], [0.12, 0.045], [0, 0.055], [-0.14, 0.035], [-0.26, 0.07], [-0.2, 0], [-0.26, -0.07], [-0.14, -0.035],
  [0, -0.055], [0.12, -0.045]]

export function paintBirds(ctx: Ctx2D, desc: LayerOf<'birds'>, env: PaintEnv): void {
  const t = env.phase
  const ink = css(desc.rgb)
  const pale = css(mix(desc.lit, [1, 1, 1], 0.15 * desc.litA))
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const b of desc.birds) {
    const pose = shownPose(b, desc.bird, t, desc.loop, desc.yaw, desc.view)
    const f = frameOf(pose)
    const w = beatAt(b.beat, t, desc.loop, desc.flap, desc.soar)
    const S = b.size
    const line = Math.max(0.7, S * 0.11)
    switch (desc.bird) {
      case 'stork': {
        // From below, its planform: long broad wings, white in front with the black flight feathers behind and the whole
        // black hand out to the fingered tips; the white body with its neck and red bill stretched ahead, red legs trailing.
        // Held flat while it soars (the tips a little up), or beating slow and deep.
        const red = css(mix(desc.rgb, [0.86, 0.3, 0.22], 0.75))
        const lift = wingLift(w, 0.26 * S)
        for (const side of [-1, 1]) {
          fill(ctx, f, S, side, lift, STORK_WING, ink)
          fill(ctx, f, S, side, lift, STORK_COVERTS, pale)
        }
        stroke(ctx, [f(-0.33 * S, 0), f(-0.18 * S, 0)], Math.max(0.35, 0.028 * S), css(mix(desc.rgb, [0.86, 0.3, 0.22], 0.5)))
        fill(ctx, f, S, 1, () => 0, STORK_BODY, pale)
        stroke(ctx, [f(0.1 * S, 0), f(0.27 * S, 0)], Math.max(0.55, 0.065 * S), pale)
        stroke(ctx, [f(0.26 * S, 0), f(0.36 * S, 0)], Math.max(0.45, 0.04 * S), red)
        break
      }
      case 'raptor': {
        // Broad wings with spread fingers, a fanned tail; dark, a paler bar along the underwing in the sun.
        ctx.fillStyle = ink
        ctx.beginPath()
        const outline: Pt[] = [f(0.18 * S, 0), f(0.06 * S, -0.5 * S), f(-0.1 * S, -0.48 * S), f(-0.12 * S, -0.08 * S), f(-0.34 * S, -0.1 * S),
          f(-0.34 * S, 0.1 * S), f(-0.12 * S, 0.08 * S), f(-0.1 * S, 0.48 * S), f(0.06 * S, 0.5 * S)]
        outline.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)))
        ctx.closePath()
        ctx.fill()
        for (const side of [-1, 1]) {
          for (const k of [0, 1, 2]) stroke(ctx, [f((0.04 - k * 0.05) * S, side * 0.48 * S), f((0.06 - k * 0.06) * S, side * 0.58 * S, 0.03 * S)], line * 0.7, ink)
        }
        const bar = desc.litA * pose.under
        if (bar > 0.25) stroke(ctx, [f(-0.02 * S, -0.4 * S), f(-0.02 * S, 0.4 * S)], line * 0.6, css(mix(desc.rgb, desc.lit, 0.35 * bar)))
        break
      }
      case 'swift': {
        // A sickle: long narrow scythe wings curving back from a short cigar body to fine points, the forked tail short;
        // beating in bursts, the tips flicking up and down.
        const lift = wingLift(w, 0.16 * S)
        // Outlined as well as filled: a 4–5 px swift's wing is under a pixel deep.
        ctx.strokeStyle = ink
        ctx.lineWidth = Math.max(0.35, 0.04 * S)
        for (const side of [-1, 1]) { fill(ctx, f, S, side, lift, SWIFT_WING, ink); ctx.stroke() }
        fill(ctx, f, S, 1, () => 0, SWIFT_BODY, ink)
        ctx.stroke()
        break
      }
      case 'bat': {
        // Fluttering, jagged: the scalloped trailing edge, a quick erratic beat.
        wings(ctx, f, S, w, ink, line * 1.2, 0.02)
        for (const side of [-1, 1]) {
          stroke(ctx, [f(-0.08 * S, side * 0.4 * S, w * 0.28 * S - 0.12 * S), f(-0.1 * S, side * 0.28 * S, w * 0.12 * S - 0.06 * S),
            f(-0.12 * S, side * 0.14 * S, -0.1 * S)], line * 0.8, ink)
        }
        break
      }
      case 'gull': {
        // Long angled wings, white below with black tips, the wrists held up. White only where the sun lights the
        // underside; otherwise a grey against the sky (pure white on a pale sky left the black tips alone: two dots).
        wings(ctx, f, S, w, css(mix(desc.rgb, desc.lit, 0.3 + 0.55 * pose.under * desc.litA)), line * 1.2, 0.07)
        const tip = w * 0.36 * S - 0.06 * S
        for (const side of [-1, 1]) stroke(ctx, [f(-0.04 * S, side * 0.5 * S, tip), f(-0.03 * S, side * 0.42 * S, tip * 0.8 + 0.01 * S)], line * 1.2, ink)
        break
      }
      case 'crane': {
        // A slow deep beat of broad grey wings, the black flight feathers behind and the black fingered tips; the neck out
        // ahead to its dark head, the legs trailing past the tail: half a span long in all, so it reads as a bird, never an
        // airframe.
        const grey = css(mix(desc.rgb, desc.lit, 0.42 + 0.2 * pose.under * desc.litA))
        const lift = wingLift(w, 0.4 * S)
        for (const side of [-1, 1]) {
          fill(ctx, f, S, side, lift, CRANE_WING, ink)
          fill(ctx, f, S, side, lift, CRANE_COVERTS, grey)
        }
        stroke(ctx, [f(-0.46 * S, 0), f(-0.16 * S, 0)], Math.max(0.4, 0.035 * S), ink)
        fill(ctx, f, S, 1, () => 0, CRANE_BODY, grey)
        stroke(ctx, [f(0.1 * S, 0), f(0.3 * S, 0)], Math.max(0.45, 0.05 * S), grey)
        stroke(ctx, [f(0.27 * S, 0), f(0.4 * S, 0)], Math.max(0.5, 0.06 * S), ink)
        break
      }
      case 'crow': {
        // Broad rowing wings, a black bird with a grey body (the hooded crow), steady beats.
        wings(ctx, f, S, w, ink, line * 1.6, 0)
        stroke(ctx, [f(0.18 * S, 0), f(-0.2 * S, 0)], 0.14 * S, css(mix(desc.rgb, desc.lit, 0.35)))
        break
      }
      case 'pigeon': {
        // Small and quick, pointed wings, grey; the flock turns together and flashes pale as its underside turns to the light.
        const colour = css(mix(desc.rgb, desc.lit, 0.25 + 0.5 * pose.under * desc.litA))
        wings(ctx, f, S, w, colour, line * 1.2, 0.01)
        break
      }
    }
  }
}
