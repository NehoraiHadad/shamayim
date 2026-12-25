import type { LayerDesc } from '../model/types'
import type { PaintedKind } from './contract'

/**
 * The scene's styles by id, and what the compositor must know of their painters without loading them: which layers are
 * all light and which a style paints its own way. The painters themselves (`painters.ts`, ~150 kB compressed) run in the
 * paint worker; the page loads them only where there is none (`compose/pagePainters.ts`). `hands.test.ts` holds these lines to
 * the painters.
 */
interface Hand {
  /** The kinds it paints otherwise than the default style does. */
  readonly own: readonly PaintedKind[]
}

const HANDS = {
  real: { own: [] },
  drawn: { own: ['sky', 'bodies', 'cloudSheet', 'cloudCells', 'shafts', 'edge', 'fall', 'mist', 'plane', 'canopy', 'water', 'outside'] },
} satisfies Record<string, Hand>

export type SceneStyle = keyof typeof HANDS
export const SCENE_STYLES = Object.keys(HANDS) as readonly SceneStyle[]
export const DEFAULT_STYLE: SceneStyle = 'real'

export const isSceneStyle = (value: unknown): value is SceneStyle => SCENE_STYLES.includes(value as SceneStyle)

/** The kinds that are all light in every style (`lightOnly`): a light part, over a form that draws nothing. The rest have no light part. */
const ALL_LIGHT: ReadonlySet<LayerDesc['kind']> = new Set<PaintedKind>(['plane', 'canopy', 'water', 'farCities', 'marks', 'mist', 'smoke', 'sheen', 'outside'])

/** What the caches ask of a layer's painter besides painting. */
export interface PainterTraits { light?: unknown; formless?: (desc: never) => boolean }
const LIGHT: PainterTraits = { light: true, formless: () => true }, FORM: PainterTraits = {}

/** The traits of a layer's painter in any style, known without it. */
export const traitsOf = (desc: LayerDesc): PainterTraits => (ALL_LIGHT.has(desc.kind) ? LIGHT : FORM)

/** What a layer's keys carry of the style: nothing where it has the default's painter, so a switch repaints only what differs. */
export const styleKey = (desc: LayerDesc, style: SceneStyle) =>
  ((HANDS[style].own as readonly string[]).includes(desc.kind) ? `~${style}` : '')
