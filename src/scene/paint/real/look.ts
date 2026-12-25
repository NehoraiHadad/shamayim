import type { StyleLight } from '../../model/styleLight'
import type { Look } from '../contract'

/** The model's own light, with its place for the clouds it goes through and what it falls on, and the near fall's larger tile. */
const REAL_LIGHT: StyleLight = { key: 'real', lamp: ['cloudSheet', 'plane'], fallTile: { x: 2, y: 1 } }

/** The real hand's light; its sky's base is the model's. */
export const REAL_LOOK: Look = { light: REAL_LIGHT }
