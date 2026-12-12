import { spanDeg } from '../../../../domain/camera'
import type { Lamp } from '../../../model/layers/lamp'
import type { LayerOf } from '../../../model/types'
import { EXPOSURE_GAMMA } from '../../../model/landRadiance'
import type { FieldSample } from '../../../model/planeField'
import { css, type Ctx2D, type PaintEnv } from '../../shared/base/hand'
import { paintPlaneLight } from '../../shared/land/planeLight'
import type { OwnGround, PlaneTexelCtx } from '../../shared/land/planeTexel'
import { raisedOutline } from '../../shared/land/townGround'
import { groundFormOf, type GroundForm } from './groundForm'
import { paintGroundDetail } from './detail'
import { paintGroundMarks, type MarkLight } from './marks'
import { paintRealStrip } from './strip'
import { TEXELS } from './texels'

export { TEXELS }

/* The land as the eye sees it: the ground's own patches and small form, raked by the sun or the moon where its beam falls. */

/** How hard the light rakes the form, the height of a lamp it eases at; the visibility a grazed slope is read against; the least and most of a beam. */
const RAKE = 1.5, HIGH = 0.35, GRAZED = 0.16, LEAST = 0.4, MOST = 1.8
/** How far daylight opens the land's colour, none by night: the near plane's most, the back's greyed by the air. */
const CHROMA: Record<LayerOf<'plane'>['plane'], number> = { back: 0.06, far: 0.14, near: 0.2 }
/**
 * The air between the eye and each plane, over the model's own haze (a share of the way to the haze's colour): the far
 * ridges step paler and bluer and flatter than the near, and the near plane's crest a little more than its foot.
 */
const AIR: Record<LayerOf<'plane'>['plane'], readonly [number, number]> = { back: [0.36, 0.31], far: [0.24, 0.13], near: [0.095, 0] }
/**
 * How long the marks' shadows are for a sun at this height (of `cos / sin`, in the mark's radii: a crown stands about as
 * high as it is wide, so its shadow runs some of its own heights at a low sun), and their most.
 */
const SHADOW = 1.15, SHADOW_MOST = 4.5
/** The moon's shadows against the sun's (a softer edge, the night's sky light in them). */
const MOON_CAST = 0.75
/** How far the sun's reach on a hillside is drawn apart from the plane's mean, so its slopes read lit and shaded. */
const APART = 2.6

export function paintRealPlane(ctx: Ctx2D, given: LayerOf<'plane'>, env: PaintEnv): void {
  // The near plane prints the place's own ground over its crest where the model raises it there.
  const raised = raisedOutline(given.outline, given.town?.land), whole = raised === given.outline ? given : { ...given, outline: raised }
  // The modelled land is painted down to its foot as ever; its foreground strip under it after (`strip.ts`).
  const desc = whole.strip ? { ...whole, bounds: { ...whole.bounds, h: whole.strip.top - whole.bounds.y } } : whole
  // Its detail finer than the texels at the screen's own px (every plane, by its distance), in place of the paper's grain.
  let held: { t: PlaneTexelCtx; ground: GroundForm; light: MarkLight; own: OwnGround } | undefined
  paintPlaneLight(ctx, desc, env, (t) => {
    const ground = groundFormOf(t, desc), light = markLight(t, desc.lamp)
    const own = lit(t, ground, desc.plane, light, desc.lamp)
    held = { t, ground, light, own }
    return own
  }, TEXELS[desc.plane], (target) => {
    const amount = Math.min(1, env.hand.grain)
    paintGroundDetail(target, desc, env, amount * sunlit(desc.light.litField) * (held ? calmed(desc.plane, held.ground, held.light) : 1))
    if (held) paintGroundMarks(target, held.t, desc, env, held.ground, held.light, target === ctx, amount)
  })
  for (const target of env.shade ? [ctx, env.shade] : [ctx]) paintSunAir(target, desc)
  if (whole.strip && held) paintRealStrip(ctx, whole, env, held.t, held.own, held.ground, held.light)
}

/**
 * The air before the land lit as the sky beside it: toward the sun the haze is the sky's own glow (forward-scattered
 * sunlight), not the even horizon colour the model mixes toward, so a hazy ridge under the sun is a warm, pale veil and
 * one away from it stays blue. Laid over the plane by the share of it that is air (its mean haze, the hand's air too).
 */
function paintSunAir(ctx: Ctx2D, desc: LayerOf<'plane'>): void {
  const { litField } = desc.light, glows = litField.sunAir
  if (!glows?.length) return
  const { grid } = litField
  let sum = 0
  for (let o = 3; o < grid.length; o += 4) sum += grid[o]
  const model = sum / Math.max(1, grid.length / 4) / 255, [airCrest, airFoot] = AIR[desc.plane]
  const share = 1 - (1 - model) * (1 - (airCrest + airFoot) / 2)
  if (share < 0.02) return
  const { bounds } = desc
  // The glow as the sky has it at the plane's skyline (its crest's mean height), carried down the plane's whole height:
  // the air before a ridge is a column of it, so a ridge is veiled as its neighbours are, never a patch on one ridge.
  const sky = skylineOf(desc)
  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  for (const g of glows) {
    const ry = g.ry ?? g.r, down = Math.abs(sky - g.y) / ry
    if (down >= 1 || g.x + g.r < bounds.x || g.x - g.r > bounds.x + bounds.w) continue
    const reach = g.r * Math.sqrt(1 - down * down), alpha = g.alpha * share
    if (alpha * (1 - down) < 0.004) continue
    const fill = ctx.createLinearGradient(g.x - reach, 0, g.x + reach, 0)
    // The sky's glow fades linearly with its radius: along the skyline, as `1 − √(dx² + dy²)`.
    for (let k = 0; k <= SUN_AIR_STOPS; k++) {
      const u = k / SUN_AIR_STOPS, dx = (2 * u - 1) * Math.sqrt(1 - down * down)
      fill.addColorStop(u, css(g.rgb, alpha * Math.max(0, 1 - Math.sqrt(dx * dx + down * down))))
    }
    ctx.fillStyle = fill
    ctx.fillRect(g.x - reach, bounds.y, 2 * reach, bounds.h)
  }
  ctx.restore()
}

/** The stops of a glow's run along the skyline. */
const SUN_AIR_STOPS = 8

/** The mean height of a plane's skyline (its outline's points over its lower half dropped). */
function skylineOf(desc: LayerOf<'plane'>): number {
  const { y, h } = desc.bounds
  let sum = 0, n = 0
  for (const [, py] of desc.outline) if (py < y + h * 0.6) { sum += py; n++ }
  return n ? sum / n : y
}

/** The light the marks take: where the sun reaches (filled as the texels are lit), its share, and the way its shadows fall. */
function markLight(t: PlaneTexelCtx, lamp?: Lamp): MarkLight {
  const { eSun, eMoon, eSky } = t.litField, share = eSun[1] / Math.max(1e-4, eSun[1] + eSky[1])
  const day = Math.min(1, Math.max(0, (eSun[1] + eSky[1]) / 0.35)), most = Math.max(1e-4, eSun[0], eSun[1], eSun[2])
  const tint = [eSun[0] / most, eSun[1] / most, eSun[2] / most] as const
  const none = (): MarkLight => ({ sun: new Float32Array(t.wPx * t.hPx), clear: new Float32Array(t.wPx * t.hPx), share: lamp?.body === 'sun' ? share : 0, beam: 0,
    day, fall: [0, 0], long: 0, rim: 0, rimAt: () => 0, ahead: 0, tint })
  if (!lamp || lamp.altitude <= 0) return none()
  const turned = (lamp.x - t.bounds.x - t.bounds.w / 2) / t.bounds.w * spanDeg() * Math.PI / 180, alt = lamp.altitude * Math.PI / 180
  const long = Math.min(SHADOW_MOST, SHADOW * Math.cos(alt) / Math.max(0.05, Math.sin(alt))), fall = [-Math.sin(turned), 0.45 * Math.cos(turned)] as const
  if (lamp.body === 'moon') {
    // By the moon: no lit sides nor rims, only the marks' soft shadows, cast as far as the sun's at its height.
    const beam = MOON_CAST * eMoon[1] / Math.max(1e-4, eMoon[1] + eSky[1])
    return beam > 0.02 ? { ...none(), beam, fall, long } : none()
  }
  return { sun: new Float32Array(t.wPx * t.hPx), clear: new Float32Array(t.wPx * t.hPx), share, beam: share, day, fall, long, rim: backlit(t, lamp) * share,
    rimAt: rimAt(t, lamp, share), ahead: backlit(t, lamp), tint }
}

/**
 * The crest's through-lit rim at a css px column: a forward-scattering glow, so close to the sun's bearing only (a narrow
 * lobe, not the plane's whole skyline), and where the bright sky stands behind the crest (`skyBehind`), not a farther ridge.
 */
const RIM_LOBE = 6
function rimAt(t: PlaneTexelCtx, lamp: Lamp, share: number): (x: number) => number {
  const low = Math.min(1, Math.max(0, (BACKLIT[1] - lamp.altitude) / (BACKLIT[1] - BACKLIT[0]))), behind = t.litField.skyBehind
  const k = spanDeg() * Math.PI / 180 / t.bounds.w
  return (x) => {
    const c = Math.cos((lamp.x - x) * k)
    if (c <= 0 || low <= 0) return 0
    const sky = behind ? behind[Math.min(behind.length - 1, Math.max(0, Math.floor(x)))] / 255 : 1
    return share * low * c ** RIM_LOBE * sky
  }
}

/** How much of the ground's detail the light shows: its stones' lit tops and shadows are the sun's; under the sky alone (dusk, overcast) less. */
const DETAIL_SKY = 0.45
function sunlit({ eSun, eSky }: PlaneTexelCtx['litField']): number {
  return DETAIL_SKY + (1 - DETAIL_SKY) * eSun[1] / Math.max(1e-4, eSun[1] + eSky[1])
}

/**
 * How much of its fine grit a plane keeps: the grit is the sun's (its pebbles' lit tops and shadows), so under an even sky
 * a plane keeps less of it, the far planes little; a desert's bare ground is calmer at the px than a hillside of scrub (its rocks are
 * its marks); a face turned from a low sun ahead lies in a soft shade.
 */
const CALM = { near: 0.6, far: 0.3, desert: 0.35, ahead: 0.55 } as const
function calmed(plane: LayerOf<'plane'>['plane'], { arid }: GroundForm, { share, ahead }: MarkLight): number {
  const far = plane === 'near' ? CALM.near + (1 - CALM.near) * share : CALM.far + (1 - CALM.far) * share
  return far * (1 - CALM.desert * arid) * (1 - CALM.ahead * ahead)
}

/** The mean sun on the plane's lit ground, from the light's own grid. */
function meanSun({ grid }: PlaneTexelCtx['litField']): number {
  let sum = 0, seen = 0
  for (let o = 0; o < grid.length; o += 4) if (grid[o]) { sum += grid[o]; seen++ }
  return seen ? sum / seen / 255 : 0
}

function lit(t: PlaneTexelCtx, { rho, form, near }: GroundForm, plane: LayerOf<'plane'>['plane'], light: MarkLight, lamp?: Lamp): OwnGround {
  const [across, away] = toward(t, lamp), moon = lamp?.body === 'moon', mean = meanSun(t.litField)
  const day = Math.min(1, t.litField.eSun[1]), chroma = 1 + CHROMA[plane] * day, [airCrest, airFoot] = AIR[plane]
  const air = (0.5 + 0.5 * light.day) * (0.6 + 0.4 * light.share)
  // A low sun ahead of the eye: the hills' faces toward the eye are in their own shade, their crests rimmed with light.
  const ahead = backlit(t, lamp), { wPx: cols, bounds, crestY, footY, texel } = t
  const { eSun, eMoon, eSky, yHorizon, hazeLin } = t.litField, airY = 0.2126 * hazeLin[0] + 0.7152 * hazeLin[1] + 0.0722 * hazeLin[2]
  /**
   * How much of a mark the eye sees through the air before it: the ground's own light's share of what reaches the eye
   * (the air's adds to it), so a dark speck on a pale, hazed far field fades as the field's contrast does.
   */
  const clearOf = (n: number, s: FieldSample, sun: number) => {
    const h = Math.min(1, Math.max(0, s.haze))
    if (h <= 0) return 1
    const r = rho[n * 3], g = rho[n * 3 + 1], b = rho[n * 3 + 2]
    const lit = 0.2126 * r * (eSun[0] * sun + eMoon[0] * s.mVis + eSky[0] * s.vSky) + 0.7152 * g * (eSun[1] * sun + eMoon[1] * s.mVis + eSky[1] * s.vSky)
      + 0.0722 * b * (eSun[2] * sun + eMoon[2] * s.mVis + eSky[2] * s.vSky)
    const own = (1 - h) * yHorizon * Math.max(0, lit) ** EXPOSURE_GAMMA, seen = own + h * airY
    return seen > 1e-9 && Number.isFinite(seen) ? own / seen : 1 - h
  }
  return {
    rho: (n, out) => {
      const r = rho[n * 3], g = rho[n * 3 + 1], b = rho[n * 3 + 2], y = 0.2126 * r + 0.7152 * g + 0.0722 * b
      out[0] = Math.max(0, y + (r - y) * chroma)
      out[1] = Math.max(0, y + (g - y) * chroma)
      out[2] = Math.max(0, y + (b - y) * chroma)
    },
    turn: (n, i, s) => {
      s.vSky *= form[n * 3 + 2]
      // Where the sun comes, its hillsides apart: the far side of the mean darker, the near side brighter.
      if (s.sVis > 0) s.sVis = Math.min(1, Math.max(0.25 * s.sVis, mean + (s.sVis - mean) * APART))
      const slope = form[n * 3] * across[i] + form[n * 3 + 1] * away[i]
      // The hand's air over the model's haze, less where the model's own is thick already (a far ridge in a hazy hour).
      const depth = 1 - near[n]
      const thick = air * (airFoot + (airCrest - airFoot) * depth * depth) * Math.max(0, 1 - HAZED * s.haze)
      // The nearest folds see less open sky. Keep the light on the crest and nest the foreground
      // under it, strongest in diffuse weather when there is little shadow from the direct beam.
      if (plane === 'near') {
        const hollow = near[n] * light.day
        s.vSky *= 1 - 0.32 * hollow
        s.sVis *= 1 - 0.16 * hollow
      }
      s.haze = 1 - (1 - s.haze) * (1 - thick)
      if (!moon) {
        let turned = raked(s.sVis, slope)
        if (ahead > 0 && s.sVis > 0) {
          const y = bounds.y + (Math.floor(n / cols) + 0.5) * texel, under = y - crestY[i], v = Math.min(1, Math.max(0, under / Math.max(1, footY[i] - crestY[i])))
          const rim = Math.max(0, 1 - under / RIM.px), face = Math.max(0, 1 - v / RIM.face)
          // (The rim's own light is laid at the screen's px with the marks: a texel's sun is whole at the most.)
          // The face in its own soft shade: its small form flattened (a slope away from a low sun shows no grit), then darkened.
          const soft = ahead * face * (1 - rim)
          turned = (1 + (turned - 1) * (1 - RIM.flat * soft)) * (1 - RIM.shade * soft)
          s.vSky *= 1 - RIM.sky * soft
          light.sun[n] = s.sVis * turned
          light.clear[n] = clearOf(n, s, light.sun[n])
          // The crest's dry grass and stones lit through against the sun: a glow over the beam's own, which a lit
          // texel cannot give (its sun is whole at the most), fading down from the skyline.
          const glow = Math.min(1, Math.max(0, 1 - under / GLOW.px[plane])), seen = Math.min(1, s.sVis / GLOW.seen)
          return turned + GLOW.lift * light.rimAt(bounds.x + (i + 0.5) * texel) * seen * glow * glow / s.sVis
        }
        light.sun[n] = s.sVis * turned
        light.clear[n] = clearOf(n, s, light.sun[n])
        return turned
      }
      s.mVis *= raked(s.mVis, slope)
      light.sun[n] = s.mVis
      light.clear[n] = clearOf(n, s, 0)
      return 1
    },
  }
}

/**
 * Against the light: how far under a crest (px) its rim of light reaches, how much it lifts the beam there; the share of the
 * plane down from the crest whose face turns to the eye, how much of the beam it loses, of its sky, and how far its small
 * form is flattened (its grit is the sun's, and that face has a graze of it at most); the sun's height (deg) under
 * which it is backlit in full, and over which not at all.
 */
const RIM = { px: 4, face: 0.6, shade: 0.6, sky: 0.35, flat: 0.7 } as const, BACKLIT = [12, 40] as const
/**
 * The crest's glow against the light: how far under the skyline it reaches (css px) by plane, its lift (a share of the
 * whole beam, on top of the texel's own) and the least of the texel's sun (its visibility) at which it is whole.
 */
const GLOW = { px: { back: 3, far: 4, near: 6 } as Record<LayerOf<'plane'>['plane'], number>, lift: 2.2, seen: 0.08 } as const
/** How much of the hand's air a texel's own haze takes away (a share a unit of haze). */
const HAZED = 1.4

/** How far a sun stands ahead of the eye and low (0 … 1): behind it, high or under the horizon, none. */
export function backlit(t: PlaneTexelCtx, lamp?: Lamp): number {
  if (!lamp || lamp.body !== 'sun' || lamp.altitude <= 0) return 0
  const turned = (lamp.x - t.bounds.x - t.bounds.w / 2) / t.bounds.w * spanDeg() * Math.PI / 180
  const low = Math.min(1, Math.max(0, (BACKLIT[1] - lamp.altitude) / (BACKLIT[1] - BACKLIT[0])))
  return Math.max(0, Math.cos(turned)) * low
}

/** The factor of a beam on a small slope of a ground that meets it with this visibility: nothing where it does not come. */
function raked(vis: number, slope: number): number {
  return vis ? Math.min(1 / vis, MOST, Math.max(LEAST, 1 + slope / (vis + GRAZED))) : 1
}

/** The lamp's direction at each column, across and away from the eye, harder the lower it stands. */
function toward(t: PlaneTexelCtx, lamp?: Lamp): [Float32Array, Float32Array] {
  const across = new Float32Array(t.wPx), away = new Float32Array(t.wPx)
  if (!lamp) return [across, away]
  const alt = Math.max(0, lamp.altitude) * Math.PI / 180, hard = RAKE * Math.cos(alt) / (Math.sin(alt) + HIGH)
  for (let i = 0; i < t.wPx; i++) {
    const turned = (lamp.x - t.bounds.x - (i + 0.5) * t.texel) / t.bounds.w * spanDeg() * Math.PI / 180
    across[i] = hard * Math.sin(turned)
    away[i] = hard * Math.cos(turned)
  }
  return [across, away]
}
