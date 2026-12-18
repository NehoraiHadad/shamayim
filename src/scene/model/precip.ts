import type { WorldState } from '../../world/types'
import { sheetZ } from './cloudSheet'
import { edgeMark } from './edgeMark'
import { fallingOf } from './falling'
import { colourKey, layerKey, skyBoxKey } from './keys'
import { skyAt, skyGeom, type SkyGeom } from './sky'
import { skyGradeOf } from './skyGrade'
import { column, farTilt, inView, NEAR_ALT, planeMarks, precipOf, RAIN_PLANES, shaftOf, SNOW_PLANE, tileMarks, type PrecipState } from './shafts'
import { mixRgb } from './tone'
import type { LayerDesc, SceneBox } from './types'
import { q, tone, whole, WHITE } from './weatherShared'

/** The streaks inside a far curtain, against its own strength: a glint of falling in the mass, not the mass itself. */
const FAR_STREAKS = 0.22

/**
 * Rain or snow from the world's falling banks (sky): the far banks' curtains and the streaks falling in them, the near
 * rain under the banks overhead (sky and land), or the edge mark when no falling bank is in view.
 */
export function precipLayers(world: WorldState, box: SceneBox, geom: SkyGeom = skyGeom(world, box)):
  LayerDesc[] {
  return (['rain', 'snow'] as const).flatMap((phase) => {
    const p = precipOf(world, phase)
    return p ? precipLayersFor(world, box, geom, p) : []
  })
}

function precipLayersFor(world: WorldState, box: SceneBox, geom: SkyGeom, p: PrecipState):
  LayerDesc[] {
  const id = (base: string) => p.precip === 'snow' ? base + '.snow' : base
  const found = fallingOf(world, box, geom, p.precip)
  if (!found) return []
  const { cells: banks, z, speed } = found
  const out: LayerDesc[] = []
  const horizonSky = skyAt(world, box, true)(2)
  const dark = world.night.dark
  const drift = Math.abs(speed) > 0.01 ? { speed, period: geom.period } : {}
  const tilt = Math.tan(p.slant)
  const slantKey = q(p.slant, 0.01)

  // Rain at the eye is seen whichever way the bank's middle lies; the far curtains only when in view.
  const near = banks.filter((f) => f.altitude >= NEAR_ALT)
  const seen = banks.filter((f) => inView(geom, box, f))
  if (!seen.length && !near.length) {
    const edge = edgeMark(world, box, geom, banks, p, horizonSky)
    return edge ? [{ ...edge, id: id(edge.id) }] : []
  }

  // Far curtains, under the banks low on the dome, on the band (they drift with their layer).
  const far = banks.filter((f) => f.altitude < NEAR_ALT)
  if (far.length) {
    const shafts = far.map((f) => shaftOf(world, geom, f, p, horizonSky))
    const top = Math.max(0, Math.floor(Math.min(...shafts.map((s) => s.top)) - 2))
    const bottom = Math.min(box.skyHeight, Math.ceil(geom.horizon + 4))
    // A curtain falls from under its base, in front of the farther part of that base and of the towers behind it.
    const curtainZ = Math.max(z - 0.5, sheetZ.tower + 0.01)
    out.push({ kind: 'shafts', id: id('shafts'), surface: 'sky', z: curtainZ, soft: true, precip: p.precip, shafts, period: geom.period,
      bounds: { x: 0, y: top, w: geom.period, h: Math.max(1, bottom - top) },
      animated: 'speed' in drift ? { mode: 'drift', ...drift } : undefined,
      key: layerKey('shafts', p.precip, skyBoxKey(box, true), geom.period, slantKey,
        shafts.map((s) => [s.id, q(s.x, 0.5), q(s.top, 0.5), q(s.w, 0.5), q(s.lean, 0.5), tone(s.rgb), q(s.alpha, 0.02)])) })
    // The streaks falling inside them: a small tile moved as a pattern over each curtain's core.
    // Snow's tile is larger: a flake's few marks on a small tile repeat as a lattice.
    const tw = whole(p.precip === 'snow' ? 96 : 40, box.dpr), th = whole(p.precip === 'snow' ? 112 : 56, box.dpr)
    const rgb = p.precip === 'rain' ? mixRgb(horizonSky, WHITE, 0.25 * (1 - dark)) : mixRgb(horizonSky, WHITE, 0.6 * (1 - 0.6 * dark))
    const fallV = p.precip === 'rain' ? 80 + 60 * p.strength : 10 + 6 * p.strength
    const lie = farTilt(world, geom, p)
    out.push({ kind: 'fall', id: id('fall.far'), surface: 'sky', z: curtainZ + 0.01, precip: p.precip, slant: lie, rgb,
      marks: tileMarks(`${world.place.id}:fall.far:${p.precip}`, p, tw, th, false), bounds: { x: 0, y: 0, w: tw, h: th },
      animated: { mode: 'fall', ...drift, fall: { vx: fallV * lie, vy: fallV,
        areas: shafts.flatMap((s) => [column(s.x, s.top + 4, s.bottom, s.w * 0.8, s.lean), column(s.x, s.top + 10, s.bottom, s.w * 0.45, s.lean)]),
        alphas: shafts.flatMap((s) => [FAR_STREAKS * s.alpha, FAR_STREAKS * s.alpha]),
        ...(p.precip === 'snow' ? { sway: 1.5, swayPeriod: 4 } : {}) } },
      key: layerKey('fall.far', p.precip, skyBoxKey(box), tw, th, slantKey, q(p.strength, 0.05), tone(rgb)) })
  }

  // Near rain: when a bank is overhead it rains all round, so the rain fills the whole screen, from the top of the sky
  // down past the land (hung from the bank's drawn base, it always began at the same share of the screen's height).
  // Rain falls in three depths (`RAIN_PLANES`): a fine slow veil far off, the rain between, a few long fast streaks at
  // the eye. Each depth has its own speed, so they slide past one another as depth does. Snow keeps one plane: its
  // flakes already carry their depth in their size.
  if (near.length) {
    const behind = skyAt(world, box)(20)
    const bottom = box.skyHeight + box.landHeight
    // The rate is the place's own, so it sets the strength alone: a weak edge cell of a shower that happens to be the one
    // overhead (share 0.09) would leave the rain on the place invisible.
    const planes = p.precip === 'rain' ? RAIN_PLANES : [SNOW_PLANE]
    for (const plane of planes) {
      const tw = whole(plane.tile[0], box.dpr), th = whole(plane.tile[1], box.dpr)
      const lift = p.precip === 'rain' ? 0.45 * plane.light * (1 - dark) : 0.85 * (1 - 0.7 * dark)
      const rgb = mixRgb(behind, WHITE, lift)
      const fallV = plane.speed * (p.precip === 'rain' ? 420 + 260 * p.strength : 30 + 16 * p.strength)
      const marks = planeMarks(`${world.place.id}:fall.near${plane.suffix}:${p.precip}`, p, tw, th, plane)
      const alpha = (p.precip === 'rain' ? 0.16 + 0.34 * p.strength : 0.4 + 0.45 * p.strength) * plane.alpha * p.opacity
      const fall = (surface: 'sky' | 'land') => {
        const dy = surface === 'land' ? box.landTop : 0
        const width = surface === 'land' ? box.width : geom.width
        const lean = tilt * bottom * 0.35, pad = Math.abs(lean) + 2
        // Each area lays the tile at its own offset: two areas of one depth are twice its drops, never the same twice.
        const area = column(width / 2 - lean / 2, -dy, bottom - dy, width + 2 * pad, lean)
        return { vx: fallV * tilt, vy: fallV, areas: Array.from({ length: plane.areas }, () => area),
          alphas: Array.from({ length: plane.areas }, () => alpha), ...(p.precip === 'snow' ? { sway: 3, swayPeriod: 3.2 } : {}) }
      }
      const common = { kind: 'fall' as const, precip: p.precip, slant: tilt, rgb, marks, bounds: { x: 0, y: 0, w: tw, h: th } }
      const colour = skyGradeOf(world, box) ? colourKey(rgb) : tone(rgb)
      const key = (id: string) => layerKey(id, p.precip, tw, th, slantKey, q(p.strength, 0.05), colour, box.dpr)
      const sky = id('fall.near' + plane.suffix), land = id('fall.land' + plane.suffix)
      out.push({ ...common, id: sky, surface: 'sky', z: 11 + plane.z, animated: { mode: 'fall', fall: fall('sky') }, key: key(sky) })
      out.push({ ...common, id: land, surface: 'land', z: 60 + plane.z, animated: { mode: 'fall', fall: fall('land') }, key: key(land) })
    }
  }
  return out
}
