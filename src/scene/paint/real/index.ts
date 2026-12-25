import type { Style } from '../contract'
import { REAL_LOOK } from './look'
import { REAL_PAINTERS } from './painters'

/** The real hand. */
export const REAL: Style = { id: 'real', painters: REAL_PAINTERS, ...REAL_LOOK }
