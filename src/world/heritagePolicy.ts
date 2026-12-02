import type { Landmark } from '../data/landmarks/types'

/*
 * Which landmarks come first (owner, 2 Dec 2026): "We live in the State of Israel. Other elements being here does not
 * make them the main thing that must be shown." Jewish and Israeli sites first, in one place; how they are drawn
 * (recognisable through shape, colour and light, never through exaggerated height) is the painters' business.
 *
 * - The bonus applies only to the contest between landmarks (`rank.ts` `score`). It hides nothing by itself: what is
 *   never drawn stays with the mosque veto (`neighbourPolicy.ts`), which holds for neighbours and Jewish places alike.
 * - A place keeps its own single most important building (owner decision 2, 2 Dec 2026: Nazareth, Mi'ilya, Daliyat
 *   al-Karmel): that one takes no demotion in its own portrait (`ownMain`). A mosque among them would be offered too,
 *   but no glyph draws a minaret yet (`drawableMark.ts`).
 * - The hand-drawn icons (`curated.ts`) are exempt from the religion rules: the Shrine of the Báb is Haifa's sign.
 */

/** Score points: a synagogue or Jewish heritage site (yeshivot and tombs are mapped as synagogues). */
export const JEWISH_BONUS = 2
/** Score points: a national icon drawn by hand (`curated.ts`), whatever its kind. */
export const NATIONAL_BONUS = 2
/** Score points: a church, so that nine famous churches within 2 km do not crowd Jerusalem's own signs. */
export const CHURCH_DEMOTION = -3
/** Churches one frame shows at most (`marks.ts` `oneChurch`). */
export const CHURCHES_PER_FRAME = 1

export function heritageBonus(mark: Pick<Landmark, 'kind' | 'source'>): number {
  if (mark.source === 'curated') return NATIONAL_BONUS
  if (mark.kind === 'synagogue') return JEWISH_BONUS
  if (mark.kind === 'church') return CHURCH_DEMOTION
  return 0
}

/** The place's own single most important building keeps its standing: no demotion, a bonus still counts. */
export const ownMainBonus = (mark: Pick<Landmark, 'kind' | 'source'>) => Math.max(0, heritageBonus(mark))

/** Keep the frame's first `CHURCHES_PER_FRAME` churches (callers order the place's own marks first) and drop the rest. */
export function oneChurch<T extends { kind: string }>(marks: readonly T[]): T[] {
  let churches = 0
  return marks.filter((mark) => mark.kind !== 'church' || ++churches <= CHURCHES_PER_FRAME)
}
