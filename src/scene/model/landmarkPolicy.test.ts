import { describe, expect, it } from 'vitest'
import type { Place } from '../../config/place'
import { ICONS, OPENS_AROUND, withIcons } from '../../data/landmarks/curated'
import { openedAround } from '../../world/place'
import { rowKind } from '../../data/landmarks/israelData'
import { parseOverpass } from '../../data/landmarks/overpass'
import { baseScore, score } from '../../data/landmarks/rank'
import { panoramaShortlist } from '../../data/landmarks/shortlist'
import type { Landmark } from '../../data/landmarks/types'
import { CHURCH_DEMOTION, heritageBonus, JEWISH_BONUS, NATIONAL_BONUS, oneChurch, ownMainBonus }
  from '../../world/heritagePolicy'
import type { WorldMark } from '../../world/markGeometry'
import type { WorldState } from '../../world/types'
import { LANDMARK_MIN_PX } from '../../world/neighbourSize'
import { neighbourRule } from '../../world/neighbourPolicy'
import { evaluateNeighbour } from './evaluateNeighbour'
import { massAt } from './markOcclusion'

const world = { place3: { kind: 'unknown' }, terrain: { horizonY: 70,
  near: { points: [[0, 100], [375, 100]], distanceKm: [2, 2] } } } as unknown as WorldState
const mark = { id: 'famous', kind: 'castle', glyphKind: 'castle', named: true, base: 99, h: .8,
  scale: 1, w: 1, x: 140, km: 12, sightKm: 12, plane: 'far', townFootprint: false } as WorldMark
const home = { left: 100, right: 120, hazeKm: 2 }
const evaluate = (m = mark, masses: ReturnType<typeof massAt>[] = [], missingTown = false) =>
  evaluateNeighbour(world, m, 375, missingTown ? undefined : null, home, [], masses, 'far')

it('keeps a famous minimum-sized landmark with true-distance haze and a six-pixel home gap', () => {
  const result = evaluate({ ...mark, x: 129 })
  expect(result.reason).toBe('kept')
  expect(result.factor).toBe(LANDMARK_MIN_PX / mark.h)
  expect(result.placed!.mark.h * result.placed!.mark.scale).toBe(LANDMARK_MIN_PX)
  expect(result.placed!.bounds.left - home.right).toBeCloseTo(6, 7)
  expect(result.hazeKm).toBe(12)
  expect(result.placed!.mark.baseMode).toBe('foot')
})
it('culls an ordinary castle needing 3x', () => {
  expect(evaluate({ ...mark, named: false, h: 4 / 3 }).placed).toBeNull()
})
it.each(['minaret', 'mosque', 'great-masjid'])('bans even a famous %s', kind => {
  expect(neighbourRule(kind, true)).toBe('hidden')
})
it.each(['church', 'synagogue', 'westernWall', 'babShrine'])('bans generic non-own %s', glyphKind => {
  expect(evaluate({ ...mark, named: false, h: 8, glyphKind } as WorldMark).placed).toBeNull()
})
const behindRidge = { ...mark, base: 105, sourceGroundY: 105, sourceTopY: 99.2, bearingX: 140 }
it('stands on drawn terrain when the physical foot is hidden but true top is above it, without town mass', () => {
  const result = evaluate(behindRidge, [], true)
  expect(result.reason).toBe('kept')
  expect(result.placed!.mark.baseMode).toBe('ridge')
  expect(result.placed!.mark.base).toBe(100)
  expect(result.trueHeightPx).toBeCloseTo(.8)
  expect(result.factor).toBeCloseTo(LANDMARK_MIN_PX / .8)
  expect(result.supportId).toBe('ridge:near')
  expect(result.town).toBe(true)
})
it('rejects a true top below the ridge even when enlargement would make it legible', () => {
  expect(evaluate({ ...behindRidge, sourceTopY: 101 }).placed).toBeNull()
})
it('rejects a famous landmark hidden only by buildings or home roofs', () => {
  expect(evaluate(mark, [massAt(140, 80, 90, 1)]).placed).toBeNull()
  expect(evaluateNeighbour(world, mark, 375, null, { left: 50, right: 200, hazeKm: 2 }, [], [], 'far')
    .placed).toBeNull()
})
it('keeps other foreground in front of a ridge-supported icon', () => {
  expect(evaluate(behindRidge, [massAt(140, 80, 90, 1)], true).placed).toBeNull()
})
it('requires drawn town mass when the foot is visible', () => {
  expect(evaluate(mark, [], true).placed).toBeNull()
})

it('keeps a famous seated foot on its visible town block despite unrelated panorama evidence', () => {
  const support = { id: 'own-town', x: 140, w: 30, top: 98, foot: 99, hazeKm: 11 }
  const seated = { ...behindRidge, seatBlockId: 'own-town', seatRank: 1, plane: 'near', bearingX: 30,
    sourceTopY: 101 } as WorldMark
  const result = evaluateNeighbour(world, seated, 375, support, home, [], [massAt(140, 30, 98, 11, 'own-town')])
  expect(result.reason).toBe('kept')
  expect(result.placed!.mark.base).toBe(99)
  expect(result.placed!.mark.baseMode).toBe('foot')
})
it('never treats a seated mark’s panorama top as proof at the outside seat', () => {
  const seated = { ...behindRidge, seatBlockId: 'missing-town', seatRank: 1 } as WorldMark
  expect(evaluate(seated, [], true).placed).toBeNull()
})
it('follows a sloping drawn ridge at the final bounded slide', () => {
  const slope = { ...world, terrain: { ...world.terrain,
    near: { points: [[0, 90], [375, 110]], distanceKm: [2, 2] } } } as unknown as WorldState
  const m = { ...behindRidge, x: 129, bearingX: 129, sourceTopY: 95, sourceGroundY: 105 }
  const result = evaluateNeighbour(slope, m, 375, undefined, home, [], [], 'far')
  expect(result.placed).not.toBeNull()
  expect(result.placed!.x).toBeGreaterThan(129)
  expect(result.placed!.mark.base).toBeCloseTo(90 + result.placed!.x * 20 / 375, 8)
  expect(result.placed!.bounds.left - home.right).toBeCloseTo(6, 7)
})

it('uses finite drawn land only: never invents a ridge by extending its endpoint', () => {
  const finite = { ...world, place3: { kind: 'outside', land: { km: 1, top: [[160, 90], [170, 90]] } },
    terrain: { ...world.terrain, near: { points: [[0, 110], [375, 110]], distanceKm: [2, 2] } } } as unknown as WorldState
  const m = { ...behindRidge, x: 152, bearingX: 152, sourceTopY: 85 }
  expect(evaluateNeighbour(finite, m, 375, undefined, home, [], [], 'far').placed).toBeNull()
  const result = evaluateNeighbour(finite, { ...m, x: 165, bearingX: 165 }, 375, undefined, home, [], [], 'far')
  expect(result.placed!.mark.baseMode).toBe('ridge')
  expect(result.placed!.mark.ridgeKind).toBe('land')
  expect(result.placed!.mark.base).toBe(90)
})

it('keeps ordinary non-own marks on the round-5 visible-foot rule', () => {
  expect(evaluate({ ...behindRidge, named: false, h: 2.5, sourceTopY: 98 }).placed).toBeNull()
})

it('never carries a town seam allowance onto another terrain line in ridge mode', () => {
  const other = { ...world, place3: { kind: 'outside', land: { km: 1,
    top: [[0, 110], [137, 99.5], [140, 100.2], [143, 99.5], [375, 110]] } } } as unknown as WorldState
  const seated = { ...behindRidge, seatBlockId: 'town', seatRank: 1 } as WorldMark
  const walls = [massAt(68, 136, 90, 1), massAt(259.5, 231, 90, 1)]
  expect(evaluateNeighbour(other, seated, 375, undefined, home, [], walls, 'far').placed).toBeNull()
})

describe('the heritage policy (owner, 2 Dec 2026)', () => {
  const at = { lat: 31.77, lon: 35.22 }
  const osm = (kind: Landmark['kind'], extra: Partial<Landmark> = {}): Landmark =>
    ({ id: `osm-${kind}`, kind, ...at, heightM: 9, source: 'osm', fame: 2, nameHe: kind, ...extra })
  it('ranks Jewish and national sites first and demotes churches, in the contest only', () => {
    expect(heritageBonus(osm('synagogue'))).toBe(JEWISH_BONUS)
    expect(heritageBonus(osm('church'))).toBe(CHURCH_DEMOTION)
    expect(heritageBonus(osm('highrise'))).toBe(0)
    expect(score(osm('church'), 0, 0, 1)).toBe(baseScore(osm('church'), 0, 0, 1) + CHURCH_DEMOTION)
    // The place's own most important building keeps its standing.
    expect(ownMainBonus(osm('church'))).toBe(0)
    expect(ownMainBonus(osm('synagogue'))).toBe(JEWISH_BONUS)
  })
  it('exempts the hand-drawn icons from the religion rules: the Báb stays Haifa’s sign', () => {
    const bab = ICONS.find(({ mark }) => mark.id === 'haifa-bab')!.mark
    expect(heritageBonus(bab)).toBe(NATIONAL_BONUS)
    expect(neighbourRule('babShrine', true)).toBe('landmark')
    const haifa = { id: 'haifa', lat: 32.813, lon: 34.9993 } as Place
    expect(panoramaShortlist(haifa, withIcons(haifa, [osm('church', { lat: 32.8146, lon: 34.9871 })]), false, 'landmark')
      .map(mark => mark.id)).toContain('haifa-bab')
  })
  it('keeps the mosque veto for neighbours, famous or not', () => {
    expect(heritageBonus(osm('minaret'))).toBe(0)
    expect(neighbourRule('minaret', true)).toBe('hidden')
  })
  it('keeps one church a frame, the first (the place’s own come first)', () => {
    expect(oneChurch([{ id: 'a', kind: 'church' }, { id: 'b', kind: 'castle' }, { id: 'c', kind: 'church' }])
      .map(mark => mark.id)).toEqual(['a', 'b'])
  })
  it('reads a monastery mapped as a castle as a church, in the classifier and from the bundled cells', () => {
    expect(parseOverpass({ elements: [{ id: 1, lat: 31.772, lon: 35.208,
      tags: { historic: 'castle', amenity: 'monastery', name: 'מנזר המצלבה' } }] })[0].kind).toBe('church')
    expect(parseOverpass({ elements: [{ id: 2, lat: 31.772, lon: 35.208,
      tags: { historic: 'castle', religion: 'christian' } }] })[0].kind).toBe('church')
    expect(parseOverpass({ elements: [{ id: 3, lat: 31.776, lon: 35.228, tags: { historic: 'castle' } }] })[0].kind)
      .toBe('castle')
    expect(rowKind('castle', 'מנזר המצלבה')).toBe('church')
    expect(rowKind('castle', 'מגדל דוד')).toBe('castle')
  })
  it('draws the Tower of David as a curated generic castle in place of its mapped twin', () => {
    const citadel = ICONS.find(({ mark }) => mark.id === 'jerusalem-citadel')!.mark
    expect(citadel).toMatchObject({ kind: 'castle', source: 'curated', nameHe: 'מגדל דוד' })
    expect(citadel.glyph).toBeUndefined()
    const twin = osm('castle', { id: 'il-castle-31.77607-35.22808', lat: 31.77607, lon: 35.22808, fame: 1 })
    expect(withIcons(at, [twin]).map(mark => mark.id)).not.toContain(twin.id)
  })
})

describe('the national icons stand in the city at their true depth (owner, 2 Dec 2026)', () => {
  const icon = (id: string, x: number, base: number, w: number, h: number) =>
    ({ id, x, base, w, h, scale: 1 }) as unknown as WorldMark
  const box = (x: number, w: number, top: number, foot: number) => ({ x, w, top, foot })
  it('opens the blocks in front of the Wall to its plaza and leaves those behind and beside it', () => {
    const wall = icon('jerusalem-wall', 100, 90, 18, 13)
    const behind = box(100, 10, 70, 88), beside = box(130, 10, 70, 95)
    const front = box(96, 8, 80, 96), justFront = box(104, 8, 89.5, 91)
    const { boxes } = openedAround([wall], [behind, beside, front, justFront], [])
    // In front: cut to the Wall's foot (its plaza shows), or dropped where too little is left; the Wall never moves.
    expect(boxes).toEqual([behind, beside, { ...front, top: 90 }])
  })
  it('keeps a little of the bridge foot hidden, drops a tower in front of it, and leaves other icons alone', () => {
    const bridge = icon('jerusalem-bridge', 200, 80, 12, 25)
    const sill = 80 - OPENS_AROUND.get('jerusalem-bridge')! * 25
    const back = { x: 198, w: 4, h: 40, baseY: 70 }
    const { boxes, towers } = openedAround([bridge], [box(200, 10, 60, 95)], [{ ...back, baseY: 92 }, back])
    expect(boxes).toEqual([box(200, 10, sill, 95)])
    expect(towers).toEqual([back])
    const azrieli = icon('tel-aviv-azrieli', 200, 80, 12, 25)
    expect(openedAround([azrieli], [box(200, 10, 60, 95)], []).boxes).toEqual([box(200, 10, 60, 95)])
  })
})
