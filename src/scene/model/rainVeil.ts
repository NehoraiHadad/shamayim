import type { WorldState } from '../../world/types'
import { altitudeOf } from '../../world/field/project'
import { hashId } from '../../data/landmarks/hash'
import { sceneStretch } from './cloudCells'
import { RAIN_GREY } from './cloudLight'
import { landBoxKey, layerKey, skyBoxKey } from './keys'
import { skyAt, type SkyGeom } from './sky'
import { mixRgb } from './tone'
import type { LayerDesc, LayerOf, RGB, SceneBox, ShaftDesc } from './types'
import { q, tone, WHITE } from './weatherShared'

/*
 * PROTOTYPE (dev `?rainLook=b|c`, docs/design/RAIN-OVER-LAND.md): rain over the land where the radar sees it.
 * Along each direction of the view the radar's echoes are summed into an optical depth, split at the distances of the
 * land's planes. The sky takes the whole depth as a grey veil hanging from the cloud base; each plane of land takes the
 * depth between the eye and itself (laid `source-atop`, so only land is veiled). Land behind the rain loses contrast,
 * land in front of it keeps it. Drawn with the existing curtain painter (`shafts`): no new layer kind.
 */

/** Extinction per km by radar band (light, rain, heavy): visibility of about 40, 12 and 5 km. Chosen by eye. */
const SIGMA = [0, 0.07, 0.22, 0.55]
const REACH_KM = 80, STEP_DEG = 2.5, CLOUD_BASE_KM = 1.5
/** A veil's top never climbs past this on the dome: rain overhead is the near streaks' and the deck's. */
const TOP_ALT = 26
/** The most a veil hides, by tier: the near ground and the town stay readable in any rain; the sky keeps its clouds. */
const MOST = { near: 0.3, far: 0.6, back: 0.75, sky: 0.5 }

/** The radar band over the place itself (the strongest within ~3 km); 0 without a grid. */
export function radarHere(world: WorldState): number {
  const grid = world.rainLook?.grid
  if (!grid) return 0
  const c = Math.round((grid.size - 1) / 2), r = Math.max(1, Math.round(3 / grid.kmPerCell))
  let best = 0
  for (let y = c - r; y <= c + r; y++) for (let x = c - r; x <= c + r; x++) best = Math.max(best, grid.cells[y * grid.size + x] ?? 0)
  return best
}

const median = (v: readonly number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0

interface Column { x: number; tau: number[]; km: number }

export function rainVeilLayers(world: WorldState, box: SceneBox, geom: SkyGeom): LayerDesc[] {
  const grid = world.rainLook?.grid
  if (!grid || world.preview || world.terrain.status !== 'ready') return []
  const { near, far, back } = world.terrain
  // Tier edges (km): the near plane, the far plane, the back plane; the sky is behind them all.
  const dNear = Math.max(0.5, median(near.distanceKm)), dFar = Math.max(dNear + 1, median(far.distanceKm))
  const dBack = back ? Math.max(dFar + 1, median(back.distanceKm)) : dFar
  const edges = [dNear, dFar, dBack, Infinity]
  const pxPerDeg = world.camera.pxPerDeg * geom.s
  const mid = geom.left + box.width / 2, centre = geom.azimuthAt(mid)
  const half = box.width / 2 / pxPerDeg + 25
  const c = (grid.size - 1) / 2
  const columns: Column[] = []
  for (let d = -half; d <= half; d += STEP_DEG) {
    const az = ((centre + d * world.camera.handed) * Math.PI) / 180
    const east = Math.sin(az), north = Math.cos(az)
    const tau = [0, 0, 0, 0]
    let first = 0
    for (let km = 0.5; km <= REACH_KM; km += 1) {
      const x = Math.round(c + (east * km) / grid.kmPerCell), y = Math.round(c - (north * km) / grid.kmPerCell)
      if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) break
      const band = grid.cells[y * grid.size + x]
      if (!band) continue
      if (!first) first = km
      tau[edges.findIndex((e) => km < e)] += SIGMA[band]
    }
    columns.push({ x: mid + d * pxPerDeg, tau, km: first })
  }
  // Runs of neighbouring wet directions: one veil each.
  const runs: Column[][] = []
  let run: Column[] = []
  for (const col of columns) {
    if (col.km) run.push(col)
    else if (run.length) { runs.push(run); run = [] }
  }
  if (run.length) runs.push(run)
  if (!runs.length) return []

  const dark = world.night.dark
  const horizonSky = skyAt(world, box, true)(2)
  // A far veil is the rain's grey in the low sky's light: paler and lower in contrast than a shower's shaft.
  const rgb: RGB = mixRgb(mixRgb(mixRgb(RAIN_GREY, horizonSky, 0.5), WHITE, 0.06 * (1 - dark)), mixRgb(horizonSky, [0, 0, 0], 0.3), dark)
  const slant = world.rain?.slant ?? Math.atan((world.wind.ms * world.wind.across) / 6)
  const tilt = Math.tan(slant) / sceneStretch(geom, pxPerDeg)
  const bottom = box.landTop + box.landHeight
  const total = (col: Column) => col.tau[0] + col.tau[1] + col.tau[2] + col.tau[3]
  const veils = runs.map((cols, n) => {
    const x0 = cols[0].x, x1 = cols.at(-1)!.x
    const km = Math.max(0.5, median(cols.map((col) => col.km)))
    const top = geom.dome(Math.min(TOP_ALT, altitudeOf(CLOUD_BASE_KM, km)))
    const lean = Math.max(-40, Math.min(40, tilt * (geom.horizon - top) * 0.6))
    const tierTau = [0, 1, 2].map((t) => Math.max(...cols.map((col) => col.tau[t])))
    return { x: (x0 + x1) / 2, top, lean, w: Math.max(24 * geom.s, ((x1 - x0) / 2 + STEP_DEG * pxPerDeg) / 0.8),
      all: Math.max(...cols.map(total)), tierTau, seed: hashId(`${world.place.id}:veil:${n}`) }
  })
  const alphaOf = (tau: number, most: number) => Math.min(most, 1 - Math.exp(-tau))
  const shaft = (v: typeof veils[number], tau: number, most: number, dx: number, dy: number, n: number): ShaftDesc =>
    ({ id: `veil:${n}`, x: v.x - dx, top: v.top - dy, bottom: bottom - dy, w: v.w, lean: v.lean, rgb, alpha: alphaOf(tau, most), seed: v.seed })
  const keyOf = (shafts: ShaftDesc[]) => shafts.map((s) => [q(s.x, 0.5), q(s.top, 0.5), q(s.w, 0.5), q(s.lean, 0.5), tone(s.rgb), q(s.alpha, 0.02)])
  const out: LayerDesc[] = []

  const sky = veils.map((v, n) => shaft(v, v.all, MOST.sky, 0, 0, n)).filter((s) => s.alpha > 0.02)
  if (sky.length) {
    const top = Math.max(0, Math.floor(Math.min(...sky.map((s) => s.top)) - 2))
    out.push({ kind: 'shafts', id: 'veil.sky', surface: 'sky', z: 8.5, soft: true, precip: 'rain', shafts: sky, period: 1e6,
      bounds: { x: 0, y: top, w: geom.width, h: Math.max(1, Math.min(box.skyHeight, bottom) - top) },
      key: layerKey('veil.sky', skyBoxKey(box, true), keyOf(sky)) } satisfies LayerOf<'shafts'>)
  }
  // The land: behind the back plane's face, behind the far plane's, and the air up to the near ground and the town.
  const tiers: [number, number, number][] = [[2, 9.5, MOST.back], [1, 29, MOST.far], [0, 45, MOST.near]]
  for (const [tier, z, most] of tiers) {
    const shafts = veils.map((v, n) => shaft(v, v.tierTau[tier], most, geom.left, box.landTop, n)).filter((s) => s.alpha > 0.02)
    if (!shafts.length) continue
    out.push({ kind: 'shafts', id: `veil.land.${tier}`, surface: 'land', z, soft: true, blend: 'source-atop', precip: 'rain', shafts,
      period: 1e6, bounds: { x: 0, y: 0, w: box.width, h: box.landHeight },
      key: layerKey('veil.land', tier, landBoxKey(box, true), keyOf(shafts)) } satisfies LayerOf<'shafts'>)
  }
  return out
}

/**
 * Look C: where it rains on the place, a low pale band at the near edge (spray and splash lifting off the ground), over
 * the wet ground's darkening and sheen the world already gives.
 */
export function splashLayer(world: WorldState, box: SceneBox): LayerOf<'mist'> | null {
  const here = radarHere(world)
  if (world.rainLook?.look !== 'c' || !here || world.preview) return null
  const dark = world.night.dark
  const rgb = mixRgb(mixRgb(RAIN_GREY, skyAt(world, box, true)(3), 0.6), WHITE, 0.25 * (1 - dark))
  const depth = 10 + 5 * here, top = box.landHeight - depth
  const alpha = [0, 0.22, 0.34, 0.45][here] * (1 - 0.5 * dark)
  const key = layerKey('splash', landBoxKey(box, true), here)
  return { kind: 'mist', id: 'splash', surface: 'land', z: 46, soft: true,
    bands: [{ top, fade: depth * 0.9, bottom: box.landHeight, rgb, alpha, puffs: [] }],
    bounds: { x: 0, y: Math.floor(top - depth), w: box.width, h: Math.ceil(2 * depth) },
    key, light: { key: layerKey(key, tone(rgb)), blend: 'source-over', tint: rgb } }
}
