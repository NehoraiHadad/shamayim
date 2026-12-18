/**
 * Heat load (עומס חום), as the Israel Meteorological Service words it: the discomfort index of Prof. Ezra Zohar after
 * E.C. Thom (1959), the arithmetic mean of the dry-bulb and the wet-bulb temperature, DI = 0.5·Td + 0.5·Tw, in "יא״נ"
 * (numerically °C). IMS, "עומס החום ומקדם אי הנוחות" (August 2022, ref. 4000-0804-2022-0000016):
 * https://ims.gov.il/sites/default/files/inline-files/הסבר על עומס החום ומקדם אי הנוחות_290822_0.pdf
 *
 * Its six categories (the IDF's definitions, adopted by the IMS): under 22 none, 22–23.9 light, 24–25.9 mild,
 * 26–27.9 moderate, 28–29.9 heavy, 30 and over extreme. The same note's table: 36 °C at 20 % is already heavy (28.3),
 * at 40 % extreme; 34 °C at 55 % is extreme.
 */

export type HeatLoadCategory = 'none' | 'light' | 'mild' | 'moderate' | 'heavy' | 'extreme'

/**
 * Wet-bulb temperature (°C) from air temperature (°C) and relative humidity (%), Stull (2011), "Wet-Bulb Temperature from
 * Relative Humidity and Air Temperature", J. Appl. Meteor. Climatol. 50, 2267–2269: within about 0.3 °C for RH 5–99 %
 * and −20…50 °C at sea-level pressure (the IMS table's own range). Humidity is held to that range.
 */
export function wetBulb(t: number, rh: number): number {
  const h = Math.min(99, Math.max(5, rh))
  return t * Math.atan(0.151977 * Math.sqrt(h + 8.313659)) + Math.atan(t + h) - Math.atan(h - 1.676331)
    + 0.00391838 * h ** 1.5 * Math.atan(0.023101 * h) - 4.686035
}

/** The IMS discomfort index, ½·T + ½·Tw. */
export function heatLoad(t: number, rh: number): number {
  return 0.5 * t + 0.5 * wetBulb(t, rh)
}

const BANDS: [number, HeatLoadCategory][] = [[30, 'extreme'], [28, 'heavy'], [26, 'moderate'], [24, 'mild'], [22, 'light']]

export function heatLoadCategory(di: number): HeatLoadCategory {
  return BANDS.find(([from]) => di >= from)?.[1] ?? 'none'
}

/** The hour of a set with the highest heat load, among those whose humidity is known; null when none is. */
export function peakHeatLoad<H extends { time: string; temperature: number; humidity: number | null }>(
  hours: readonly H[],
): { value: number; time: H['time'] } | null {
  let best: { value: number; time: H['time'] } | null = null
  for (const h of hours) {
    if (h.humidity === null) continue
    const value = heatLoad(h.temperature, h.humidity)
    if (!best || value > best.value) best = { value, time: h.time }
  }
  return best
}
