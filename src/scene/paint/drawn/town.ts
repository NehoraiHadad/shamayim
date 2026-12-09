import { smoothstep } from '../../../domain/smoothstep'
import { labOf, lightness, rgbOfLab } from '../../model/tone'
import type { LayerOf, OutsideItem, RGB, Tones, TreeDesc } from '../../model/types'
import { drawLamps, glyphLight, glyphShadow } from '../shared/town/glyphs'
import type { Lamp } from '../shared/town/glyphs/kit'
import { mix, type Ctx2D, type PaintEnv } from '../shared/base/hand'
import { grain, rockOf, tree } from '../shared/town/marks'
import { stripPhase } from '../shared/town/stripPhase'
import { townFronts } from './land/fronts'
import { skyFormIn, type OwnOutside } from './outsideOwn'
import { paintBlock, type Print } from './townBlock'
import { castBlock } from './townCast'
import { townBodies, townGround } from './townBlocks'
import { penFor, type KeyTier, type Pen } from './townKey'
import { paintTownGlyph } from './townGlyph'
import { anchorOf, townLight, type Anchor, type TownLight } from './townLight'
import { seatOf } from './townSeats'
import { townEdges } from './townSilhouette'
import { paintDrawnSea } from './sea'
import { daylit, inkedSea, inkedTones } from './townTones'
import { paintDrawnTower } from './townTower'

/*
 * The place seen from outside in the drawn hand (v1b's Haifa on its hill): the model's land, sea, houses, towers, trees and
 * marks, in the model's own order and places, gathered into bodies that read (`townBlocks`), each of clear lit
 * and shaded planes in the block's inks, inside a key line. Pure: the desc and its seeds.
 */

/** The paper's grain, as a share of the hand's. */
const GRAIN = 0.25
/** A tree of the town reads as a clump: its size against its own, at least this wide (px); taller by this at most. */
const GROWN = 1.2, GROWN_MIN = 2.3, GROWN_TALL = 1.25
/** A crown's body against its lit half: how far it goes to the deep (a clump reads as one mass, lit on its side; not a
 *  hole of night in the town). */
const LEAF = 0.12
/** A crown's lit half: how fast it takes the town's lean to the light, and its least share by day. */
const LEAF_TURN = 1.8, LEAF_LEAST = 0.45
/** How far the farthest row of a place recedes into its own air, over the rows' real spread (px at full
 *  depth); none where its tiers' own air already spreads this far (tone). The same step the land under the rows takes
 *  over that depth (its print lightens toward the air by about a tenth from the town's front row to its back one), so a
 *  house stands in the air of the ground it is on. */
const RECEDE = 0.1, RECEDE_OVER = 16, TIERS_OWN = 0.14
/** The rows past this share of the place's depth take the far key. */
const FAR_ROWS = 0.5
/** The ground's shade under a body (`townCast`): its ink, from the town's shade toward its deep, and its strength. */
const CAST_INK = 0.5, CAST_ALPHA = 0.8
/** The direct light over which the town is lit by the sun alone, and under which it is anchored in full to its ground's
 *  ink (dusk, an even sky): a dull light shows a wall about the ground's value and hue, never a palette of its own. */
const ANCHOR_LIGHT = [0.3, 0.5] as const
/** How much more of its air the ground of a town beyond the place takes than the place's own (its tones are its own km's). */
const BEYOND_AIR = 0.05
/** A crown's step of value from its ground in a dull light, its lit half's, and how much of the ground's hue it takes. */
const LEAF_ANCHOR = { green: -0.05, lit: -0.01, hue: 0.3 } as const

export function paintDrawnOutside(ctx: Ctx2D, desc: LayerOf<'outside'>, env: PaintEnv): void {
  const { shine: s } = desc, lit = daylit(s), tiers = desc.tiers.map((t) => inkedTones(t, lit)), form = skyFormIn(desc)
  if (!form) return
  const light = townLight(s, form), lateral = glyphLight(s), far = receding(desc.items, tiers)
  const bodies = townBodies(desc.items), ground = townGround(bodies), edges = townEdges(bodies), pens = new Map<KeyTier, Pen>()
  // The town stands on its own ground, a step behind the near land's crest: its front rows take the far key, the rows
  // up the place and the towns beyond it the back one, towers and houses alike (the key steps with distance alone).
  const tierOf = (beyond: boolean, foot: number): KeyTier => beyond || far.depth(foot) > FAR_ROWS ? 'back' : 'far'
  const pen = (tier: KeyTier) => {
    let p = pens.get(tier)
    if (!p) pens.set(tier, p = penFor(tier, env.scale))
    return p
  }
  // The near plane cuts the place's own bodies' seats and casts in its wood and prints their ground (`light/meet`); in a
  // dull light their blocks are anchored to that ground's ink, which the plane prints in one block up the whole place.
  const own = (desc.own as OwnOutside).ground, seated = Boolean(own)
  const k = own ? (1 - smoothstep(ANCHOR_LIGHT[0], ANCHOR_LIGHT[1], s.direct)) * (1 - s.night) : 0
  // A full day's light: the direct light past the anchor's, and no night.
  const day = smoothstep(ANCHOR_LIGHT[1], ANCHOR_LIGHT[1] + 0.15, s.direct) * (1 - s.night)
  // The snow lying on the town's roofs (the model's share).
  const snow = (desc.own as OwnOutside).snow ?? 0
  const anchor = (tier: number, beyond = false): Anchor | undefined =>
    own ? { ground: beyond ? mix(own, tiers[tier].mist, BEYOND_AIR) : own, air: tiers[tier].mist, k, day, snow }
      // With no ground of its own cut by the plane, a snowy town still takes its snow (anchored to nothing: `k` 0).
      : snow ? { ground: tiers[tier].mist, k: 0, snow } : undefined
  const print = (tier: number, foot: number, beyond = false): Print =>
    ({ tier: tierOf(beyond, foot), anchor: anchor(tier, beyond), seated: seated && !beyond })
  // The place's own ground is the near plane's: printed there in its inks, under its yards and lanes (`land/settlement`).
  if (desc.sea) paintDrawnSea(ctx, inkedSea(desc.sea), s, stripPhase(desc, env), Math.max(0.55, 1 / env.scale), desc.items)
  // Every body's seat first, under all of them: its shade on the ground, one flat block along the ground line, so none
  // stands pasted on.
  for (const { block, item } of bodies) {
    if (block) {
      // What stands beyond the place stands on another ground: its seat is its own.
      if (block.low || (seated && !block.beyond)) continue
      const seat = seatOf(block, ground)
      castBlock(ctx, { x: block.x, w: block.w, h: block.foot - block.top, left: seat?.left ?? block.foot, right: seat?.right ?? block.foot },
        shadeInk(far(block.tier, block.foot)), CAST_ALPHA, s.cast)
    } else if (item.kind === 'tower') {
      if (!seated) castBlock(ctx, { x: item.x, w: item.w, h: item.h, left: item.base, right: item.base }, shadeInk(far(item.tier, item.base)), CAST_ALPHA, s.cast)
    } else if (item.kind === 'mark') glyphShadow(ctx, item.glyph, s)
  }
  const leaf = leafLight(light, lateral)
  const lamps: Lamp[] = []
  const crown = (tier: number, base: number) => leafy(far(tier, base), s.night, light.on, anchor(tier))
  for (const { block, item } of bodies) {
    if (block) {
      const p = print(block.tier, block.foot, block.beyond)
      paintBlock(ctx, block, far(block.tier, block.foot), light, lamps, s.windows, pen(p.tier), seatOf(block, ground), edges.get(block), p)
    } else if (item.kind === 'tower') {
      const p = print(item.tier, item.base)
      paintDrawnTower(ctx, item, far(item.tier, item.base), light, s, lamps, pen(p.tier), p)
    } else if (item.kind === 'tree') tree(ctx, grown(item.tree), crown(item.tier, item.tree.base), s, leaf, rockOf(desc, env, item.tree.seed))
    else lamps.push(...paintTownGlyph(ctx, { ...item.glyph, tones: inkedTones(item.glyph.tones, lit) }, s))
  }
  for (const { tree: t, tier } of townFronts(desc.items)) tree(ctx, t, crown(tier, t.base), s, leaf, rockOf(desc, env, t.seed))
  grain(ctx, env, 13, GRAIN * (1 - 0.4 * s.night))
  drawLamps(ctx, lamps, 1 / env.scale)
}

/** The ground's shade ink under a body: the town's shade gone toward its deep, as the land's own shade block is. */
const shadeInk = (t: Tones) => mix(t.shade, t.deep, CAST_INK)

/** A crown's shade, as the print cuts it: its own green a step down, not the walls' blue shade over it. */
const LEAF_SHADE = 0.3
/** A crown's leaf ink (Oklab a, b): the olive the land's own clumps are printed in. The model's far crowns take their
 *  air's teal; the print keeps their value and gives them this hue, `OLIVE_K` of the way by day (less by night), so a
 *  clump among the houses reads as a tree and never as a teal smear or a hail of pale balls. */
const OLIVE = { a: -0.035, b: 0.055 } as const, OLIVE_K = 0.85
/** A crown's step of value under the model's (Oklab L), its body's and its lit half's: a clump is a darker ink than the
 *  masonry about it, as the land's own clumps are. */
const LEAF_DOWN = { green: -0.09, lit: -0.05 } as const
/** A crown's darkness under its air (1 − its value over the air's) under which it keeps the least of its olive, over which
 *  all of it; that least share. */
const LEAF_AIR = [0.03, 0.22, 0.3] as const
/** How far a dull light lifts a crown toward its air, against the walls' lift: a clump stays a step under the masonry. */
const LEAF_LIFT = 0.3
function leafy(t: Tones, night: number, on: number, anchor?: Anchor): Tones {
  // Under an even sky the leaf keeps half its olive: the dull light greys it as it greys the land's clumps.
  // A crown deep in its air (into the sun's glare) keeps less of its olive: the air has taken its colour as its value.
  const clear = LEAF_AIR[2] + (1 - LEAF_AIR[2]) * smoothstep(LEAF_AIR[0], LEAF_AIR[1], 1 - lightness(t.green) / Math.max(0.05, lightness(t.mist)))
  const k = OLIVE_K * (1 - 0.7 * night) * (0.5 + 0.5 * on) * clear, day = 1 - night, olive = (rgb: RGB, by: number) => {
    const lab = labOf(rgb)
    return rgbOfLab({ l: Math.max(0, lab.l + by * day), a: lab.a + (OLIVE.a - lab.a) * k, b: lab.b + (OLIVE.b - lab.b) * k })
  }
  const shade = olive(mix(t.green, t.deep, LEAF_SHADE), LEAF_DOWN.green), green = olive(t.green, LEAF_DOWN.green)
  const greenLit = olive(t.greenLit, LEAF_DOWN.lit)
  if (!anchor?.k) return { ...t, green, greenLit, shade }
  // In a dull light a crown is a block of its ground's value, a little darker, still green.
  const tint = anchorOf(anchor, LEAF_LIFT)
  return { ...t, green: tint(green, LEAF_ANCHOR.green, LEAF_ANCHOR.hue), greenLit: tint(greenLit, LEAF_ANCHOR.lit, LEAF_ANCHOR.hue),
    shade: tint(shade, LEAF_ANCHOR.green - 0.04, LEAF_ANCHOR.hue) }
}

/**
 * A crown's lit half: the side the town's light leans to (the sky's brighter side under an even sky), by day at least
 * a fair share of the crown, so a clump reads as foliage in the light and not as a dark ball; the direct light's own lean
 * where that is the stronger.
 */
function leafLight(l: TownLight, lateral: number): number {
  const lean = Math.max(-1, Math.min(1, LEAF_TURN * (l.left - l.right)))
  // Its least lit share is the direct light's: in a dull light a crown is its shade, with no sunlit half to speak of.
  const least = LEAF_LEAST * l.on
  const k = Math.abs(lean) > Math.abs(lateral) ? lean : lateral
  return Math.sign(k || 1) * Math.min(1, Math.max(Math.abs(k), least))
}


function grown(tree: TreeDesc): TreeDesc {
  const by = Math.max(GROWN, GROWN_MIN / tree.w)
  return { ...tree, w: tree.w * by, h: tree.h * Math.min(by, GROWN_TALL) }
}

/** Each tier's tones as its rows recede: the farther up the place a body stands, the more of its air lies before it. */
function receding(items: readonly OutsideItem[], tiers: readonly Tones[]) {
  const feet = items.map((i) => i.kind === 'box' ? (i.beyond ? Infinity : i.foot) : i.kind === 'tower' ? i.base : -Infinity)
    .filter(Number.isFinite)
  const near = Math.max(...feet, 0), span = Math.max(1, near - Math.min(...feet, near))
  const walls = items.flatMap((i) => i.kind === 'box' && !i.beyond ? [tiers[i.tier].wall[1]] : [])
  const aloft = walls.length ? Math.max(...walls) - Math.min(...walls) : 0
  const deep = RECEDE * Math.min(1, span / RECEDE_OVER) * Math.max(0, 1 - aloft / TIERS_OWN)
  const made = new Map<number, Tones>()
  const at = (tier: number, foot: number) => {
    const step = Math.round(8 * Math.min(1, Math.max(0, (near - foot) / span))), key = tier * 16 + step
    let tones = made.get(key)
    if (!tones) made.set(key, tones = aired(tiers[tier], (deep * step) / 8))
    return tones
  }
  /** How far up the place's rows a foot stands: 0 its nearest, 1 its farthest. */
  return Object.assign(at, { depth: (foot: number) => Math.min(1, Math.max(0, (near - foot) / span)) })
}

const LIGHTS: ReadonlySet<string> = new Set(['win', 'gold', 'mist'])

function aired(t: Tones, share: number): Tones {
  const out = { ...t }
  for (const key of Object.keys(t) as (keyof Tones)[]) if (!LIGHTS.has(key)) out[key] = mix(t[key] as RGB, t.mist, share)
  out.green = mix(out.green, out.deep, LEAF)
  return out
}
