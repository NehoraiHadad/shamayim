import type { Look } from './contract'
import { DRAWN_LOOK } from './drawn/look'
import type { SceneStyle } from './hands'
import { REAL_LOOK } from './real/look'

/** Each style's light and sky, without its painters: what the page's own thread asks of a style (the painting is the worker's). */
export const LOOKS: Readonly<Record<SceneStyle, Look>> = {
  real: REAL_LOOK,
  drawn: DRAWN_LOOK,
}
