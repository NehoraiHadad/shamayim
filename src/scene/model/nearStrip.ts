//# allFunctionsCalledOnLoad
import { COVER, COVER_WATER } from '../../data/land/grid'
import { EARTH_R_KM, EYE_M, RAY_DISTANCES, REFRACTION_K } from '../../data/terrain/panorama'
import type { NearBand } from '../../world/landLiving'
import { spanDeg } from '../../domain/camera'
import { SCENE_W } from '../../world/sceneBox'
import type { RGB, WorldState } from '../../world/types'
import { fractal } from '../paint/shared/base/core'
import { sampleBandAtKm } from './landPalette'
import { angleAt } from './waterSurface'
import type { SceneBox } from './types'

/*
 * The ground nearer than the panorama's first ring, as the foreground strip under the modelled land shows it (`sceneBox.ts`):
 * in each column (a bearing) and row (a depression below eye level on the land's own angle scale), the point of the ground
 * the line of sight meets, from the near ground's own heights and cover (`LandRayColumn.nearBands`). Where the ground is
 * flat the rows step toward the eye as a flat plain recedes; where it rises in front of the eye (a village on a hillside)
 * they show a slope close by; where it falls away (a hilltop) they pass over the brow and meet the ground below, past the
 * first ring, on the panorama's own profile. Its cover and colour are the ground's there, never the foot's carried down.
 * Pure data of the land (not the hour): the light on it is the plane's (`planeLight.ts`, `nearStripLight`).
 */

/** The strip's grid: columns every this many px of the box (at least `MIN_COLS`), rows every `ROW` px. */
const COL_PX = 5, MIN_COLS = 32, ROW = 2
/** How far (px) over the modelled land's foot the grid starts: the strip's seam blends over those rows. */
export const STRIP_SEAM = 4
/** Curvature with refraction (m per km²), as the panorama counts it. */
const CURVATURE = 1000 * (1 - REFRACTION_K) / (2 * EARTH_R_KM)
const RAD = Math.PI / 180
/**
 * The cover grid is read in cells of tens of metres, its edges straight: where one lies on the ground is not known closer
 * than a cell. Each node reads it at its ground point moved by a noise on the ground (m: `WARP_M` and `WARP_PART` of its
 * distance, over features `WARP_SIZE_M` and that share of the distance), so a cover gives way to the next along an
 * irregular edge a few metres wide, never along a ray's bearing.
 */
const WARP_M = 2.5, WARP_PART = 0.22, WARP_SIZE_M = 7, WARP_SIZE_PART = 0.15, WARP_SEED = 9137
/** And over how wide (m, and a share of its distance) a cover gives way to the next: the ground read about the point. */
const BLUR_M = 1.2, BLUR_PART = 0.07

/** The strip's ground, node by node (row-major, `cols` across the box's width, `rows` from `y0` every `dy` px). */
export interface NearStripForm {
  cols: number; rows: number; y0: number; dy: number
  /** Metres from the eye to the ground seen at each node. */
  dist: Float32Array
  /** The ground's rise away from the eye there (m per m: + a face turned to the eye) and across the view (m per m, + rising right). */
  ahead: Float32Array; across: Float32Array
  /** Its cover class (`data/land/grid.ts` COVER; 0 where unknown) and light-free albedo (sRGB bytes, three a node). */
  cover: Uint8Array; albedo: Uint8Array
  /** The view's breadth a box px (rad): a metre across at distance d is 1 / (d · radPerPx) px. */
  radPerPx: number
}

interface Profile { m: number[]; rise: number[] }

const forms = new WeakMap<WorldState['land'], WeakMap<WorldState['terrain'], Map<string, NearStripForm>>>()

/** The strip's ground for the box (from the land's foot `top` to its bottom), kept with the land and the terrain. */
export function nearStripForm(world: WorldState, box: SceneBox, top: number): NearStripForm {
  let byTerrain = forms.get(world.land)
  if (!byTerrain) forms.set(world.land, byTerrain = new WeakMap())
  let byBox = byTerrain.get(world.terrain)
  if (!byBox) byTerrain.set(world.terrain, byBox = new Map())
  const key = `${box.width}:${box.landHeight}:${top}:${world.relief.horizonY}`
  let form = byBox.get(key)
  if (!form) {
    if (byBox.size > 6) byBox.clear()
    byBox.set(key, form = buildForm(world, box, top))
  }
  return form
}

function buildForm(world: WorldState, box: SceneBox, top: number): NearStripForm {
  const cols = Math.max(MIN_COLS, Math.ceil(box.width / COL_PX) + 1), y0 = top - STRIP_SEAM
  const rows = Math.max(2, Math.ceil((box.landHeight - y0) / ROW) + 1)
  const n = cols * rows
  const dist = new Float32Array(n), ahead = new Float32Array(n), across = new Float32Array(n)
  const cover = new Uint8Array(n), albedo = new Uint8Array(n * 3)
  const rays = world.land.rays, nRays = rays.length
  const profiles = rays.map((ray) => profileOf(ray.nearBands))
  // Each row's depression below eye level (deg), and its sight line's fall (m per m).
  const fall = Array.from({ length: rows }, (_, r) => Math.tan(Math.max(0.05, -angleAt(world, y0 + r * ROW)) * RAD))
  // The rays' bearings apart (rad), for the slope across.
  const spread = nRays > 1 ? Math.abs(rays[1].azimuth - rays[0].azimuth + 540) % 360 - 180 : 6
  const apart = Math.max(0.5, Math.abs(spread)) * RAD
  // The view's breadth (rad) the rays span, and each ray's own soil (for its built ground's yards).
  const span = spanDeg(world.camera) * RAD, soils = withPlaceSoil(rays.map((ray) => soilOf(ray.nearBands)))
  for (let c = 0; c < cols; c++) {
    const frac = cols > 1 ? c / (cols - 1) : 0.5, at = frac * Math.max(0, nRays - 1)
    const i0 = Math.floor(at), i1 = Math.min(nRays - 1, i0 + 1), t = at - i0
    const near = profiles[i0] && profiles[i1] ? blend(profiles[i0]!, profiles[i1]!, t) : profiles[i0] ?? profiles[i1] ?? null
    const ref = frac * SCENE_W
    // The ground beyond the first ring on this bearing, from the panorama's profile (relative to the eye, curvature taken off).
    const beyond = (km: number) => {
      const h = world.terrain.groundAt?.(ref, km)
      return h === null || h === undefined || !Number.isFinite(h) ? null : h - CURVATURE * km * km
    }
    for (let r = 0; r < rows; r++) {
      const k = r * cols + c
      const hit = sight(near, beyond, fall[r])
      dist[k] = hit.m
      ahead[k] = hit.slope
      // Across: the two neighbouring rays' ground at the same distance, over the arc between them.
      const left = profiles[i0], right = profiles[i1]
      across[k] = hit.m <= RAY_DISTANCES[0] * 1000 && left && right && i1 > i0
        ? clampSlope((riseAt(right, hit.m) - riseAt(left, hit.m)) / Math.max(1, hit.m * apart)) : 0
      // The ground point (m across, m out), moved by the warp, read back as a fractional ray and a distance.
      const th = (frac - 0.5) * span, gx = hit.m * Math.sin(th), gy = hit.m * Math.cos(th)
      const amp = WARP_M + WARP_PART * hit.m, size = WARP_SIZE_M + WARP_SIZE_PART * hit.m
      const wx = gx + 2 * amp * (fractal(WARP_SEED, gx, gy, 1 / size, 1 / size, 3) - 0.5)
      const wy = gy + 2 * amp * (fractal(WARP_SEED + 17, gx, gy, 1 / size, 1 / size, 3) - 0.5)
      const ground = hit.m <= RAY_DISTANCES[0] * 1000 ? softGround(world, wx, wy, span, soils, BLUR_M + BLUR_PART * hit.m) : groundAt(world, at, hit.m, soils)
      cover[k] = ground.cover
      for (let ch = 0; ch < 3; ch++) albedo[k * 3 + ch] = Math.round(255 * Math.min(1, Math.max(0, ground.albedo[ch])))
    }
  }
  return { cols, rows, y0, dy: ROW, dist, ahead, across, cover, albedo, radPerPx: spanDeg(world.camera) * RAD / Math.max(1, box.width) }
}

/**
 * The ground about a point (m across, m out) as the warp leaves it: its albedo the mean of five reads (the point and four
 * about it, `blur` m off), its cover the one most of them hold.
 */
function softGround(world: WorldState, gx: number, gy: number, span: number, soils: (RGB | null)[], blur: number): { cover: number; albedo: RGB } {
  const nRays = world.land.rays.length, albedo: [number, number, number] = [0, 0, 0], held = new Map<number, number>()
  for (const [dx, dy, w] of [[0, 0, 2], [blur, 0, 1], [-blur, 0, 1], [0, blur, 1], [0, -blur, 1]] as const) {
    const x = gx + dx, y = gy + dy, m = Math.max(1, Math.hypot(x, y))
    const at = Math.max(0, Math.min(nRays - 1, (Math.atan2(x, y) / span + 0.5) * (nRays - 1)))
    const g = groundAt(world, at, m, soils)
    for (let ch = 0; ch < 3; ch++) albedo[ch] += g.albedo[ch] * w / 6
    held.set(g.cover, (held.get(g.cover) ?? 0) + w)
  }
  let cover = 0, most = -1
  for (const [c, weight] of held) if (weight > most) { most = weight; cover = c }
  return { cover, albedo }
}

const clampSlope = (v: number) => Math.max(-1.5, Math.min(1.5, v))

/** A ray's near ground as distances (m) and heights against the eye (m), from the eye's own feet out to the first ring. */
function profileOf(bands: readonly NearBand[] | undefined): Profile | null {
  if (!bands?.length) return null
  return { m: [0, ...bands.map((b) => b.distanceM)], rise: [-EYE_M, ...bands.map((b) => b.riseM)] }
}

/** Two rays' profiles (on the same distances) mixed. */
function blend(a: Profile, b: Profile, t: number): Profile {
  return { m: a.m, rise: a.rise.map((v, i) => v + ((b.rise[i] ?? v) - v) * t) }
}

function riseAt(p: Profile, m: number): number {
  const { m: ms, rise } = p
  if (m >= ms[ms.length - 1]) return rise[rise.length - 1]
  let i = 1
  while (ms[i] < m) i++
  return rise[i - 1] + (rise[i] - rise[i - 1]) * (m - ms[i - 1]) / (ms[i] - ms[i - 1])
}

/**
 * Where a line of sight falling `fall` m per m first meets the ground: over the near profile (linear between its points),
 * then over the panorama's rays past the first ring. Its distance (m) and the ground's rise away from the eye there.
 */
function sight(near: Profile | null, beyond: (km: number) => number | null, fall: number): { m: number; slope: number } {
  const ring = RAY_DISTANCES[0] * 1000
  // Without the near ground known, a level ground at the eye's feet out to the ring.
  const p = near ?? { m: [0, ring], rise: [-EYE_M, beyond(RAY_DISTANCES[0]) ?? -EYE_M] }
  for (let i = 1; i < p.m.length; i++) {
    const ma = p.m[i - 1], mb = p.m[i], ga = p.rise[i - 1] + fall * ma, gb = p.rise[i] + fall * mb
    if (gb >= 0) {
      const slope = (p.rise[i] - p.rise[i - 1]) / Math.max(1e-6, mb - ma)
      return { m: ga >= 0 ? ma : ma + (mb - ma) * (-ga) / Math.max(1e-9, gb - ga), slope: clampSlope(slope) }
    }
  }
  // Over the brow: the panorama's ground past the first ring.
  let ma = ring, ga = p.rise[p.rise.length - 1] + fall * ring, ha = p.rise[p.rise.length - 1]
  for (let j = 1; j < RAY_DISTANCES.length; j++) {
    const km = RAY_DISTANCES[j], h = beyond(km)
    if (h === null) continue
    const mb = km * 1000, gb = h + fall * mb
    if (gb >= 0) return { m: ma + (mb - ma) * (-ga) / Math.max(1e-9, gb - ga), slope: clampSlope((h - ha) / (mb - ma)) }
    ma = mb; ga = gb; ha = h
  }
  return { m: ma, slope: 0 }
}

/**
 * The cover class and light-free albedo (sRGB 0…1) of the ground on the rays at `at` (fractional ray), `m` metres out: the
 * albedo mixed between the two rays and the two points read either side (where a cell's edge lies between them is not
 * known closer than that), the class the nearest corner's.
 */
function groundAt(world: WorldState, at: number, m: number, soils: (RGB | null)[]): { cover: number; albedo: RGB } {
  const rays = world.land.rays, i0 = Math.max(0, Math.min(rays.length - 1, Math.floor(at))), i1 = Math.min(rays.length - 1, i0 + 1)
  const t = Math.min(1, Math.max(0, at - i0)), b0 = rays[i0]?.nearBands, b1 = rays[i1]?.nearBands
  if (b0?.length && b1?.length && m <= b0[b0.length - 1].distanceM) {
    // The two points read either side of m (by the ratio of distances: the points are spaced so).
    let j = 0
    while (j < b0.length - 1 && b0[j + 1].distanceM < m) j++
    const j1 = Math.min(b0.length - 1, j + 1), lo = b0[j].distanceM, hi = b0[j1].distanceM
    const u = hi > lo ? Math.min(1, Math.max(0, Math.log(Math.max(lo, m) / lo) / Math.log(hi / lo))) : 0
    const corners: [NearBand, number][] = [[b0[j], (1 - t) * (1 - u)], [b0[j1], (1 - t) * u], [b1[j], t * (1 - u)], [b1[j1], t * u]]
    const albedo: [number, number, number] = [0, 0, 0], held = new Map<number, number>()
    const soil = soils[t < 0.5 ? i0 : i1] ?? soils[i0] ?? soils[i1] ?? null
    for (const [band, weight] of corners) {
      const seen = band.cover === COVER_WATER ? WATER : band.albedo ?? fallbackAlbedo(world, at)
      const own = band.cover === COVER_TREE ? underCanopy(seen) : band.cover === COVER_BUILT ? yards(seen, soil) : seen
      for (let ch = 0; ch < 3; ch++) albedo[ch] += own[ch] * weight
      const c = Math.max(0, band.cover ?? 0)
      held.set(c, (held.get(c) ?? 0) + weight)
    }
    let cover = 0, most = -1
    for (const [c, weight] of held) if (weight > most) { most = weight; cover = c }
    return { cover, albedo }
  }
  // Past the first ring (over a brow) the rays' own bands, as the plane colours them.
  const ray = rays[Math.round(at)] ?? rays[i0]
  const band = ray?.bands.reduce((a, b) => (Math.abs(b.distanceM - m) < Math.abs(a.distanceM - m) ? b : a))
  return { cover: band?.sample.cover ?? 0, albedo: sampleBandAtKm(world.land, at, m / 1000).albedo }
}

const COVER_TREE = COVER.indexOf('tree'), COVER_BUILT = COVER.indexOf('built')
/**
 * A ray's open soil near the eye: the mean albedo of its points neither built, tree, water nor unknown (null where it
 * has none). A village's ground at the eye's feet is its yards, paths and packed earth, of this soil, more than its roofs.
 */
function soilOf(bands: readonly NearBand[] | undefined): RGB | null {
  if (!bands) return null
  const sum = [0, 0, 0]
  let count = 0
  for (const b of bands) {
    if (!b.albedo || b.cover === null || b.cover === COVER_BUILT || b.cover === COVER_TREE || b.cover === COVER_WATER) continue
    for (let ch = 0; ch < 3; ch++) sum[ch] += b.albedo[ch]
    count++
  }
  return count ? sum.map((v) => v / count) as unknown as RGB : null
}
/** Rays with no open soil of their own take the mean of the others' (the place's soil). */
function withPlaceSoil(soils: (RGB | null)[]): (RGB | null)[] {
  const known = soils.filter((s): s is RGB => s !== null)
  if (!known.length) return soils
  const mean = [0, 1, 2].map((ch) => known.reduce((a, s) => a + s[ch], 0) / known.length) as unknown as RGB
  return soils.map((s) => s ?? mean)
}
/** Built ground seen at the eye's feet: its yards and paths, mostly the place's soil (packed a little paler), some of the built albedo. */
const YARD_SOIL = 0.55, PACKED = 1.04, PACKED_SOIL: RGB = [0.5, 0.43, 0.34]
function yards(built: RGB, soil: RGB | null): RGB {
  const s = soil ?? PACKED_SOIL
  return [0, 1, 2].map((ch) => Math.min(1, (built[ch] * (1 - YARD_SOIL) + s[ch] * YARD_SOIL) * PACKED)) as unknown as RGB
}
/**
 * Under a tree cover the eye at its height sees the floor between the trunks, in the canopy's shade, not the crowns' tops
 * the satellite sees: their colour darkened and greyed toward the litter's.
 */
const CANOPY_SHADE = 0.82, CANOPY_GREY = 0.25
function underCanopy([r, g, b]: RGB): RGB {
  const mean = (r + g + b) / 3
  return [r, g, b].map((v) => CANOPY_SHADE * (v + (mean * 1.05 - v) * CANOPY_GREY)) as unknown as RGB
}

/** Open water's light-free colour (sRGB): dark, the sky it mirrors is the light's to give. */
const WATER: RGB = [0.16, 0.22, 0.25]

/** Where the near ground's class is not known: the near footprint's colour (as the plane's foot has it). */
function fallbackAlbedo(world: WorldState, at: number): RGB {
  return sampleBandAtKm(world.land, at, RAY_DISTANCES[0]).albedo
}
