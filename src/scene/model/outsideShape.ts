import { STOREY_M } from '../../data/city/skylineHeight'
import { rowY } from '../../data/city/fabricCover'
import { outsideBodies } from '../../world/outsideBodies'
import { SCENE_W } from '../../world/sceneBox'
import type { OutsideView, WorldState } from '../../world/types'
import { receiversUsed } from './buildingUsage'
import { receiverId } from './buildingMaterial'
import { landBehind } from './landBehind'
import { massAt, type DrawnMass } from './markOcclusion'
import { homeRoofline, type NeighbourBlock } from './neighbourPlacement'
import { neighbourhood } from './outsideNeighbourhood'
import { outsideMarks } from './outsideMarks'
import { bodyItem, boundsOf, towerItem } from './outsideBody'
import type { Box, OutsideItem, SceneBox } from './types'
import { townGroundKm, wallStep } from './wallDistance'

/** The haze of the place's rows is quantised to this many km (a scrub reuses the tones of a step). */
export const KM_STEP = .5

interface Shape {
  key: string
  items: OutsideItem[]
  mass: DrawnMass[]
  home: ReturnType<typeof homeRoofline>
  bounds: ReturnType<typeof boundsOf>
  /** The km of each tier the items refer to (their tones are the hour's). */
  kms: number[]
  /** Each tier's distance for its walls (a step of their own; the land's cap for what is beyond), and the town's ground. */
  wallKms: number[]
  groundKm: number
  receivers: Map<number, { detail: boolean; tile: boolean }>[]
  heaters: Set<number>
  /** The tiers' distances for the air of what stands on the place's own ground (`kms` beyond it): the real hand's tones. */
  placedKms: number[]
  /** The marks among the items: where they sit in `items`, and the world mark (its tones are the hour's, at its own
   *  distance: a landmark's air is its visibility's, `landmarkAtmosphere`). */
  marks: { at: number; km: number }[]
}

type Standing = ReturnType<typeof outsideBodies>
type Ordered = { y: number; item: OutsideItem; km?: number }
/** Below the row it is painted before (px): its glyph stays where it lies. */
const BEFORE_ROW_PX = .01

/**
 * A field of the outside view lies on its own ground, and where that ground is lower than the houses nearer the eye
 * its base can fall among (or under) their feet on the screen. Back to front is by depth: it is painted before every
 * house nearer than it that it meets across, so a house in front stands over it and it never covers a nearer roof.
 */
export function behindNearer(world: Pick<WorldState, 'marks'>, boxes: Standing['boxes'], marks: Ordered[]): Ordered[] {
  return marks.map((o) => {
    if (o.item.kind !== 'mark') return o
    const glyph = o.item.glyph
    const north = world.marks.find((mark) => mark.id === glyph.sourceId)?.northKm
    if (north === undefined) return o
    const half = glyph.w / 2
    const nearer = boxes.filter(({ box: b, x, w }) => b.dy !== undefined && b.dy > north
      && x + w / 2 > glyph.x - half && x - w / 2 < glyph.x + half).map(({ box: b }) => rowY(b))
    return nearer.length ? { ...o, y: Math.min(o.y, Math.min(...nearer) - BEFORE_ROW_PX) } : o
  })
}

/** Surviving outside shapes cached by view, width and the spot's clearing, independently of the shown hour. */
const shapes = new WeakMap<object, Map<string, Shape>>()

export function outsideShape(world: WorldState, box: SceneBox, clear: readonly Box[]): Shape {
  const view = world.place3 as OutsideView
  let byKey = shapes.get(view)
  if (!byKey) shapes.set(view, byKey = new Map())
  const key = `${box.width}|${JSON.stringify([clear, world.keys.marks])}`
  const cached = byKey.get(key)
  if (cached) return cached
  const sx = box.width / SCENE_W
  const kms: number[] = [], placedKms: number[] = [], wallKms: number[] = []
  const index = new Map<string, number>()
  const behind = landBehind(world), groundKm = townGroundKm(world, view)
  const standing = outsideBodies(view, clear, sx)
  // `own`: a body of the place; `placed`: a thing standing on the place's ground (its bodies and trees). The view
  // gathers the town onto the ground it is painted standing on (the place's own rise, else the land under its feet,
  // `groundKm`), and what stands there is seen through that ground's air: a wall hazed for its map distance stood grey over
  // a clear slope, the air not the ground's about it. Without a rise of its own the town's depths are gathered by one
  // factor (`gather`: its bodies' mean distance brought to its ground's), so its rows keep their order of air and two
  // neighbours at one distance keep one air. The rows beyond the place keep the land behind them; `kms` keeps the tiers'
  // distances as the hands that light the place their own way take them.
  const bodyKms = [...standing.boxes.map((b) => b.km), ...standing.towers.map((t) => t.km)].filter(Number.isFinite)
  const meanKm = bodyKms.length ? bodyKms.reduce((sum, km) => sum + km, 0) / bodyKms.length : Infinity
  const gather = Number.isFinite(groundKm) && meanKm > 0 ? Math.min(1, groundKm / meanKm) : 1
  const placedAt = (km: number) => view.land ? Math.min(km, view.land.km) : km * gather
  const tier = (km: number, x: number, foot: number, own = false, placed = own) => {
    const q = Math.round(Math.min(km, behind(x, foot)) / KM_STEP) * KM_STEP
    const p = placed ? Math.round(Math.min(km, behind(x, foot), placedAt(km)) / KM_STEP) * KM_STEP : q
    const wall = own ? wallStep(placedAt(km)) : q
    const key = `${q}:${wall}:${p}`
    let i = index.get(key)
    if (i === undefined) { i = kms.length; index.set(key, i); kms.push(q); placedKms.push(p); wallKms.push(wall) }
    return i
  }
  const out: OutsideItem[] = []
  // The towers beyond the place: at their true distance, far first, behind the place.
  // C9: with the towns beyond at their feet, far first (a nearer block hides a farther tower's foot).
  const beyond = [...standing.beyond.map((t) => ({ km: t.km, tower: t, block: null })),
    ...standing.towns.map((b) => ({ km: b.km, tower: null, block: b }))].sort((a, b) => b.km - a.km)
  const mass: DrawnMass[] = []
  const drawnBlocks = new Map<string, NeighbourBlock>()
  for (const { tower: t, block: b } of beyond) {
    if (t) {
      mass.push(massAt(t.x * sx, t.w, t.baseY - t.h, t.km))
      out.push(towerItem(t, sx, tier(t.km, t.x, t.baseY)))
    } else if (b) {
      const x = b.x * sx, w = b.w * sx
      const blockTier = tier(b.km, b.x, b.baseY)
      drawnBlocks.set(b.id, { id: b.id, x, w, top: b.baseY - b.h, foot: b.baseY, hazeKm: kms[blockTier] })
      mass.push(massAt(x, w, b.baseY - b.h, b.km, b.id))
      out.push({ kind: 'box', x, w, top: b.baseY - b.h, foot: b.baseY, tier: blockTier, seed: b.seed,
        storeys: Math.max(1, Math.round((b.heightM - 1) / STOREY_M)), folded: false, roof: null, heater: false, beyond: true, receiver: receiverId(b.seed) })
    }
  }
  // The place: its mass, its spires and full towers, its trees, its own marks, back to front by where they stand.
  const own: { y: number; item: OutsideItem; km?: number }[] = []
  for (const { box: b, x, w, km } of standing.boxes) {
    mass.push(massAt(x, w, b.top, km))
    own.push({ y: rowY(b), item: bodyItem(b, x, w, tier(km, x / sx, b.foot, true), view.roofs) })
  }
  for (const { tower: t, x, w, km } of standing.towers) {
    mass.push(massAt(x, w, t.baseY - t.h, km))
    own.push({ y: t.baseY, item: towerItem({ ...t, x: x / sx, w }, sx, tier(km, x / sx, t.baseY, true)) })
  }
  for (const t of standing.trees)
    own.push({ y: t.base + .002, item: { kind: 'tree', tree: { kind: t.kind, x: t.x * sx, base: t.base, w: t.w, h: t.h, seed: t.seed }, tier: tier(t.km, t.x, t.base, false, true) } })
  const localItems = own.map(o => o.item)
  neighbourhood(localItems, sx)
  const home = homeRoofline(localItems, kms)
  own.push(...behindNearer(world, standing.boxes, outsideMarks(world, box.width, drawnBlocks, clear, behind, mass, home)))
  own.sort((a, b) => a.y - b.y)
  const marks: Shape['marks'] = []
  for (const o of own) {
    if (o.km !== undefined) marks.push({ at: out.length, km: o.km })
    out.push(o.item)
  }
  const formKey = `${key}|${out.flatMap(item => item.kind === 'mark' ? [item.glyph.seed] : []).join(',')}`
  const { receivers, heaters } = receiversUsed(out, kms.length)
  const shape = { key: formKey, items: out, bounds: boundsOf(out), kms, placedKms, wallKms, groundKm, receivers, heaters, marks, mass, home }
  if (byKey.size > 8) byKey.clear()
  byKey.set(key, shape)
  return shape
}
