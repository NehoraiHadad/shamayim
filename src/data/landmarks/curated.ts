import { distanceOf } from './project'
import type { Landmark, MarkKind } from './types'

/**
 * The few landmarks still drawn by hand (docs/design/TRUE-SCENE-PLAN.md, step b). Every other landmark is chosen from
 * the data by its fame (`fame.ts`) and drawn with its kind's generic glyph: Shalom
 * Meir, the Sail Tower and Dagon as towers, Reading's chimney, Bazan's cooling tower. These stay because no generic
 * glyph or no mapped object says what they are:
 * - the Western Wall: no kind for a wall (OpenStreetMap maps it as a place of worship, which would draw a synagogue);
 * - the Shrine of the Báb: no kind for a Bahá'í shrine, and its golden dome is Haifa's own sign;
 * - Azrieli Center: three towers, round, triangular and square, read as one sign of Tel Aviv, not as three towers;
 * - the Chords Bridge: OpenStreetMap maps bridges as lines, which the landmark data does not keep;
 * - the Tower of David: drawn with the generic castle glyph, but national, and known in the data only by Wikidata.
 * An icon stands in for the mapped objects at its spot (`replaces`): the anonymous towers of Azrieli Center, the Wall's
 * own place of worship, and the mosques of the Temple Mount (the Wall is drawn without the Dome of the Rock: owner,
 * 2026-11-17).
 */
export interface Icon {
  mark: Landmark
  replaces?: { kinds: MarkKind[]; km: number }[]
}

type Mark = Omit<Landmark, 'source' | 'fame' | 'kind'> & { kind?: MarkKind }
/** A curated mark: drawn by its own icon (`custom`, by `glyph`), or by its kind's generic glyph when one says it. */
const icon = (value: Mark, replaces?: Icon['replaces']): Icon => ({
  mark: { kind: 'custom', ...value, source: 'curated', fame: 2 }, ...(replaces ? { replaces } : {}) })

export const ICONS: Icon[] = [
  icon({ id: 'jerusalem-bridge', glyph: 'jerusalem-bridge', nameHe: 'גשר המיתרים', lat: 31.7885, lon: 35.2004, heightM: 118 },
    [{ kinds: ['bridge'], km: .3 }]),
  icon({ id: 'jerusalem-wall', glyph: 'jerusalem-wall', nameHe: 'הכותל', lat: 31.7768, lon: 35.2344, heightM: 19 },
    [{ kinds: ['synagogue'], km: .1 }, { kinds: ['minaret'], km: .4 }]),
  // The Tower of David: the citadel by the Jaffa Gate, as a generic castle, its crenellated walls and keep without the
  // Ottoman minaret (owner, 2 Dec 2026). OpenStreetMap maps it as a castle known only by Wikidata, so a monastery
  // outranked it; it stands in for that twin. Its walls and towers rise about 20 m over the moat.
  icon({ id: 'jerusalem-citadel', kind: 'castle', nameHe: 'מגדל דוד', lat: 31.77607, lon: 35.22808, heightM: 20 },
    [{ kinds: ['castle'], km: .15 }]),
  icon({ id: 'tel-aviv-azrieli', glyph: 'tel-aviv-azrieli', nameHe: 'מרכז עזריאלי', lat: 32.0746, lon: 34.7916, heightM: 187 },
    [{ kinds: ['highrise'], km: .3 }]),
  icon({ id: 'haifa-bab', glyph: 'haifa-bab', nameHe: 'מקדש הבאב', lat: 32.8146, lon: 34.9871, heightM: 11 }), // https://en.wikipedia.org/wiki/Shrine_of_the_B%C3%A1b
]

/**
 * Icons that read by their face and shape, not their height: the Wall, low and long; the bridge, its pylon and harp; the
 * citadel, its walls. They stand at their true depth, and the blocks in front of them give way (`world/place.ts`
 * `openedAround`, owner, 2 Dec 2026), down to the share of the icon's height (from its foot) that may stay hidden: none
 * before the Wall, whose plaza is open ground; little under the bridge, which spans open road at the city's entrance; the
 * citadel's foot, as the streets by the Jaffa Gate would hide it.
 */
export const OPENS_AROUND: ReadonlyMap<string, number> = new Map([
  ['jerusalem-wall', 0], ['jerusalem-bridge', .08], ['jerusalem-citadel', .2]])

/** How far an icon is offered to a place: the landmark strip's own reach (`overpass.ts`, `israelData.ts`). */
const ICON_KM = 30

/**
 * The place's landmarks with the icons in its reach added, and the mapped objects each icon stands in for left out.
 */
export function withIcons(place: { lat: number; lon: number }, marks: Landmark[]): Landmark[] {
  const icons = ICONS.filter(({ mark }) => distanceOf(place, mark) <= ICON_KM)
  if (!icons.length) return marks
  const replaced = (mark: Landmark) => icons.some(({ mark: at, replaces }) => replaces?.some(({ kinds, km }) =>
    kinds.includes(mark.kind) && distanceOf(at, mark) <= km))
  return [...marks.filter(mark => mark.source === 'curated' || !replaced(mark)), ...icons.map(({ mark }) => mark)]
}
