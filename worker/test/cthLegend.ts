import type { Decoded } from '../src/png'
import type { RampStop } from '../src/cthRamp'

/**
 * How `CTH_RAMP` was made from EUMETView's legend for `msg_fes:cth` (GetLegendGraphic, 640×80 px, recorded as
 * `fixtures/cth-legend.png`). The colour bar runs along rows 4–47; its tick marks (rows 50–53) stand at pixel columns
 * 148–149 (320 m), 270–271, 392–393, 514–515 and 634–635 (16000 m), labelled every 3920 m, so the scale is linear
 * from 320 m at x = 149.0 to 16000 m at x = 635.0. Row 25 is read from column 149 to 634 (the end columns are
 * anti-aliased); runs of one colour become one stop at their middle.
 */
export const LEGEND_ROW = 25
const FIRST = 149, LAST = 634
const M0 = 320, M1 = 16000, X0 = 149, X1 = 635

export function legendRamp(legend: Decoded): RampStop[] {
  const stops: RampStop[] = []
  let run: { rgb: [number, number, number]; from: number; to: number } | null = null
  const flush = () => {
    if (!run) return
    const x = (run.from + run.to) / 2 + 0.5
    stops.push([...run.rgb, Math.round(M0 + ((x - X0) / (X1 - X0)) * (M1 - M0))])
  }
  for (let x = FIRST; x <= LAST; x++) {
    const o = (LEGEND_ROW * legend.width + x) * 4
    const rgb: [number, number, number] = [legend.rgba[o], legend.rgba[o + 1], legend.rgba[o + 2]]
    if (run && run.rgb.every((v, i) => v === rgb[i])) run.to = x
    else { flush(); run = { rgb, from: x, to: x } }
  }
  flush()
  return stops
}

/** The table as TypeScript source, six stops a line, to paste into `src/cthRamp.ts`. */
export function rampSource(stops: readonly RampStop[]): string {
  const lines: string[] = []
  for (let i = 0; i < stops.length; i += 6) lines.push(`  ${stops.slice(i, i + 6).map((s) => `[${s.join(', ')}]`).join(', ')},`)
  return lines.join('\n')
}
