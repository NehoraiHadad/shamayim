import type { FlightPoint, HighPlane, TrailPuff } from '../../world/life'
import { AHEAD_S, HIGH_STEP_S } from '../../world/lifeAhead'
import { skyDirection } from '../../world/lifeSchedule'
import { smoothstep } from '../../world/ridgeLighting'
import type { WorldState } from '../../world/types'
import { periodDelta } from './anim'
import { layerKey, skyBoxKey } from './keys'
import { cruiseFar, openTrack, poseTrack, RAD } from './lifeTracks'
import { skyAt, type SkyGeom } from './sky'
import { tangentScale } from './tangent'
import { mixRgb } from './tone'
import { TRAIL_DRIFT_STEP_S, type TrailProjection } from './contrailMotion'
import type { LayerOf, LifeClock, Pt, RGB, SceneBox } from './types'

export function contrailLayer(world: WorldState, box: SceneBox, geom: SkyGeom, plane: HighPlane, life: LifeClock,
  lightAt: RGB, shown: number): LayerOf<'contrail'> | null {
  if (!plane.persists) return null
  // Every puff is laid where it is on the dome, as the plane is (`highPose`): the trail is the plane's own path behind it,
  // its curve on the panorama the path's curve, each puff staying where the upper wind carries it. (A trail fitted rigidly
  // to its head swung round the plane as the head's way turned over the top of its arc: unseen at real speed, a clock
  // hand at the paced one.) Unwrapped round the crossing's centre, so a trail never jumps the panorama's seam.
  const { centre } = plane.crossing
  const cx = geom.x(skyDirection(centre.e, centre.n, centre.up).azimuth), period = geom.azimuthRange.period
  type Direction = ReturnType<typeof skyDirection>
  const onDome = (p: FlightPoint, d: Direction = skyDirection(p.e, p.n, p.up)): Pt =>
    [cx + periodDelta(geom.x(d.azimuth) - cx, period), geom.dome(d.altitude)]
  const optics = (p: FlightPoint, d: Direction = skyDirection(p.e, p.n, p.up)) => ({
    // Small-angle width in sky px per metre, increased by 40% for legibility (see the 0.6–10 px clamp at lay time).
    widthPerM: tangentScale(world, geom, d.altitude) * 1.4 / (d.km * 1000 * RAD),
    // Light and haze follow the shown minute. Their opacity step for matching fixture puffs was at most 0.00063.
    visibility: shown * (1 - 0.6 * world.air.fade(d.km * 0.35)) * smoothstep(0.5, 4, d.altitude) * cruiseFar(Math.hypot(p.e, p.n)),
  })
  const puffAt = (puff: TrailPuff, t: number): TrailProjection | null => {
    // Advected in km before projection, so differential perspective is kept; one direction serves its place and its look.
    const p = { e: puff.e + plane.driftE * t, n: puff.n + plane.driftN * t, up: puff.up }
    const d = skyDirection(p.e, p.n, p.up)
    return { point: onDome(p, d), ...optics(p, d) }
  }
  const puffs = [...plane.trail, ...(plane.futureTrail ?? [])].flatMap((puff) => {
    if (puff.liveTip) return []
    const samples = Array.from({ length: AHEAD_S / TRAIL_DRIFT_STEP_S + 1 }, (_, k) => puffAt(puff, k * TRAIL_DRIFT_STEP_S))
    if (!samples.every((sample) => sample !== null)) return []
    return [{ samples, seed: puff.seed, ageS: puff.ageS - (puff.inS ?? 0) }]
  })
  if (!puffs.length) return null

  const heads = (plane.samples ?? [plane.plane]).map((p) => p ?? plane.crossing.end)
  // The layer is laid as painted (its puffs are in surface px); its head is the plane's own dome path.
  const still = { x: 0, y: 0, scale: 1, turn: 0, alpha: 1 }
  const flight = poseTrack(heads.map(() => still), life, undefined, HIGH_STEP_S)
  const directions = plane.plane ? heads.map((p) => skyDirection(p.e, p.n, p.up)) : []
  const head = plane.plane ? openTrack(heads.map((p, i) => onDome(p, directions[i])), life, HIGH_STEP_S) : null
  flight.coarse = true
  if (head) {
    const looks = heads.map((p, i) => optics(p, directions[i]))
    head.scale = looks.map((look) => look.widthPerM)
    head.alpha = looks.map((look) => look.visibility)
  }

  const { e, n, up } = plane.crossing.centre
  const behind = skyAt(world, box, true)(skyDirection(e, n, up).altitude)
  const id = `contrail.${plane.id}`
  return { kind: 'contrail', id, surface: 'sky', z: 6.1, bounds: { x: 0, y: 0, w: geom.width, h: geom.horizon },
    rgb: mixRgb(lightAt, behind, 0.15), shade: mixRgb(behind, [0.55, 0.58, 0.66], 0.3),
    key: layerKey(id, skyBoxKey(box, true)), placed: still, animated: { mode: 'settle', flight },
    trail: { puffs, head, lifeS: plane.lifeS, spreadM: plane.spreadM, endInS: plane.trailEndInS ?? Infinity } }
}
