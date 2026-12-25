import { lightOnly, type Painters } from '../contract'
import { paintRealPlane } from './land/plane'

/** The hand's own painters of the land. */
export const LAND_PAINTERS: Partial<Painters> = { plane: lightOnly(paintRealPlane) }
