import { fieldCell, RANGES, reachG, visitCells } from './cells'
import { smoothstep } from './genus'
import { clumpAt, dayStart } from './handover'
import { expectedClumpSampler, LATTICES, maxRadius } from './lattice'
import { lambdaOf } from './occupancy'
import { rasterRange } from './footprint'
import { rasterNodes } from './rasterNodes'
import type { CloudField, FieldCell, FieldLayer, Lattice } from './types'

export { farStrips } from './farDensity'
export { shadowTau } from './shadowTau'
export { cellTauAt, footprintDistance, rasterRange } from './footprint'

/** Index near cells and read optical depth at world x/y in km. t is in minutes. */
export function densityGrid(field: CloudField, lattice: Lattice, cx: number, cy: number, radiusKm: number, t = field.t) {
  return rasterize(field, lattice, cx, cy, radiusKm, t)
}

/** Collect drawable cells and build the density grid with one visit to this layer. */
export function layerSnapshot(field: CloudField, lattice: Lattice, cx: number, cy: number, radiusKm: number, t = field.t,
  extra: readonly FieldCell[] = []) {
  const cells: FieldCell[] = []
  const densityGrid = rasterize(field, lattice, cx, cy, radiusKm, t, cells, extra)
  const layer = field.layers.find(item => item.lattice === lattice)
  return { cells, densityGrid, layer, heightKm: layer ? planeOf(layer) : 0 }
}

/**
 * The height (km) a layer is drawn at, as one sheet. Separate clouds of the low and middle lattices stand on their
 * condensation level, as the towers do; a closing deck shows no base rim, and is read at the middle of its slab. Between a
 * half and four fifths of the sky covered (broken, WMO 5–7 oktas) the one goes over into the other.
 */
function planeOf({ lattice, cover, baseKm, meanVKm }: FieldLayer) {
  return baseKm + meanVKm / 2 * (lattice === 'low' || lattice === 'mid' ? smoothstep(0.5, 0.8, cover) : 1)
}

function rasterize(field: CloudField, lattice: Lattice, cx: number, cy: number, radiusKm: number, t: number,
  cells?: FieldCell[], extra: readonly FieldCell[] = []) {
  const layer = field.layers.find(item => item.lattice === lattice)
  if (!layer || !layer.cover || radiusKm < 0) {
    const floor = () => layer?.floorTau ?? 0
    return { tauAt: floor, resolvedTauAt: floor, expectedTauAt: floor, queryRadius: radiusKm, cellAt: () => undefined, rayDepthAt: () => 0, rayCells: () => new Set<FieldCell>(), rayRange: 0, meanRayDepth: () => 0 }
  }
  const dt = t - field.t
  const { vel } = (dt && layer.motionAt ? layer.motionAt(t) : layer)
  const range = rasterRange(layer)
  const radius = Math.min(radiusKm, range)
  const fadeStart = range * 0.85
  const drawRadius = cells ? Math.min(radiusKm, RANGES[lattice][0]) : 0
  const pitch = LATTICES[lattice].pitch
  // Use fewer bins across the cellular raster. Each bin stores footprint
  // references, and queries still evaluate the same continuous kernel.
  const step = lattice === 'low' || lattice === 'mid' ? 2 * pitch : pitch
  const left = cx - radius
  const bottom = cy - radius
  const width = Math.floor(2 * radius / step) + 1
  const angle = Math.atan2(vel[0], vel[1])
  const sin = Math.sin(angle), cos = Math.cos(angle)
  // Expand the rotated ellipse into a quadratic in the east coordinate.
  const a = lattice === 'high' ? sin * sin + 9 * cos * cos : 1
  const b = lattice === 'high' ? -8 * sin * cos : 0
  const c = lattice === 'high' ? cos * cos + 9 * sin * sin : 1
  const grid = rasterNodes(left, bottom, width, width, step, a, b, c)
  const rasterVisit = radius + maxRadius(lattice) * reachG(layer)
  const fadeStartSquared = fadeStart ** 2
  const expectedFromSquared = range ** 2
  const querySquared = radiusKm ** 2
  const rasterSquared = radius ** 2
  const { floorTau: floor, baseKm, meanVKm } = layer
  const drawRadiusSquared = drawRadius ** 2
  const day = layer.dayMotion ? dayStart(t) : undefined
  visitCells(field, lattice, cx, cy, Math.max(drawRadius, rasterVisit), dt,
    (siteI, siteJ, x, y, r, base, v, tau, share, seed, genus, rank, axis, materialized) => {
      const distanceSquared = (x - cx) ** 2 + (y - cy) ** 2
      const draw = cells && distanceSquared <= drawRadiusSquared
      const sample = distanceSquared <= (radius + r) ** 2
      if (!draw && !sample) return
      const cell = materialized ?? fieldCell(lattice, siteI, siteJ, x, y, r, base, v, tau, share, seed, genus, rank, axis, field.rain, day)
      if (draw) cells.push(cell)
      if (sample) grid.add(cell, genus === 'cu' || genus === 'cg' || genus === 'cb')
    })
  // Cells placed from outside the lattice (the satellite's single clouds, `seenCells`), on the same grid.
  for (const cell of extra) if ((cell.x - cx) ** 2 + (cell.y - cy) ** 2 <= (radius + cell.r) ** 2) {
    if (cells && (cell.x - cx) ** 2 + (cell.y - cy) ** 2 <= drawRadiusSquared) cells.push(cell)
    grid.add(cell, cell.genus === 'cu')
  }
  const intensity = lambdaOf(layer.cover)
  const amplitude = LATTICES[lattice].amplitude * (1 - (1 - 0.2 / 0.35) * layer.form.strat)
  const clumpScale = -intensity * amplitude
  const clearBaseline = -intensity - clumpScale / 2
  const extinction = layer.meanExtinction ?? 1
  const clump = clumpAt(layer, t, expectedClumpSampler(field.placeId, lattice))
  // Boolean-model log transmission is intensity times the mean extinction of one footprint.
  // The clump approximation contributes at most extinction × intensity × amplitude × 0.01172.
  const local = layer.coverAt
  // With the observed map the intensity is the cover's where the ray reads it, clumped as the layer's would be.
  const localIntensity = local
    ? (x: number, y: number) => local.lambda.at(x, y) * (1 + amplitude * (clump(x, y) - 0.5))
    : (x: number, y: number) => -(clearBaseline + clumpScale * clump(x, y))
  function meanRayDepth(x: number, y: number, low: number, high: number, ds: number) {
    const overlap = Math.min(high, baseKm + meanVKm) - Math.max(low, baseKm)
    if (overlap <= 0) return 0
    const scale = ds * overlap / ((high - low) * meanVKm)
    const d = Math.hypot(x - cx, y - cy)
    const fade = smoothstep(fadeStart, range, d)
    return scale * (floor + (fade ? fade * localIntensity(x, y) * extinction : 0))
  }
  return {
    queryRadius: radiusKm,
    resolvedTauAt: (x: number, y: number) =>
      (x - cx) ** 2 + (y - cy) ** 2 <= rasterSquared ? floor + grid.at(x, y) : floor,
    expectedTauAt: (x: number, y: number) => floor + extinction * localIntensity(x, y),
    rayDepthAt(x: number, y: number, low: number, high: number, ds: number, patches: Map<FieldCell, number>) {
      const distanceSquared = (x - cx) ** 2 + (y - cy) ** 2
      const fade = distanceSquared >= expectedFromSquared ? 1
        : distanceSquared <= fadeStartSquared ? 0 : smoothstep(fadeStart, range, Math.sqrt(distanceSquared))
      const exact = fade < 1 ? grid.rayDepthAt(x, y, low, high, ds * (1 - fade), patches) : 0
      return exact + meanRayDepth(x, y, low, high, ds)
    },
    rayRange: range,
    rayCells(east: number, north: number, start: number, end: number) {
      const cells = new Set<FieldCell>()
      for (let d = start; d <= end;) {
        const next = Math.min(end, d + pitch)
        grid.collect(d * east, d * north, next * east, next * north, cells)
        if (next === end) break
        d = next
      }
      return cells
    },
    meanRayDepth,
    cellAt(x: number, y: number) {
      return (x - cx) ** 2 + (y - cy) ** 2 <= rasterSquared ? grid.cellAt(x, y) : undefined
    },
    tauAt(x: number, y: number) {
      const east = x - cx, north = y - cy
      const distanceSquared = east * east + north * north
      if (distanceSquared > querySquared) return floor
      if (distanceSquared <= fadeStartSquared) return floor + grid.at(x, y)
      const ambient = extinction * localIntensity(x, y)
      if (distanceSquared >= expectedFromSquared) return floor + ambient
      const fade = smoothstep(fadeStart, range, Math.sqrt(distanceSquared))
      const raster = grid.at(x, y)
      // Blend transmissions so the raster's ensemble mean survives the transition.
      const transmission = (1 - fade) * Math.exp(-raster) + fade * Math.exp(-ambient)
      return floor - Math.log(transmission)
    },
  }
}

