import type { Style } from './contract'
import { DRAWN } from './drawn'
import type { SceneStyle } from './hands'
import { REAL } from './real'

/** The scene's styles whole, painters and light: one world, one model, several hands. The ids are `hands.ts`'s. For tests and tools: the app takes `looks.ts` on the page and `painters.ts` in the worker. */
export const STYLES: Readonly<Record<SceneStyle, Style>> = {
  real: REAL,
  drawn: DRAWN,
}
