import type { Part, Shape } from './shape'

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
const UMBRELLA: readonly [number, number, number] = [6.2, 2.6, -3]
const HAT: readonly [number, number, number] = [0, 0, 8]

/** The darker back shows through the sag between the pegs. A narrow bound edge rolls over it. */
const NECK: Part[] = [
  { d: 'M-7 1.3Q0 2.8 7 1.3Q0 9-7 1.3Z', as: 'inner' },
  { d: 'M-1.2 2.2H1.2V3.9L0 4.2-1.2 3.9Z', as: 'tag' },
  { d: 'M-7 1.4Q0 9 7 1.4L6.3 3.8Q0 10-6.3 3.8Z', as: 'trim' },
  { d: 'M-5.6 4.6Q0 9.7 5.6 4.6', as: 'seam' },
]

export const SHAPES: Record<string, Shape> = {
  // Loose short sleeves, turned cuffs and a patch pocket with a folded lip.
  tee: { grain: 'weave', parts: [
    { d: 'M-8 1Q-14 3.4-16.4 8L-14.5 15.4Q-11.9 15-10.2 13.6C-9.4 20-10.9 26-10.6 32.7Q-6 34.3 0 33.4T10.6 33Q9.3 23 10.2 13.6Q11.9 15 14.5 15.4L16.4 8Q14 3.4 8 1Q0 3.4-8 1Z', as: 'cloth' },
    { d: 'M8 3Q4.8 12 4.6 33.1L11 33V11Z M10 14L15 16 15 8Z', as: 'shade' },
    ...NECK,
    { d: 'M-15 13.4Q-12 12.9-10.2 11.6V13.6Q-11.9 15-14.5 15.4ZM15 13.4Q12 12.9 10.2 11.6V13.6Q11.9 15 14.5 15.4Z', as: 'trim' },
    { d: 'M-10.2 13.6Q-9.8 7-12.8 5M10.2 13.6Q9.8 7 12.8 5M-9.6 30.8Q-6 32.4 0 31.5T9.6 31', as: 'stitch' },
    { d: 'M-8 12H-2.5V17L-5.3 18.5-8 17Z', as: 'seam' },
    { d: 'M-8 12H-2.5V13.5H-8Z', as: 'trim' },
    { d: 'M-7.7 11.9H-3', as: 'glint' },
  ] },
  // Raglan shoulders and Henley placket, with a soft crease above each cuff.
  longSleeve: { grain: 'weave', parts: [
    { d: 'M-8 1Q-14 2.4-17 6L-20.8 26.6L-20.3 29.8L-16 30.5L-14.5 27Q-14 20-10.9 13.4Q-10.1 24-11.5 34.6Q-1 37 11.5 34.6Q10 24 10.9 13.4Q14 20 14.5 27L16 30.5L20.3 29.8L20.8 26.6L17 6Q14 2.4 8 1Q0 3.4-8 1Z', as: 'cloth' },
    { d: 'M8 2.6Q5.7 16 4.4 35.5L11.5 35V13Z M11 14Q15 19 15 28L18 27 14 9Z', as: 'shade' },
    ...NECK,
    { d: 'M-6 4Q-11 7-10.9 13.4M6 4Q11 7 10.9 13.4M-10.2 32.7Q0 35 10.2 32.7', as: 'stitch' },
    { d: 'M-1.4 6.7H1.4V14H-1.4ZM-20.8 26.6L-15 27.8-16 30.5-20.3 29.8ZM20.8 26.6L15 27.8 16 30.5 20.3 29.8Z', as: 'trim' },
    { d: circle(0, 8.7, 0.62) + circle(0, 12, 0.62), as: 'tag' },
    { d: 'M-19.4 23.7L-15.6 26M19.4 23.7L15.6 26', as: 'seam' },
  ] },
  // A heavier knit gathers over a ribbed waistband. The two strands of the cable cross in relief.
  sweater: { grain: 'knit', parts: [
    { d: 'M-8.5 1Q-16 2-18.6 8L-21 25.5Q-21.4 27-20.4 27.6L-20.6 30.2L-15.6 31L-15 28Q-14 27-14.3 25L-12 15Q-13.6 31-11.6 32.2L-11.4 35.8Q0 37.3 11.4 35.8L11.6 32.2Q13.6 31 12 15L14.3 25Q14 27 15 28L15.6 31L20.6 30.2L20.4 27.6Q21.4 27 21 25.5L18.6 8Q16 2 8.5 1Q0 3.4-8.5 1Z', as: 'cloth' },
    { d: 'M8 3Q5 18 5.5 33L13 32V15Z M12 15L15 28 18 27 15 10Z', as: 'shade' },
    ...NECK,
    { d: 'M-11.6 32.2Q0 34 11.6 32.2L11.4 35.8Q0 37.3-11.4 35.8ZM-20.4 27.6L-15 28-15.6 31-20.6 30.2ZM20.4 27.6L15 28 15.6 31 20.6 30.2Z', as: 'trim' },
    { d: 'M-11.6 32.2Q0 34 11.6 32.2M-8 33v2.8M-4 33.4v2.8M0 33.6v2.8M4 33.4v2.8M8 33v2.8M-20.4 27.6L-15 28M20.4 27.6L15 28', as: 'seam' },
    { d: 'M0 12.6Q-4 16.2 0 19.8Q4 23.4 0 27Q-4 23.4 0 19.8Q4 16.2 0 12.6Z', as: 'turn' },
    { d: 'M-2.6 9C-2.6 13 2.6 13 2.6 16.2S-2.6 20-2.6 23.4 2.6 27 2.6 30.6M2.6 9C2.6 13-2.6 13-2.6 16.2S2.6 20 2.6 23.4-2.6 27-2.6 30.6', as: 'seam' },
  ] },
  // Zip jacket with a raised collar, an inset yoke, angled pockets and a broad waistband.
  jacket: { grain: 'nylon', parts: [
    { d: 'M-8.5 1Q-16 3-18 6L-21 27L-20.7 30.4L-16.1 31L-15.2 28L-12.4 14Q-13.5 30-12 33V35.6Q0 36.5 12 35.6V33Q13.5 30 12.4 14L15.2 28L16.1 31L20.7 30.4L21 27L18 6Q16 3 8.5 1H6L5 -2Q0 -3-5 -2L-6 1Z', as: 'cloth' },
    { d: 'M1 1V36H13V14L8.4 2Z M12.5 14L15.5 28 18 27 16 9Z', as: 'shade' },
    { d: 'M-5 -2Q0 -3 5 -2L6 1Q0 6-6 1Z', as: 'inner' },
    { d: 'M-8 2L-16.5 6V9Q0 15 16.5 9V6L8 2Q0 8-8 2Z', as: 'turn' },
    { d: 'M-16.5 9Q0 15 16.5 9', as: 'stitch' },
    { d: 'M-12 33Q0 34 12 33V35.6Q0 36.5-12 35.6ZM-21 27L-15.2 28-16.1 31-20.7 30.4ZM21 27L15.2 28 16.1 31 20.7 30.4Z', as: 'trim' },
    { d: 'M-10 26L-5 21M10 26L5 21M0 2V36', as: 'strong' },
    { d: 'M0.7 8V33M-10 27L-5 22M10 27L5 22', as: 'glint' },
    { d: 'M-1.1 3H1.1L1.4 6.8H-1.4Z', as: 'tag' },
  ] },
  // The coat flares below the buckle. Turned lapels meet above a double row of buttons.
  coat: { grain: 'twill', parts: [
    { d: 'M-9 1L-18.5 6L-21.5 32L-16 33L-13 15Q-11 28-14 47.9Q-8 49-1 48.4L0 45.6L1 48.4Q8 49 14 47.9Q11 28 13 15L16 33L21.5 32L18.5 6L9 1Z', as: 'cloth' },
    { d: 'M3 15L1 48.4H14L13 15 9 2Z M13 15L16 33 19 32 16 10Z', as: 'shade' },
    { d: 'M-7 1H7L0 18Z', as: 'inner' },
    { d: 'M-9 2L-11 7-7 8-9 10 0 19 9 10 7 8 11 7 9 2 7 1 0 15-7 1Z', as: 'turn' },
    { d: 'M-9 2L-11 7-7 8-9 10 0 19 9 10 7 8 11 7 9 2M0 19V46M-20.7 28.7L-16 29.7M20.7 28.7L16 29.7', as: 'seam' },
    { d: 'M-12.5 24H12.5V27H-12.5ZM-11 31L-5 32V34L-11 33ZM11 31L5 32V34L11 33Z', as: 'trim' },
    { d: 'M-2.3 24H2.3V27H-2.3Z', as: 'glint' },
    { d: 'M-12.2 45.8Q-8 46.9-2 46M2 46Q8 46.9 12.2 45.8', as: 'stitch' },
    { d: circle(-3, 20.5, 1) + circle(3, 20.5, 1) + circle(-3, 30.4, 1) + circle(3, 30.4, 1), as: 'dot' },
  ] },
  // Furled umbrella, its panels caught by a strap. The hook rests on the line.
  umbrella: { grain: 'nylon', parts: [
    { d: 'M0 11V4.2A2.6 2.6 0 0 0-5.2 4.2V5.4Q-5.2 6.6-4.2 6.8', as: 'crook', t: UMBRELLA },
    { d: 'M-0.5 4.2A2.1 2.1 0 0 0-4.7 4.2', as: 'glint', t: UMBRELLA },
    { d: 'M-1.2 9H1.2L1.5 11.6H-1.5Z', as: 'dot', t: UMBRELLA },
    { d: 'M0 11.4L-4.7 10.4Q-6.3 14-4.1 26Q-3.8 34-0.8 43.2Q0 44 0.8 43.2Q3.8 34 4.1 26Q6.3 14 4.7 10.4Z', as: 'cloth', t: UMBRELLA },
    { d: 'M0.6 12L4.4 11Q5.7 14 3.9 26L0.8 41Z', as: 'shade', t: UMBRELLA },
    { d: 'M-3.8 11L-1 12L-2 26L0 40Q-4.2 24-3.8 11Z', as: 'turn', t: UMBRELLA },
    { d: 'M-3.8 11Q-4 24 0 40M1.4 12Q3 22 0.4 39', as: 'seam', t: UMBRELLA },
    { d: 'M-4.4 23.7Q0 25 4.4 23.7L4 26.4Q0 27.6-4 26.4Z', as: 'inner', t: UMBRELLA },
    { d: circle(0.4, 25.6, 0.85), as: 'tag', t: UMBRELLA },
    { d: 'M0 43.6v2.6', as: 'strong', t: UMBRELLA },
  ] },
  // An open hood showing its lining, knotted drawstrings, a zip and two storm flap pockets.
  rainJacket: { grain: 'nylon', parts: [
    { d: 'M-8.5 1Q-16 3-17.5 6L-20.3 28L-15.7 29L-12 13Q-11 21-13 33.4Q0 35.7 13 33.4Q11 21 12 13L15.7 29L20.3 28L17.5 6Q16 3 8.5 1Q0 -6.6-8.5 1Z', as: 'cloth' },
    { d: 'M0 12V34.4L13 33.4V13L8.2 2Q7 11 0 12Z M12 13L16 29 19 28 15.6 8.8Z', as: 'shade' },
    { d: 'M-7.8 1Q0 -5.8 7.8 1Q6 9 0 12Q-6 9-7.8 1Z', as: 'turn' },
    { d: 'M-6.4 2Q0 -2 6.4 2Q5 8 0 10.6Q-5 8-6.4 2Z', as: 'inner' },
    { d: 'M-5.6 3Q0 7 5.6 3Q3 9 0 10Q-3 9-5.6 3Z', as: 'turn' },
    { d: 'M-4 9L-3.4 16.6M4 9L3 15', as: 'cord' },
    { d: circle(-3.4, 16.6, 0.8) + circle(3, 15, 0.8), as: 'dot' },
    { d: 'M0 11V34M-19.7 25L-15.4 26M19.7 25L15.4 26', as: 'strong' },
    { d: 'M-10.6 21H-3.6V23L-7.1 24.5-10.6 23ZM10.6 21H3.6V23L7.1 24.5 10.6 23Z', as: 'trim' },
    { d: 'M-10.6 21H-3.6M3.6 21H10.6M0.8 12V32', as: 'glint' },
    { d: 'M-10 24V29H-4V24M4 24V29H10V24M-12 31.5Q0 33.4 12 31.5', as: 'stitch' },
  ] },
  // A straw hat hung by its chin cord, with a turned brim and a ribbon under the crown.
  sunHat: { grain: 'straw', parts: [
    { d: 'M-1.3 2.4A1.8 1.8 0 1 1 1.3 2.4L6.8 15.4M-1.3 2.4L-6.8 15.4', as: 'cord' },
    { d: 'M7.4 9.4Q11.6 12 11.2 18.6L9.4 17 8 18.8Q8.2 13.4 5.6 10.4Z', as: 'inner', t: HAT },
    { d: 'M-15 12.5Q-14 6.5 0 6.2 14 6.5 15 12.5 9 16.5 0 16.5-9 16.5-15 12.5Z', as: 'cloth', t: HAT },
    { d: 'M-14.5 12.6Q0 17 14.5 12.6Q9 16.5 0 16.5Q-9 16.5-14.5 12.6Z', as: 'trim', t: HAT },
    { d: 'M-8 10.8Q-8.2 1.5 0 1.2 8.2 1.5 8 10.8Q0 13-8 10.8Z', as: 'cloth', t: HAT },
    { d: 'M2.4 2.2Q6.8 3.6 7 9.6L3.4 9.8Q4 5 2.4 2.2Z', as: 'shade', t: HAT },
    { d: 'M-5.6 4.4Q-4.4 2.6-2.4 2.2', as: 'glint', t: HAT },
    { d: 'M-7.7 8.4Q0 10.4 7.7 8.4L8 10.8Q0 13-8 10.8Z', as: 'inner', t: HAT },
    { d: 'M-0.6 1.6Q0 4 0 6.2M-12.2 12.6Q0 15.8 12.2 12.6', as: 'stitch', t: HAT },
  ] },
  // A clear bottle. The water catches the light at its surface and thick glass foot.
  water: { grain: 'none', parts: [
    { d: 'M-2.4 3.4A3 3 0 1 1 2.4 3.4', as: 'crook' },
    { d: 'M-3 4H3V7.5Q6 9.5 6 13V30Q6 32 4 32H-4Q-6 32-6 30V13Q-6 9.5-3 7.5Z', as: 'cloth' },
    { d: 'M-5.5 17.4Q-2.6 16.2 0 17.4T5.5 17.4V29.6Q5.5 31.2 3.6 31.2H-3.6Q-5.5 31.2-5.5 29.6Z', as: 'water' },
    { d: 'M3.2 9Q6 10 6 14V30Q5.6 32 3.4 31Z', as: 'shade' },
    { d: 'M-3.4 3.6H3.4V7H-3.4Z', as: 'inner' },
    { d: 'M-1.6 4.4V6M0 4.4V6M1.6 4.4V6M-5 17.4Q-2.6 16.2 0 17.4T5 17.4M-3.8 12.6V27M-3 30H3', as: 'glint' },
    { d: circle(1.2, 20, 0.85) + circle(-0.8, 22.5, 0.6), as: 'tag' },
  ] },
}
