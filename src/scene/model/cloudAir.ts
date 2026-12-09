import { genusOf } from '../../world/field/genus'
import { airFrames } from '../../world/field/handover'
import type { WorldState } from '../../world/types'
import { gridFor } from './cloudSheetGrid'
import { skyGeom } from './sky'
import type { CloudAir, LayerDesc, SceneBox } from './types'

const RAD = Math.PI / 180

/** A node's place in a sheet's own air (km east, north): the same cloud keeps it as the wind carries it over the ground. */
export function airAt({ ranges, east, north, squeeze, centre, frames }: CloudAir, row: number, col: number, frame = 0): [number, number] {
  const [dx, dy] = frames[frame].d
  // The column's bearing, narrowed about the view's middle as its row is drawn (`squeezeAt`).
  const off = Math.atan2(east[col], north[col]) - centre, bearing = centre + (off - 2 * Math.PI * Math.round(off / (2 * Math.PI))) * squeeze[row]
  return [ranges[row] * Math.sin(bearing) - dx, ranges[row] * Math.cos(bearing) - dy]
}

/** What of the air a sheet's own key does not hold: the carry, and the rays' bearing and reach. */
const airBits = ({ ranges, east, north, frames }: CloudAir) =>
  `:air:${[ranges[ranges.length - 1], east[0], north[0], ...frames.flatMap(({ d, weight }) => [...d, weight])].map((v) => v.toFixed(3))}`

/** The sheets with their air, where asked for: the rays and the carry the model draws them by (`cloudSheetOf`, `airFrames`). */
export function withCloudAir(layers: LayerDesc[], world: WorldState, box: SceneBox, asked?: boolean): LayerDesc[] {
  const { cloudField } = world
  if (!asked || !cloudField) return layers
  const geom = skyGeom(world, box)
  return layers.map((desc) => {
    if (desc.kind !== 'cloudSheet') return desc
    const snapshot = cloudField.snapshot.find(({ layer }) => layer?.lattice === desc.lattice)
    if (!snapshot?.layer) return desc
    const { layer, heightKm } = snapshot
    const { ranges, east, north, squeeze, centre } = gridFor(world.place.id, layer, geom, heightKm, genusOf(layer.lattice, layer.form, 0.5))
    const air = { ranges: ranges.slice(), east: east.slice(), north: north.slice(), squeeze: squeeze.slice(), centre: geom.azimuthAt(centre) * RAD,
      frames: airFrames(layer, cloudField.field.t) }
    return { ...desc, air, key: desc.key + airBits(air) }
  })
}