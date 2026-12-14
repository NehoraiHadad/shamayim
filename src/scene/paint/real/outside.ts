import { smoothstep } from '../../../domain/smoothstep'
import type { LayerOf, TreeDesc } from '../../model/types'
import { castShadow, TOWER_CAST, TOWER_CONTACT } from '../shared/town/castShadow'
import { drawGlyph, drawLamps, glyphShadow, glyphLight } from '../shared/town/glyphs'
import type { Lamp } from '../shared/town/glyphs/kit'
import { mix, type Ctx2D, type PaintEnv } from '../shared/base/hand'
import { grain, rockOf } from '../shared/town/marks'
import { paintBox } from './outsideBox'
import { stripPhase } from '../shared/town/stripPhase'
import { hairOf } from '../shared/land/water'
import { paintPass } from '../shared/base/paintPass'
import { paintTower } from './outsideTower'
import { alleysOf } from './town/alleys'
import { realFronts } from './town/fronts'
import { paintTree } from './outsideTree'
import { offSea, paintRealSea } from './sea/outsideSea'
import { paintFoldedWindows } from './town/foldedWindows'
import { nightLight, paintStreetLight, paintWindowBloom } from './town/nightTown'
import { paintNightWater } from './town/nightWater'
import { apron, shadowedGround } from './town/apron'
import { leafy } from './town/leaf'
import { crownOf, paintCrownMark } from './town/crowns'
import { itemsKey } from './town/itemsKey'
import { softenTown } from './town/soften'
import { warmGlyph } from './town/glyphTone'

/*
 * The place seen from outside (stage C5, variant B) in the enriched hand.
 * REFERENCE looked at: the skyline study's B stills (docs/design/qa/true-scene/skyline/telaviv-1630.png, haifa-1100.png:
 * the dense mass with spires and named towers out of it), v1b's Haifa (docs/design/qa/styles/v1b/hero.png: a city on its
 * hill as small stone boxes with a lit face, dark window rows, a few towers), and photographs of Tel Aviv's and Haifa's
 * skylines from the north at dusk (towers as glass shafts with a bright edge on the sun's side, the low city a mottle of
 * pale blocks under them, window rows as fine horizontal texture, red lights on the tall tops by night).
 * C5b: the sea out to its horizon (the place's own ground is the near plane's), the sky's light on the mass under any
 * cloud (tops lighter, feet darker, the face to the brighter sky).
 * MEDIUM: the scene's flat opaque bodies cut from the ridge colour, hard edges, no outline; one light: the face toward
 * the true sun lit, the other in shade; haze in the tones (by row); a mass is many boxes, each its own plaster, its roof
 * edge catching the sky. ORDER: the coastal sea (its body, waves, the light's path, the shore) → the cast
 * shadows of towers, boxes and marks (and, with the light ahead, toward the eye: `town/apron`) → the grain over that ground (the land's tooth: plaster, glass, the marks and the
 * trees keep clean faces, no salt on a wall at 2×) → the bodies back to front (beyond the place, then the place by where
 * it stands), each with its street's shade on what stands behind it (`town/alleys`, `town/bodyForm`) and a clay roof
 * with the grain again, its own tooth, and half with a tree's dark crown at a corner (`town/crowns`) → the small trees before the houses' feet (`town/fronts`) → lamps and halos
 * (windows lit by night, aviation lights), which no grain dulls. By night the town's own light with them
 * (`town/nightTown`): on the street behind each nearer body, round the windows, down the sea.
 * Screen px. Pure: randomness only from the items' seeds.
 */

/** A box's own contact and cast: lighter than a tower's, a low body's shadow being short and open to the sky. */
const BOX_CONTACT = { alpha: .35, height: .6 }
/** How much darker than the shadowed ground a body's contact is (the ground under its eave sees little sky). */
const CONTACT_DARK = .35
/** The darkness (`Shine.night`) over which the trees' crowns among the blocks fade out (`town/crowns`): a dark crown on
 *  a dark slope only hides the town's lights. Their form stays (the light never moves the geometry). */
const CROWNS_DARK: readonly [number, number] = [.45, .8]
const BOX_CAST = { alpha: .6, inset: 0, edgeY: -.15, tipY: .35, bottomY: .8, tipInset: (reach: number) => Math.min(.8, reach) }

/** The place seen from outside, back to front. */
export function paintOutside(ctx: Ctx2D, desc: LayerOf<'outside'>, env: PaintEnv): void {
  const { shine: s, tiers } = desc
  const lateralLight = glyphLight(s), night = nightLight(desc)
  // The place's own land is the near plane's (it prints the town's ground in the ground's own material).
  if (desc.sea) paintPass(ctx, 'background', () => paintRealSea(ctx, desc.sea!, s, stripPhase(desc, env), hairOf(env)))
  // The casts in the ground's own dark (its contact the darker), not the walls' blue grey.
  const shadows = tiers.map((t) => shadowedGround(t, desc.land?.tone))
  const casts = shadows.map((shade) => ({ shade, deep: mix(shade, [0, 0, 0], CONTACT_DARK) }))
  for (const item of desc.items) {
    if (item.kind === 'tower') {
      castShadow(ctx, item, casts[item.tier], s.cast, TOWER_CONTACT, TOWER_CAST)
      apron(ctx, item.x, item.base, item.w, item.h, shadows[item.tier], s.cast, TOWER_CAST.alpha)
    } else if (item.kind === 'box') {
      castShadow(ctx, { x: item.x, base: item.foot, w: item.w, h: item.foot - item.top }, casts[item.tier], s.cast, BOX_CONTACT, BOX_CAST)
      apron(ctx, item.x, item.foot, item.w, item.foot - item.top, shadows[item.tier], s.cast, BOX_CAST.alpha)
    } else if (item.kind === 'mark') glyphShadow(ctx, item.glyph, s)
  }
  // The ground's grain is of the background; a roof's (its clay's tooth) belongs to the body, like its paint.
  const tooth = () => grain(ctx, env, 13, 1 - .4 * s.night)
  paintPass(ctx, 'background', () => offSea(ctx, desc.sea, desc.bounds, tooth))
  const lamps: Lamp[] = [], geometry = itemsKey(desc.items, desc.key), alleys = alleysOf(desc.items, geometry)
  const crowns = 1 - smoothstep(CROWNS_DARK[0], CROWNS_DARK[1], s.night)
  const paintCrown = (tree: TreeDesc, tier: number) => {
    ctx.globalAlpha = crowns
    paintCrownMark(ctx, tree, leafy(tiers[tier]), lateralLight)
    ctx.globalAlpha = 1
  }
  for (const [i, item] of desc.items.entries()) {
    if (item.kind === 'box' || item.kind === 'tower') {
      const f = desc.receivers[item.tier][item.receiver], tones = tiers[item.tier]
      if (item.kind === 'box') {
        const crown = crownOf(item)
        if (crown?.behind) paintCrown(crown.tree, item.tier)
        paintBox(ctx, item, tones, s, lamps, f, desc.accessories[item.tier], env.scale, alleys[i], tooth, casts[item.tier].deep,
          desc.haze?.[item.tier])
        if (crown && !crown.behind) paintCrown(crown.tree, item.tier)
      }
      else paintTower(ctx, item, tones, s, lamps, f, env.scale, alleys[i], casts[item.tier].deep, desc.haze?.[item.tier])
    }
    else if (item.kind === 'tree') {
      paintPass(ctx, 'background', () => paintTree(ctx, item.tree, leafy(tiers[item.tier]), s, lateralLight, rockOf(desc, env, item.tree.seed)))
    }
    else lamps.push(...drawGlyph(ctx, warmGlyph(item.glyph), s))
    // The lit rooms show from the walls' first shade (the model's dusk share); the streets only once it is dark.
    if (s.windows > 0) paintFoldedWindows(ctx, item, tiers, s)
    if (night) paintStreetLight(ctx, env, item, night)
  }
  // The small trees before the houses' feet, after the houses (they belong to the town: no background pass).
  for (const { tree, tier } of realFronts(desc.items, geometry)) paintTree(ctx, tree, leafy(tiers[tier]), s, lateralLight, rockOf(desc, env, tree.seed))
  softenTown(ctx, desc.items, env, desc.bounds)
  if (night && desc.sea) paintNightWater(ctx, desc.sea, desc.items, night, stripPhase(desc, env))
  if (night) paintWindowBloom(ctx, env, lamps, night)
  drawLamps(ctx, lamps, 1 / env.scale)
}
