/**
 * RainViewer's Universal Blue colours (scheme 2) as radar reflectivity: the published colour table
 * (https://www.rainviewer.com/files/rainviewer_api_colors_table.csv, read 7 Dec 2026), one RGBA colour per whole dBZ
 * from −32 to 95, a rain ramp and a snow ramp. Tiles, smoothed or not, are painted only in these colours, so a pixel
 * decodes exactly; a colour off the table (a resampled edge) takes the nearest one.
 */

const FIRST_DBZ = -32
const STEPS = 128
const RAIN =
  '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000' +
  '0000000000000000000000000000000000000000000000006361591466635a1969665c1e6c685d246f6b5f29726e612e75706234787364397c75653e7f786744' +
  '827b6949857d6a4e88806c548b826d598e856f5e928871649e93756eaa9e7978b6a97e82c2b4828ccec08796d2c48ba0d6c88faadacc93b4ded097be88ddeeff' +
  '6cd1ebff51c5e8ff36bae5ff1baee2ff00a3e0ff009ad5ff0091caff0088bfff007fb4ff0077aaff0070a3ff00699cff006295ff005b8eff005588ff005180ff' +
  '004e78ff004a70ff004768ffffee00ffffe000ffffd200ffffc500ffffb700ffffaa00ffff9f00ffff9500ffff8b00ffff8100ffff4400fff23600ffe62800ff' +
  'd91b00ffcd0d00ffc10000ffa80000ff8f0000ff760000ff5d0000ffffaaffffff9fffffff95ffffff8bffffff81ffffff77ffffff6cffffff62ffffff58ffff' +
  'ff4effffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff' +
  '00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff'
const SNOW =
  '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000' +
  '000000000000000000000000000000000000000000000000cfffff00ceffff0ccdffff19ccffff26cbffff33cbffff3fcaffff4cc9ffff59c8ffff66c7ffff72' +
  'c7ffff7fc6ffff8cc5ffff99c4ffffa5c3ffffb2c3ffffbfc2ffffccc1ffffd8c0ffffe5bffffff2bfffffffb8f8ffffb2f2ffffabebffffa5e5ffff9fdfffff' +
  '98d8ffff92d2ffff8bcbffff85c5ffff7fbfffff78b8ffff72b2ffff6babffff65a5ffff5f9fffff5b9bffff5898ffff5595ffff5292ffff4f8fffff4b8bffff' +
  '4888ffff4585ffff4282ffff3f7fffff3b7bffff3878ffff3575ffff3272ffff2f6fffff2b6bffff2868ffff2565ffff2262ffff1f5fffff1b5bffff1858ffff' +
  '1555ffff1252ffff0f4fffff0c4bffff0948ffff0645ffff0242ffff003fffff003bffff0038ffff0035ffff0032ffff002fffff002bffff0028ffff0025ffff' +
  '0022ffff001fffff001bffff0018ffff0015ffff0012ffff000fffff000cffff0009ffff0006ffff0002ffff0000ffff0000ffff0000ffff0000ffff0000ffff' +
  '0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff'

export interface Echo { dbz: number; snow: boolean }

const table = new Map<number, Echo>()
const entries: [number, number, number, number, Echo][] = []
for (const [ramp, snow] of [[RAIN, false], [SNOW, true]] as const) {
  for (let i = 0; i < STEPS; i++) {
    const hex = ramp.slice(i * 8, i * 8 + 8)
    const [r, g, b, a] = [0, 2, 4, 6].map((k) => parseInt(hex.slice(k, k + 2), 16))
    if (a === 0) continue
    const echo = { dbz: FIRST_DBZ + i, snow }
    const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0
    if (!table.has(key)) table.set(key, echo)
    entries.push([r, g, b, a, echo])
  }
}

/** Pixels fainter than this are not drawn echoes (the tiles' anti-aliased edges). */
export const MIN_ALPHA = 40

/** The echo a tile pixel shows, or null for no echo. */
export function echoOf(r: number, g: number, b: number, a: number): Echo | null {
  if (a < MIN_ALPHA) return null
  const exact = table.get((((r << 24) | (g << 16) | (b << 8) | a) >>> 0))
  if (exact) return exact
  let best: Echo | null = null
  let far = Infinity
  for (const [er, eg, eb, ea, echo] of entries) {
    const d = (r - er) ** 2 + (g - eg) ** 2 + (b - eb) ** 2 + (a - ea) ** 2
    if (d < far) { far = d; best = echo }
  }
  return best
}
