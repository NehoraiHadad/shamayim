/**
 * A minimal PNG decoder for the Worker, which has no canvas: enough for the EUMETView WMS images (`sky.ts`).
 *
 * It reads non-interlaced images of colour type 0 (grey), 2 (RGB), 3 (palette, with tRNS), 4 (grey + alpha) and
 * 6 (RGBA), at bit depth 8, and grey or palette images at 1, 2 and 4 bits. All five row filters are undone. The image
 * data is inflated by the runtime's own `DecompressionStream('deflate')` (zlib, whose checksum catches a corrupt
 * stream); chunk CRCs are not checked. Anything else (16 bits, Adam7 interlace) throws.
 */

export interface Decoded {
  width: number
  height: number
  /** Row-major RGBA, top row first, 4 bytes a pixel. */
  rgba: Uint8Array
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

class PngError extends Error {}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** Undoes the row filters; returns the raw rows without their filter bytes. One loop per filter type, for speed. */
function unfilter(data: Uint8Array, height: number, stride: number, bpp: number): Uint8Array {
  if (data.length < height * (stride + 1)) throw new PngError('PNG image data is short')
  const out = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const type = data[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const row = y * stride
    const up = row - stride
    const first = y === 0
    switch (type) {
      case 0:
        out.set(data.subarray(src, src + stride), row)
        break
      case 1:
        for (let i = 0; i < stride; i++) out[row + i] = data[src + i] + (i >= bpp ? out[row + i - bpp] : 0)
        break
      case 2:
        if (first) out.set(data.subarray(src, src + stride), row)
        else for (let i = 0; i < stride; i++) out[row + i] = data[src + i] + out[up + i]
        break
      case 3:
        for (let i = 0; i < stride; i++) {
          const a = i >= bpp ? out[row + i - bpp] : 0
          out[row + i] = data[src + i] + ((a + (first ? 0 : out[up + i])) >> 1)
        }
        break
      case 4:
        for (let i = 0; i < stride; i++) {
          const a = i >= bpp ? out[row + i - bpp] : 0
          const b = first ? 0 : out[up + i]
          const c = first || i < bpp ? 0 : out[up + i - bpp]
          out[row + i] = data[src + i] + paeth(a, b, c)
        }
        break
      default:
        throw new PngError(`PNG row filter ${type} is unknown`)
    }
  }
  return out
}

/** Decodes a PNG file into RGBA. Throws on anything it does not read (see the module comment). */
export async function decodePng(bytes: Uint8Array): Promise<Decoded> {
  if (bytes.length < 8 || SIGNATURE.some((v, i) => bytes[i] !== v)) throw new PngError('Not a PNG')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0, height = 0, depth = 0, colour = -1
  let palette: Uint8Array | null = null
  let alpha: Uint8Array | null = null
  const parts: Uint8Array[] = []
  for (let at = 8; at + 8 <= bytes.length;) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (body.length < length) throw new PngError(`PNG chunk ${type} is cut off`)
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      depth = body[8]
      colour = body[9]
      if (body[12] !== 0) throw new PngError('Interlaced PNG is not supported')
    } else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') alpha = body
    else if (type === 'IDAT') parts.push(body)
    else if (type === 'IEND') break
    at += 12 + length
  }
  const channels = CHANNELS[colour]
  if (!width || !height || !channels) throw new PngError('PNG header is missing or unknown')
  const lowBits = (colour === 0 || colour === 3) && (depth === 1 || depth === 2 || depth === 4)
  if (depth !== 8 && !lowBits) throw new PngError(`PNG bit depth ${depth} is not supported for colour type ${colour}`)
  if (colour === 3 && !palette) throw new PngError('Palette PNG without PLTE')

  const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => { joined.set(p, at); return at + p.length }, 0)
  const stride = Math.ceil((width * channels * depth) / 8)
  const raw = unfilter(await inflate(joined), height, stride, Math.max(1, (channels * depth) / 8))

  // RGBA at 8 bits is already what is wanted.
  if (colour === 6 && depth === 8) return { width, height, rgba: raw }
  const rgba = new Uint8Array(width * height * 4)
  const sample = (row: number, x: number) => {
    if (depth === 8) return raw[row + x]
    const bit = x * depth
    return (raw[row + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1)
  }
  for (let y = 0; y < height; y++) {
    const row = y * stride
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      if (colour === 3) {
        const k = sample(row, x)
        rgba[o] = palette![k * 3]; rgba[o + 1] = palette![k * 3 + 1]; rgba[o + 2] = palette![k * 3 + 2]
        rgba[o + 3] = alpha && k < alpha.length ? alpha[k] : 255
      } else if (colour === 0) {
        const v = sample(row, x)
        const g = depth === 8 ? v : (v * 255) / ((1 << depth) - 1)
        rgba[o] = rgba[o + 1] = rgba[o + 2] = g
        rgba[o + 3] = alpha && alpha.length >= 2 && ((alpha[0] << 8) | alpha[1]) === v ? 0 : 255
      } else if (colour === 4) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = raw[row + x * 2]
        rgba[o + 3] = raw[row + x * 2 + 1]
      } else if (colour === 2) {
        const i = row + x * 3
        rgba[o] = raw[i]; rgba[o + 1] = raw[i + 1]; rgba[o + 2] = raw[i + 2]
        const keyed = alpha && alpha.length >= 6 && alpha[1] === raw[i] && alpha[3] === raw[i + 1] && alpha[5] === raw[i + 2]
        rgba[o + 3] = keyed ? 0 : 255
      } else {
        rgba.set(raw.subarray(row + x * 4, row + x * 4 + 4), o)
      }
    }
  }
  return { width, height, rgba }
}
