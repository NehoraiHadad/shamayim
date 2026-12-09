import { sunLight, type Aerosol } from './sceneLight'

/**
 * Afterglow (and its dawn twin): once the sun is down, the valley lies in Earth's shadow but clouds above it still see
 * the sun. The shadow climbs as the sun sinks, so low clouds go grey first and the highest keep their colour longest.
 * From ~3° above the horizon until ~5° below it, when even cirrus at ~10 km falls into the shadow; published until
 * ~7° below for Earth's shadow on the eastern (dawn: western) sky.
 */
export const AFTERGLOW = { from: 3, to: -7 } as const

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

/**
 * The light still reaching the clouds: the sun's colour through ever longer air (gold, orange, red), turning to the
 * afterglow's salmon rose as the sun sinks, when only red direct light is left and the blue of the sky above mixes into
 * the lit cloud faces; then, as the Earth's shadow climbs and only the highest cloud still sees the sun, toward a dusky
 * violet. A rose-orange, not a magenta: the direct light that is left is red and orange (its green above its blue), and the
 * blue sky's share only turns it violet once the direct red has nearly gone (photometry of the Levant's dusk: the lit
 * cloud faces read ~10–20° of hue, the "Belt of Venus" and the dying glow ~300–330°).
 */
export function afterglowColour(altitude: number, air: Aerosol = {}) {
  const { rgb } = sunLight(Math.max(0.3, altitude), air)
  const rose = 0.85 * smooth(-altitude / 2.5)
  const violet = 0.55 * smooth((-altitude - 3) / 3)
  return rgb.map((v, i) => {
    const warm = v + (ROSE[i] - v) * rose
    return warm + (VIOLET[i] - warm) * violet
  }) as [number, number, number]
}

/** The afterglow on a cloud face just after sunset: a salmon rose-orange. */
const ROSE = [1, 0.6, 0.36] as const
/** The last of it, the highest cloud in the climbing shadow lit red and filled by the blue sky: a dusky violet. */
const VIOLET = [0.74, 0.56, 0.8] as const
