/** Scene drawing box (px). The SVG stretches horizontally; heights are fixed. */
export const SCENE_W = 375
/**
 * The foot of the modelled land: the frame the eye, the ridges, the village and the sun's path are laid in (the nearest
 * ground the terrain's rays reach is drawn at or above it). Everything the world places keeps to it.
 */
export const LAND_FOOT = 128
/**
 * The foreground strip under the modelled land (the ground at the eye's feet, looking down more steeply), so the land has
 * room without the sky giving any, and the card is lowered by as much. 40 px (Dec 2026) showed too much of the nearest
 * ground, the part the data paints least well; the owner halved it to 20 px.
 */
export const SCENE_EXTEND = 20
/** The figure's full height: the modelled land and its foreground strip. */
export const SCENE_H = LAND_FOOT + SCENE_EXTEND
/** y of the sea-level line and of the valley floor where the village sits. */
export const SEA_Y = 72
export const FLOOR_Y = 96
/** The old fixed horizon line, used when no ridge is known. */
export const HORIZON_Y = 70
