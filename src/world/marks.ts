import { localTownAt } from './markContext'
import type { Place } from '../config/place'
import { lieBaseY, outsideProject, type OutsideFrame, type PlaceLie } from '../data/city/outsideView'
import type { CityResult, CityTower } from '../data/city/types'
import { isGenericHighrise, placeMarks } from '../data/landmarks/placeMarks'
import { offsetKm } from '../data/landmarks/project'
import { groundFn } from '../data/landmarks/seat'
import { type SettlementStyle } from '../data/landmarks/settlement'
import type { Landmark, PlacedMark } from '../data/landmarks/types'
import type { SceneTerrain } from '../data/terrain/terrain'
import { beyondMarks } from './beyondMarks'
import { beyondKm, type SeatMark } from './beyondSeat'
import { fieldReach, GLYPH_SPECS } from './glyphSpecs'
import { boxAround, DOT_R, overlaps, SHEET_CLEAR, VISIBLE_BOTTOM, type Point } from './layout'
import { markCandidates } from './markCandidates'
import type { SeatedWorldMark, WorldMark } from './markGeometry'
import { markPerspective } from './markPerspective'
import { lookOf } from './outside'
import { heldToHouses, isOwnLandmark } from './village/landmarks'
import { oneChurch } from './heritagePolicy'
import type { VillageLie } from './village/lay'

/**
 * The place's marks (stage C4): which landmarks show, where and how large, by the portrait and outside rules, for every
 * place alike. The choice is the data layer's (`placeMarks`: rank, fame, the side rule of the portrait, the few
 * landmarks a portrait keeps); this module seats each on the land it stands on and fits it to what shows. It replaced
 * the SVG scene's `hillScene` (deleted at C9) and runs without composing a settlement, neighbours or a data skyline,
 * which is what made the cold world slow.
 */

import { fit, MIN_FIELD_DEPTH } from './markFitting'

export interface MarksInput {
  place: Place
  city?: CityResult | null
  terrain: SceneTerrain
  landmarks: readonly Landmark[]
  /** Extra settlement-kind marks within skyline reach carried solely for beyond-town seating (never the own portrait). */
  seatCandidates?: readonly Landmark[]
  width: number
  dot: Point
  reachKm: number
  /** Half the portrait's houses (px): other marks of the place stand outside it, its halls and towers among them. */
  homeHalf: number
  style: SettlementStyle
  /** The place's own raster towers when it has a skyline (their generic OSM twins are left to them). */
  rasterTowers: readonly CityTower[] | null
  /**
   * The outside view for a city seen from outside (variant B, `outside.ts`): its frame, its own boundary and slope
   * (`lie`), and the near ridge's distance at the dot (the haze of its nearest row); null for a portrait.
   */
  outside: { frame: OutsideFrame; isCity: boolean; lie: PlaceLie; baseKm: number; seatMark: SeatMark | null
    /** The village laid on it: its own landmarks stand among its houses, held to their size. */
    village?: VillageLie | null
    /** The place's own ground over the ridge line (C5b): a mark moved across stands on what is there. */
    land?: { top: readonly (readonly [number, number])[] } | null
    /** Whether a spot of the screen is on the water drawn in front of the land: a field does not lie on it. */
    onWater?: (x: number, y: number) => boolean } | null
}

/**
 * The marks of a place, seated and fitted, in px at `width`. A portrait's marks stand by their side of the place (the data
 * layer's rule); an outside view's marks of the place stand where the one outside projection puts them (east left, north
 * nearer and lower), its far marks only when named and famous or huge, and a city's own high-rises left to its towers.
 */
export function marksOf(input: MarksInput): { marks: WorldMark[]; seatPool: SeatedWorldMark[] } {
  const { place, terrain, width, dot, outside } = input
  const ground = groundFn(terrain.nearPoints, width)
  const farGround = groundFn(terrain.farPoints, width)
  const { own, beyond } = markCandidates(input)
  const inBox = (mark: WorldMark) => mark.x - mark.w / 2 >= 0 && mark.x + mark.w / 2 <= width
  const fitted = (placed: PlacedMark[]) => placed.flatMap((mark) => fit(mark, input, ground, farGround) ?? [])
  if (!outside) {
    const marks = fitted(placeMarks(place, terrain, own, width, input.homeHalf, false, { reachKm: input.reachKm }, 'landmark'))
    return { marks: marks.filter(inBox), seatPool: [] }
  }
  // The outside view: the place's own marks by the one projection; the marks beyond it at their true bearing.
  const perspective = markPerspective(place, terrain, outside.frame, outside.baseKm, input.city)
  const { other, seated, seatPool } = beyondMarks(place, beyond, width, outside.seatMark, dot,
    mark => localTownAt(input.city, mark) === true)
  const ownMarks = placeMarks(place, terrain, own, width, undefined, false, { reachKm: input.reachKm }, 'landmark')
  const ownPlaced = new Set(ownMarks.filter((mark) => mark.portrait).map((mark) => mark.id))
  const otherMarks = placeMarks(place, terrain, other, width, undefined, false, undefined,
    'landmark', perspective)
  const placed = [...ownMarks, ...otherMarks]
  // One church in the frame (`heritagePolicy.ts`): the place's own marks come first.
  let marks = oneChurch([...fitted(placed), ...seated])
  const floor = VISIBLE_BOTTOM - SHEET_CLEAR
  const { isCity, baseKm, village } = outside
  const townLook = lookOf(outside.frame)
  const landTop = outside.land?.top
  /** The land's top at x: the ridge line, or the place's own ground where it rises over it. */
  const surfaceAt = (x: number) => {
    const line = ground(x) + 1
    if (!landTop?.length || x < landTop[0][0] || x > landTop.at(-1)![0]) return line
    const i = Math.min(landTop.length - 1, Math.max(0, Math.round(x - landTop[0][0])))
    return Math.min(line, landTop[i][1] + 1)
  }
  marks = marks.flatMap((mark): WorldMark[] => {
    const source = own.find((item) => item.id === mark.id)
    if (!source || !mark.portrait || !ownPlaced.has(mark.id)) return [mark]
    const { dx, dy } = offsetKm(place, source)
    const inVillage = village && isOwnLandmark(village.village, dx, dy) ? village : null
    const spec = GLYPH_SPECS[mark.glyphKind]
    const km = beyondKm(outside.frame, baseKm, dx, dy)
    if (spec.field) {
      // A field round a village lies on the village's own picture (its frame, its rows' depth and its ground), as its
      // houses do; where that puts it on the water drawn in front of the land (which is laid on the town's picture), on
      // the town's picture.
      const env = { ground, floor, dot, width, onWater: outside.onWater }
      const laid = (village ? outsideField(mark, dx, dy, km, village, env) : null) ?? outsideField(mark, dx, dy, km, outside, env)
      return laid ? [laid] : []
    }
    const { frame, lie } = inVillage ?? outside, look = inVillage ? lookOf(frame, inVillage.village) : townLook
    const at = outsideProject(frame, dx, dy)
    const scale = Math.max(.75, Math.min(1.3, at.k / frame.k))
    const tall = source.heightM >= 40 && (source.kind === 'custom' || source.kind === 'highrise')
    const hPx = tall && isCity ? Math.round(look.px(source.heightM, at.k)) : Math.round(mark.hPx * scale)
    // Clear of the dot, on its own side.
    const clear = DOT_R + 2 + spec.w / 2
    const x = Math.abs(at.x - dot.x) >= clear ? at.x : dot.x + (dx > 0 ? -clear : clear)
    const h = spec.h(hPx)
    // On its own ground; moved across (off the dot), never above the land that stands there.
    const base = Math.max(lieBaseY(lie, ground, x, at.near, floor, 0, dx, dy), Math.min(floor, surfaceAt(x)))
    const held = inVillage ? heldToHouses(h, source.heightM, inVillage.village, at.k / frame.k) : 1
    return [{ ...mark, xPct: x / width * 100, x, hPx, h, scale: held, w: spec.w * held, base, baseY: base, km }]
  }).filter((mark, i, all) => !mark.portrait || mark.absorbed || GLYPH_SPECS[mark.glyphKind].field
    || all.every((other, j) => j >= i || !other.portrait || GLYPH_SPECS[other.glyphKind].field || Math.abs(other.x - mark.x) >= 6))
  const kept = isCity ? marks.filter((mark) => !(mark.portrait && ownPlaced.has(mark.id) && isGenericHighrise(mark.kind, mark.glyph))) : marks
  const shown = kept.filter(inBox)
  const churchShown = shown.some((mark) => mark.kind === 'church')
  return { marks: shown, seatPool: churchShown ? seatPool.filter((mark) => mark.kind !== 'church') : oneChurch(seatPool) }
}

interface FieldEnv { ground: (x: number) => number; floor: number; dot: Point; width: number
  onWater?: (x: number, y: number) => boolean }

/**
 * A field of the place in the outside view, on a picture of it (`frame`, `lie`): on its own ground where the picture has
 * it (across its width, row by row, `fieldGround`), else under the crest at its row's drop. It stands aside from the dot
 * only where it would cover it, onto dry land; it never lies on the water drawn in front of the land nor on the dot: down its
 * own ground (to the shore, clear of the dot) as far as its rows reach, aside or at its own spot; else null.
 */
export function outsideField(mark: WorldMark, dx: number, dy: number, km: number, { frame, lie }: { frame: OutsideFrame; lie: PlaceLie },
  { ground, floor, dot, width, onWater }: FieldEnv): WorldMark | null {
  const at = outsideProject(frame, dx, dy)
  const reach = fieldReach(mark.glyphKind)
  const clear = DOT_R + 2 + GLYPH_SPECS[mark.glyphKind].w / 2
  const aside = Math.abs(at.x - dot.x) >= clear ? at.x : dot.x + (dx > 0 ? -clear : clear)
  if (!lie.baseY) {
    // Under the crest at its depth, its row's drop added (down the slope with its row).
    const x = aside
    const under = Math.min(...[0, .25, .5, .75, 1].map((t) => ground(x - mark.w / 2 + t * mark.w)))
    const lift = lie.lift?.(dx, dy) ?? 0
    const depth = Math.max(MIN_FIELD_DEPTH, Math.min((mark.depth ?? 2) + Math.max(0, lift), floor - under - reach))
    return { ...mark, xPct: x / width * 100, x, base: under + depth, baseY: under + depth, depth, km }
  }
  const under = lieBaseY(lie, ground, at.x, at.near, floor, 0, dx, dy) - 1
  const depth = Math.max(MIN_FIELD_DEPTH, Math.min(mark.depth ?? 2, floor - under - reach))
  const base = under + depth
  const n = Math.max(2, Math.round(mark.w))
  const onDot = (cx: number, top: number) => overlaps({ left: cx - mark.w / 2, right: cx + mark.w / 2, top: top - 1.6,
    bottom: top + reach }, boxAround(dot.x, dot.y, DOT_R))
  const lay = (cx: number): WorldMark | null => {
    const fieldGround = Array.from({ length: n + 1 }, (_, i) => {
      const sx = cx - mark.w / 2 + i * mark.w / n
      return lieBaseY(lie, ground, sx, at.near, floor, 0, dx + (cx - sx) * at.depth / frame.f, dy) - 1 + depth - base
    })
    const shore = Array.from({ length: Math.ceil(reach) + 1 }, (_, i) => i)
      .find((drop) => (drop === 0 || base + drop <= floor - reach) && !onDot(cx, base + drop)
        && fieldGround.every((g, i) => (i % 3 !== 0 && i !== n) || !onWater?.(cx - mark.w / 2 + i * mark.w / n, base + g + drop + .5)))
    return shore === undefined ? null : { ...mark, xPct: cx / width * 100, x: cx, base: base + shore, baseY: base + shore,
      depth: depth + shore, km, fieldGround, northKm: dy }
  }
  return (onDot(at.x, base) ? lay(aside) : null) ?? lay(at.x)
}
