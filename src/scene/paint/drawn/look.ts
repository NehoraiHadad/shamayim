import type { Look } from '../contract'
import { DRAWN_LIGHT } from './light'
import { drawnSkyBase } from './sky'

/** The drawn hand's light and its own base of the sky. */
export const DRAWN_LOOK: Look = { light: DRAWN_LIGHT, skyBase: drawnSkyBase }
