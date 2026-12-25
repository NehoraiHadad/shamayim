import type { Style } from '../contract'
import { DRAWN_LOOK } from './look'
import { DRAWN_PAINTERS } from './painters'

/** The drawn hand (docs/design/ILLUSTRATION.md, the v1b stills). */
export const DRAWN: Style = { id: 'drawn', painters: DRAWN_PAINTERS, ...DRAWN_LOOK }
