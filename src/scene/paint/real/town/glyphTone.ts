import type { GlyphKind } from '../../../../world/glyphSpecs'
import type { GlyphDesc, RGB } from '../../../model/types'
import { dressed } from './material'

/*
 * A town's own landmark among its houses, in the real hand: the houses wear their plaster's warmth (`finishOf`, mostly
 * whitewash and cream), and a synagogue or church stood among them in the receivers' bare plaster read bluer and greyer
 * than every wall beside it, a grey cut-out in a warm village. It takes the cream of the houses' finishes here, at its
 * own light (the reflectance's luminance kept): the model's tones, the haze its true distance gives them, are left as
 * they are (`landmarkToneAssertions`), and a famous far landmark keeps its own colours and contrast.
 */

/** Cream plaster's hue against the bare plaster (linear, per channel; a luminance of 1). */
const CREAM: RGB = [1.08, 1, .86]
/** The town's buildings that stand among its houses (not its industry, its icons or its fields). */
const AMONG: ReadonlySet<GlyphKind> = new Set<GlyphKind>(['synagogue', 'church', 'castle', 'homes', 'waterTower'])

export function warmGlyph(g: GlyphDesc): GlyphDesc {
  if (g.famous || !g.surfaces || !AMONG.has(g.kind)) return g
  const w = (c: RGB) => dressed(c, CREAM, [0, 0, 0], 0)
  const pair = (p: readonly [RGB, RGB]) => [w(p[0]), w(p[1])] as const
  const t = g.tones, s = g.surfaces
  return { ...g,
    tones: { ...t, wall: w(t.wall), shade: w(t.shade), deep: w(t.deep), rim: w(t.rim), lit: w(t.lit), stone: w(t.stone),
      stoneLit: w(t.stoneLit) },
    surfaces: { ...s, wall: pair(s.wall), stone: pair(s.stone), round: s.round.map(w), eave: w(s.eave) },
    ...(g.windowWall ? { windowWall: w(g.windowWall) } : {}),
    ...(g.shadowTones ? { shadowTones: { deep: w(g.shadowTones.deep), shade: w(g.shadowTones.shade) } } : {}) }
}
