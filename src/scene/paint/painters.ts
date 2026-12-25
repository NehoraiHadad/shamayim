import type { LayerDesc } from '../model/types'
import type { PaintedKind, Painter, Painters } from './contract'
import { DRAWN_PAINTERS } from './drawn/painters'
import { DEFAULT_STYLE, type SceneStyle } from './hands'
import { REAL_PAINTERS } from './real/painters'

/**
 * Each style's painters: what paints, without what lights (`looks.ts`), so the paint worker loads no model light. A style is
 * its folder, its lines here and its lines in `hands.ts`, `looks.ts` and `styles.ts`.
 */
export const PAINTERS: Readonly<Record<SceneStyle, Painters>> = {
  real: REAL_PAINTERS,
  drawn: DRAWN_PAINTERS,
}

/** A style's painter of a layer (none for the contrails, which the surface lays itself). */
export function painterOf(desc: LayerDesc, style: SceneStyle = DEFAULT_STYLE): Painter | undefined {
  return PAINTERS[style][desc.kind as PaintedKind] as Painter | undefined
}
