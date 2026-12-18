import { deflateSync } from 'node:zlib'

/**
 * A small GeoTIFF as Earth Search's Sentinel-2 COGs are made (UTM, Deflate with horizontal predictor, one image,
 * pixel-is-area), written by hand so tests can read real bytes through geotiff and the app's COG reader.
 */
export interface SyntheticCog {
  width: number
  height: number
  /** Samples per pixel (3 for the visual band) and bits per sample (8 or 16). */
  samples: 1 | 3
  bits: 8 | 16
  /** UTM edge of pixel (0, 0) and the pixel size (m). */
  west: number
  north: number
  res: number
  zone: number
  /** Pixel-interleaved values, `width * height * samples`. */
  values: ArrayLike<number>
}

const TYPE = { SHORT: 3, LONG: 4, DOUBLE: 12 } as const

export function writeCog(cog: SyntheticCog): Uint8Array {
  const { width, height, samples, bits } = cog
  const bytesPer = bits / 8
  const raw = new Uint8Array(width * height * samples * bytesPer)
  const view = new DataView(raw.buffer)
  // Horizontal predictor (TIFF Predictor 2): each sample minus the same sample of the pixel to its left.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let s = 0; s < samples; s++) {
        const i = (y * width + x) * samples + s
        const left = x > 0 ? cog.values[i - samples] : 0
        const mask = bits === 8 ? 0xff : 0xffff
        const d = (cog.values[i] - left) & mask
        if (bits === 8) view.setUint8(i, d)
        else view.setUint16(i * 2, d, true)
      }
    }
  }
  const strip = deflateSync(raw)

  type Entry = { tag: number; type: number; values: number[] }
  const entries: Entry[] = [
    { tag: 256, type: TYPE.LONG, values: [width] },
    { tag: 257, type: TYPE.LONG, values: [height] },
    { tag: 258, type: TYPE.SHORT, values: Array(samples).fill(bits) },
    { tag: 259, type: TYPE.SHORT, values: [8] },
    { tag: 262, type: TYPE.SHORT, values: [samples === 3 ? 2 : 1] },
    { tag: 273, type: TYPE.LONG, values: [0] }, // strip offset, set below
    { tag: 277, type: TYPE.SHORT, values: [samples] },
    { tag: 278, type: TYPE.LONG, values: [height] },
    { tag: 279, type: TYPE.LONG, values: [strip.length] },
    { tag: 284, type: TYPE.SHORT, values: [1] },
    { tag: 317, type: TYPE.SHORT, values: [2] },
    { tag: 339, type: TYPE.SHORT, values: Array(samples).fill(1) },
    { tag: 33550, type: TYPE.DOUBLE, values: [cog.res, cog.res, 0] },
    { tag: 33922, type: TYPE.DOUBLE, values: [0, 0, 0, cog.west, cog.north, 0] },
    // GeoKeyDirectory: projected model, pixel-is-area, WGS 84 / UTM north `zone`.
    { tag: 34735, type: TYPE.SHORT, values: [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 32600 + cog.zone] },
  ]
  const size = (e: Entry) => e.values.length * (e.type === TYPE.DOUBLE ? 8 : e.type === TYPE.LONG ? 4 : 2)
  const ifdAt = 8
  const ifdSize = 2 + entries.length * 12 + 4
  let extraAt = ifdAt + ifdSize
  const extras: { at: number; e: Entry }[] = []
  for (const e of entries) if (size(e) > 4) { extras.push({ at: extraAt, e }); extraAt += size(e) + (size(e) % 2) }
  const stripAt = extraAt
  entries.find((e) => e.tag === 273)!.values[0] = stripAt

  const out = new Uint8Array(stripAt + strip.length)
  const dv = new DataView(out.buffer)
  out.set([0x49, 0x49], 0)
  dv.setUint16(2, 42, true)
  dv.setUint32(4, ifdAt, true)
  dv.setUint16(ifdAt, entries.length, true)
  const put = (at: number, e: Entry) => e.values.forEach((v, k) => {
    if (e.type === TYPE.DOUBLE) dv.setFloat64(at + k * 8, v, true)
    else if (e.type === TYPE.LONG) dv.setUint32(at + k * 4, v, true)
    else dv.setUint16(at + k * 2, v, true)
  })
  entries.forEach((e, n) => {
    const at = ifdAt + 2 + n * 12
    dv.setUint16(at, e.tag, true)
    dv.setUint16(at + 2, e.type, true)
    dv.setUint32(at + 4, e.values.length, true)
    const extra = extras.find((x) => x.e === e)
    if (extra) { dv.setUint32(at + 8, extra.at, true); put(extra.at, e) } else put(at + 8, e)
  })
  dv.setUint32(ifdAt + 2 + entries.length * 12, 0, true)
  out.set(strip, stripAt)
  return out
}

/** A fetch that serves `files` by URL with HTTP Range support, and `json` answers by URL prefix. */
export function fileServer(files: Map<string, Uint8Array>, json: (url: string) => unknown | undefined) {
  let requests = 0
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests++
    const url = String(input instanceof Request ? input.url : input)
    const body = json(url)
    if (body !== undefined) return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
    const file = files.get(url)
    if (!file) return new Response('not found', { status: 404 })
    const range = new Headers(init?.headers).get('Range')
    const m = range && /^bytes=(\d+)-(\d+)$/.exec(range)
    if (!m) return new Response(file.slice(), { status: 200, headers: { 'Content-Length': String(file.length) } })
    const start = Number(m[1]), end = Math.min(Number(m[2]), file.length - 1)
    return new Response(file.slice(start, end + 1), {
      status: 206,
      headers: { 'Content-Range': `bytes ${start}-${end}/${file.length}`, 'Content-Length': String(end - start + 1) },
    })
  }) as typeof fetch
  return { fetchImpl, requests: () => requests }
}
