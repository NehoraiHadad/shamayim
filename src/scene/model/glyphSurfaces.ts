import { isField } from '../../world/glyphSpecs'
import { NORMALS, type Normal } from '../../world/livingLight'
import type { RGB, WorldState } from '../../world/types'
import { roofNormal } from './buildingFaces'
import { buildingLight } from './buildingLight'
import { SOOT, STACK_CONCRETE, STONE, TILE, WALL_ALBEDOS, materialBin } from './buildingMaterial'
import { domeSectors, floodlitDome, silverLight } from './metalLight'
import { colourCode } from './keys'
import type { StyleLight } from './styleLight'
import type { GlyphDesc, Tones } from './types'

type Returns = readonly [RGB, RGB]
export interface GlyphSurfaces {
  wall: Returns; stone: Returns; tile: Returns; glass?: Returns
  band?: RGB
  round: RGB[]; roundGlass?: RGB[]
  silver?: RGB
  eave: RGB
  /** The Western Wall's flag: its white and its blue, in the world's light. */
  flag?: readonly [RGB, RGB]
  /** The Western Wall's warm Jerusalem stone: its face, and lit (as `stoneLit`). */
  jerusalemStone?: readonly [RGB, RGB]
  /** The Chords Bridge's white pylon: its front, then its two returns. */
  white?: readonly [RGB, RGB, RGB]
}

/** Painted white steel (the Chords Bridge) and the flag's cloth, linear albedos. */
const WHITE_PAINT: RGB = [.78, .78, .76]
const FLAG_WHITE: RGB = [.8, .8, .78]
const FLAG_BLUE: RGB = [.012, .05, .33]
/** Jerusalem limestone, honey to cream (sRGB about .87 .78 .6): warmer than the town's pale stone. */
const JERUSALEM_STONE: RGB = [.73, .57, .33]

/**
 * The Wall's stone is known by its warmth: the received colour (haze and sky light included, which greys it under a cool
 * sky) keeps its light but takes back some of the honey of the stone, and lit, a little more brightness.
 */
const warmed = (c: RGB, lift: number): RGB => [Math.min(1, c[0] * 1.1 * lift), Math.min(1, c[1] * 1.02 * lift),
  Math.min(1, c[2] * .84 * lift)]

/** Painted white reads as the whitest thing in the town: the received colour, its light lifted and its sky's tint eased. */
const lifted = (c: RGB, lift: number): RGB => {
  const y = (c[0] + c[1] + c[2]) / 3
  return c.map(v => Math.min(1, (.35 * v + .65 * y) * lift)) as unknown as RGB
}

const SECTORS = [-.98, -.75, -.4, 0, .4, .75, .98]
const CURVES = ([-1, 1] as const).map(hand => SECTORS.map(x => [hand * x, -Math.sqrt(1 - x * x), 0] as Normal))
const LEFT: Normal = [-1, 0, 0], RIGHT: Normal = [1, 0, 0]
const CLAY_LEFT = roofNormal(LEFT), CLAY_RIGHT = roofNormal(RIGHT), CLAY_FRONT = roofNormal(NORMALS.front)

export function glyphSurfaces(world: WorldState, glyph: GlyphDesc, km: number, t: Tones, convert: (c: RGB) => RGB, light: StyleLight) {
  const flood = glyph.kind === 'babShrine' ? floodlitDome(world, km, convert) : undefined
  const gilding = glyph.kind === 'babShrine' ? domeSectors(world, km)
    .map(row => (glyph.hand === 1 ? row : row.reverse()).map(convert)) : undefined
  if (isField(glyph.kind) || glyph.kind === 'palms') return { tones: t, gilding }
  const shades = buildingLight(world, km, light)
  const receive = (rho: RGB, n: Normal, open?: number, beam?: number) => convert(shades(rho, n, open, beam))
  const hand = glyph.hand
  const front = NORMALS.front
  const left = hand === 1 ? LEFT : RIGHT, right = hand === 1 ? RIGHT : LEFT
  // Weathered concrete and soot distinguish industrial stacks from pale stone and sky.
  const wall = glyph.kind === 'chimney' || glyph.kind === 'cooling' ? STACK_CONCRETE : WALL_ALBEDOS[materialBin(glyph.seed)]
  const returns = (rho: RGB): Returns => [receive(rho, left), receive(rho, right)]
  const curved = CURVES[hand === 1 ? 1 : 0]
  const glazed = glyph.kind === 'azrieli' || glyph.kind === 'highrise'
  const glass = (n: Normal) => convert(shades.glass(n, false, wall))
  const surfaces: GlyphSurfaces = {
    wall: returns(wall), stone: returns(STONE), tile: [receive(TILE, hand === 1 ? CLAY_LEFT : CLAY_RIGHT), receive(TILE, hand === 1 ? CLAY_RIGHT : CLAY_LEFT)],
    round: curved.map(n => receive(wall, n, .82, .85)), eave: receive(wall, front, .65, .6),
    ...(glazed ? { glass: [glass(left), glass(right)] as const, band: convert(shades.glass(front, true, wall)) } : {}),
  }
  if (glyph.kind === 'azrieli') surfaces.roundGlass = curved.map(n => convert(shades.glass(n, false, wall, .82, .85)))
  if (glyph.kind === 'chordsBridge' || glyph.kind === 'turbine' || glyph.kind === 'mast') {
    surfaces.silver = convert(silverLight(world, km)([0, -.8, .6]))
  }
  if (glyph.kind === 'chordsBridge') surfaces.white = [receive(WHITE_PAINT, front), ...returns(WHITE_PAINT)].map(c => lifted(c, 1.3)) as [RGB, RGB, RGB]
  if (glyph.kind === 'westernWall') {
    surfaces.flag = [receive(FLAG_WHITE, front), receive(FLAG_BLUE, front)]
    surfaces.jerusalemStone = [warmed(receive(JERUSALEM_STONE, front), 1), warmed(convert(shades.unresolved(JERUSALEM_STONE)), 1.1)]
  }
  const tones = { ...t,
    wall: receive(wall, front), stone: receive(STONE, front),
    rim: receive(wall, NORMALS.top), lit: convert(shades.unresolved(wall)),
    stoneLit: convert(shades.unresolved(STONE)),
    shade: receive(wall, front, .58), deep: receive(wall, front, .25, 0),
    roof: receive(TILE, CLAY_FRONT), glass: glazed ? glass(front) : t.glass,
    soot: receive(SOOT, front, .45, 0),
  }
  return { tones, surfaces, gilding, floodlitDome: flood }
}

/** The lightweight colour signature covers surfaces whose normals don't appear in the base palette. */
export const glyphSurfaceKey = (s: GlyphSurfaces | undefined) => s && [
  s.wall, s.stone, s.tile, s.glass ?? [], [s.eave], s.band ? [s.band] : [], s.round, s.roundGlass ?? [], s.silver ? [s.silver] : [],
  s.flag ?? [], s.white ?? [], s.jerusalemStone ?? [],
].flat().map(c => colourCode(c, 2))
