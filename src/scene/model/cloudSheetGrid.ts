import { groundRangeAt } from '../../world/field/project'
import { CELLULAR_COLUMNS, CELLULAR_LOW_EDGE, CELLULAR_LOW_POWER, CELLULAR_LOW_ROWS } from '../../world/field/cells'
import { unit } from '../../world/field/genus'
import { transmitAlong, type FieldSnapshot } from '../../world/field/transmit'
import type { FieldLayer, Genus } from '../../world/field/types'
import type { WorldState } from '../../world/types'
import { DOME_ALT, squeezeAt } from './dome'
import type { SkyGeom } from './sky'
import type { LayerOf } from './types'

const RAD = Math.PI / 180
/**
 * N3h: elevation intervals of a cellular sheet, 48 over 5–30° and 12 under 5°, and over 30° its 12 each split in
 * `OVERHEAD_FINE`: a low heap overhead is near (half a km under a 0.6 km base) and the N3h dozen gave it four rows, a
 * blocky blur. The split rows fall between the N3h ones (every `OVERHEAD_FINE`th is one of them).
 */
export const OVERHEAD_FINE = 2, OVERHEAD_ROWS = 12 * OVERHEAD_FINE
const CELLULAR_ROWS = 60 + OVERHEAD_ROWS, OVERHEAD_ALT = 30

/** As painted, the sheet interpolates between ray centres on non-uniform elevation rows. */
export function sheetAlphaAt({ xs, ys, alpha }: LayerOf<'cloudSheet'>, x: number, y: number) {
  if (x < xs[0] || x > xs[xs.length - 1] || y < ys[0] || y > ys[ys.length - 1]) return 0
  const column = (x - xs[0]) / (xs[1] - xs[0])
  const col = Math.min(xs.length - 2, Math.floor(column))
  const row = ys.findIndex(centre => centre >= y && centre > ys[0]) - 1
  const fx = column - col, fy = (y - ys[row]) / (ys[row + 1] - ys[row])
  const at = (r: number) => {
    const i = r * xs.length + col
    return ((1 - fx) * Math.round(255 * alpha[i]) + fx * Math.round(255 * alpha[i + 1])) / 255
  }
  const top = at(row)
  return top + fy * (at(row + 1) - top)
}

export interface Grid {
  xs: number[]
  ys: number[]
  altitudes: number[]
  ranges: number[]
  /** Per column: the unit look of its bearing as the horizon row shows it. */
  east: number[]
  north: number[]
  /** Per row: the share of the view's bearings it is drawn over (`squeezeAt`), about the sky x `centre`. */
  squeeze: number[]
  centre: number
  /** Per node: the unit look it shows (its column's bearing narrowed by its row's squeeze). */
  eastAt: number[]
  northAt: number[]
  alpha: number[]
  tone: number[]
  tau: number[]
  texture: number[]
  weights: number[]
  path: number[]
  slant: number[]
  detail: number[]
  expected: number[]
  fade: number[]
  facing: number[]
  /** The view's bearings the squeezed rows were turned for (`azimuthAt` at both edges, the centre, the columns), and each
   *  row's squeeze its `eastAt`/`northAt` hold: a row whose squeeze and bearings are unchanged keeps them. */
  bearingKey: string
  rowSqueeze: number[]
}

const scratch = new Map<string, Grid>()

export function gridFor(place: string, layer: FieldLayer, geom: SkyGeom, height: number, genus: Genus) {
  const key = `${place}:${layer.lattice}`
  let grid = scratch.get(key)
  if (!grid) {
    grid = {
      xs: [], ys: [], altitudes: [], ranges: [], east: [], north: [], squeeze: [], centre: 0, eastAt: [], northAt: [], alpha: [], tone: [],
      tau: [], texture: [], weights: [], path: [], slant: [], detail: [], expected: [], fade: [], facing: [],
      bearingKey: '', rowSqueeze: [],
    }
    if (scratch.size >= 32) scratch.delete(scratch.keys().next().value!)
    scratch.set(key, grid)
  }
  const { xs, ys, altitudes, ranges, east, north, alpha, tone } = grid
  // Broad St/Cs structures need half the angular resolution of cellular Sc/Ac.
  const broad = genus === 'st' || genus === 'cs'
  const cellular = genus === 'sc' || genus === 'ac'
  // N3h resolves Sc/Ac elements with 144 azimuth rays and its elevation intervals.
  const cols = cellular ? CELLULAR_COLUMNS : broad ? 24 : 48
  const targetRows = cellular ? CELLULAR_ROWS : broad ? 12 : 24
  xs.length = east.length = north.length = cols
  for (let i = 0; i < cols; i++) {
    const x = xs[i] = i * geom.width / (cols - 1)
    const az = geom.azimuthAt(x) * RAD
    east[i] = Math.sin(az)
    north[i] = Math.cos(az)
  }
  const count = targetRows + 1
  // The rows whose altitude is known, as they are set in degrees.
  let known = 0
  if (cellular) {
    // From the overhead rows to the join by the degree, as the dome's scale changes there, and from the join compressed
    // towards 5°, where one scene pixel covers a larger radial distance. At 30° a cell is twice as far as overhead
    // (1 / sin 30°): the rows there are half as deep as at the zenith (the power gives 1 to 2.3).
    const join = geom.dome(DOME_ALT), lowEdge = geom.dome(CELLULAR_LOW_EDGE), byDegree = OVERHEAD_ALT - DOME_ALT
    for (const [top, bottom, intervals, power] of [[90, OVERHEAD_ALT, OVERHEAD_ROWS, 1.25], [OVERHEAD_ALT, DOME_ALT, byDegree, 1]]) {
      for (let i = 0; i < intervals; i++) {
        altitudes[known] = bottom + (top - bottom) * (1 - i / intervals) ** power
        ys[known] = geom.dome(altitudes[known++])
      }
    }
    let row = known
    for (const [top, bottom, intervals, power] of [[join, lowEdge, CELLULAR_ROWS - known - CELLULAR_LOW_ROWS, 3],
      [lowEdge, geom.horizon, CELLULAR_LOW_ROWS, CELLULAR_LOW_POWER]]) {
      for (let i = 0; i < intervals; i++) ys[row++] = bottom - (bottom - top) * (1 - i / intervals) ** power
    }
    ys[0] = 0
    ys[count - 1] = geom.horizon
  } else {
    // Broad decks retain the established geometric spacing.
    const ratio = 4 ** (1 / targetRows)
    let gap = geom.horizon * (ratio - 1) / 3
    ys[count - 1] = geom.horizon
    for (let i = count - 2; i > 0; i--) {
      ys[i] = ys[i + 1] - gap
      gap *= ratio
    }
    ys[0] = 0
  }
  const { squeeze, eastAt, northAt, rowSqueeze } = grid
  const centre = grid.centre = geom.azimuthRange.min + geom.azimuthRange.period / 2
  // A row's bearings follow from its squeeze and the view's (a linear map of x): kept while both are, as from minute to minute.
  const bearingKey = `${cols}:${geom.width}:${centre}:${geom.azimuthAt(0)}:${geom.azimuthAt(geom.width)}`
  if (grid.bearingKey !== bearingKey) {
    grid.bearingKey = bearingKey
    rowSqueeze.length = 0
  }
  for (let i = 0; i < count; i++) {
    if (i >= known) altitudes[i] = geom.domeAltitudeAt(ys[i])
    ranges[i] = groundRangeAt(height, altitudes[i])
    const s = squeeze[i] = squeezeAt(altitudes[i])
    if (rowSqueeze[i] === s) continue
    rowSqueeze[i] = s
    for (let col = 0; col < cols; col++) {
      const n = i * cols + col
      if (s === 1) {
        eastAt[n] = east[col]
        northAt[n] = north[col]
        continue
      }
      const az = geom.azimuthAt(centre + (xs[col] - centre) * s) * RAD
      eastAt[n] = Math.sin(az)
      northAt[n] = Math.cos(az)
    }
  }
  ys.length = altitudes.length = ranges.length = squeeze.length = count
  alpha.length = tone.length = eastAt.length = northAt.length = count * cols
  return grid
}

export function sheetFootprint(ranges: number[], row: number, angularStep: number, squeeze = 1) {
  const range = ranges[row]
  return Math.max(range * angularStep * squeeze, range - (ranges[row - 1] ?? range), (ranges[row + 1] ?? range) - range)
}

/**
 * The node under the sun as it is drawn (its true bearing, its altitude on the relief, as the bodies stand), and what the
 * sun's own ray lets through: the disc and the land's light read the same cloud there. Taken at the sun's place in the dome
 * instead, it opened a soft lone hole in a deck far over the drawn sun, the sky's light showing through it.
 */
export function solarTexel(world: WorldState, geom: SkyGeom, snapshot: FieldSnapshot[number], grid: Grid, angularStep: number) {
  const { xs, ys, east, north, facing, path } = grid
  const { azimuth, altitude } = world.bodies.sun
  const sunEast = Math.sin(azimuth * RAD), sunNorth = Math.cos(azimuth * RAD)
  let col = 0, row = 0
  for (let i = 0; i < xs.length; i++) {
    // A broad cosine lobe models the visible forward-scattering lift.
    facing[i] = unit(0.5 + 0.5 * (sunEast * east[i] + sunNorth * north[i])) ** 6
    if (facing[i] > facing[col]) col = i
  }
  const field = world.cloudField?.field
  if (!field || !(altitude > 0)) return null
  const y = geom.y(altitude)
  for (let i = 1; i < ys.length; i++) if (Math.abs(ys[i] - y) < Math.abs(ys[row] - y)) row = i
  if (!path[row]) return null
  const angle = Math.acos(2 * unit(0.5 + 0.5 * (sunEast * east[col] + sunNorth * north[col])) - 1)
  const neighbor = ys[row + (y < ys[row] ? -1 : 1)]
  const spacing = Math.abs(ys[row] - (neighbor ?? ys[row + 1] ?? ys[row - 1]))
  const offset = Math.abs(ys[row] - y)
  // Feather the resolved chord within half a texel, so crossing a grid
  // boundary fades out one solar sample before fading in its neighbor.
  const weight = unit(1 - 2 * angle / angularStep) * (offset ? unit(1 - 2 * offset / spacing) : 1)
  return weight ? { index: row * xs.length + col, weight,
    opacity: 1 - transmitAlong(field, [snapshot], azimuth, altitude) } : null
}
