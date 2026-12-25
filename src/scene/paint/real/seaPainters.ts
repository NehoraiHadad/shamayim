import { lightOnly, type Painters } from '../contract'
import { paintRealCanopy } from './canopy'
import { paintRealWater } from './sea/water'

/** The hand's own painters of the trees and the sea. */
export const SEA_PAINTERS: Partial<Painters> = {
  canopy: lightOnly(paintRealCanopy),
  water: lightOnly(paintRealWater),
}
