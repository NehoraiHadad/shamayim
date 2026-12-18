import type { NearLandGrid } from './nearTypes'

/**
 * The wire form of a `NearLandGrid`, shared by the Worker's `/v1/land-near` (which computes the grid with the same
 * `fetchNearLand` the app runs) and the app. Lossless: every Float32 value, NaN included, comes back bit for bit, so
 * the grid the app gets from the Worker is the grid it would have computed itself.
 *
 * Layout (little-endian): `SHLN`, u8 version, 3 zero bytes, u32 header length, the header as UTF-8 JSON (the grid's
 * scalars and acquisitions), zero padding to 4 bytes, then the u8 arrays (`rgb`, `acqIndex`, `ndviAcqIndex`,
 * `ndsiAcqIndex`, `snowAcqIndex`), padding to 4, then the f32 arrays (`ndvi`, `ndsi`, `snow`, `valid`, `rgbValid`,
 * `ndviValid`, `ndsiValid`). The Worker sends it gzipped (~90–100 kB for a 100×100 grid; 350 kB raw).
 */
export const NEAR_WIRE_VERSION = 1
const MAGIC = [0x53, 0x48, 0x4c, 0x4e] // "SHLN"

type ByteKey = 'rgb' | 'acqIndex' | 'ndviAcqIndex' | 'ndsiAcqIndex' | 'snowAcqIndex'
type FloatKey = 'ndvi' | 'ndsi' | 'snow' | 'valid' | 'rgbValid' | 'ndviValid' | 'ndsiValid'
const BYTE_KEYS: readonly ByteKey[] = ['rgb', 'acqIndex', 'ndviAcqIndex', 'ndsiAcqIndex', 'snowAcqIndex']
const FLOAT_KEYS: readonly FloatKey[] = ['ndvi', 'ndsi', 'snow', 'valid', 'rgbValid', 'ndviValid', 'ndsiValid']

type Header = Omit<NearLandGrid, ByteKey | FloatKey>

const pad4 = (n: number) => (4 - (n % 4)) % 4
const byteLength = (key: ByteKey, n: number) => (key === 'rgb' ? n * 3 : n)

export function encodeNearGrid(grid: NearLandGrid): Uint8Array {
  const header: Header = {
    date: grid.date, source: grid.source, fetchedAt: grid.fetchedAt, lat: grid.lat, lon: grid.lon,
    utmZone: grid.utmZone, utmSouth: grid.utmSouth, originE: grid.originE, originN: grid.originN,
    reachM: grid.reachM, stepM: grid.stepM, size: grid.size,
    acquisitions: grid.acquisitions.map((a) => ({ date: a.date })),
  }
  const json = new TextEncoder().encode(JSON.stringify(header))
  const n = grid.size * grid.size
  let bytes = 0
  for (const key of BYTE_KEYS) bytes += byteLength(key, n)
  const headEnd = 12 + json.length
  const bytesAt = headEnd + pad4(headEnd)
  const floatsAt = bytesAt + bytes + pad4(bytesAt + bytes)
  const out = new Uint8Array(floatsAt + FLOAT_KEYS.length * n * 4)
  const view = new DataView(out.buffer)
  out.set(MAGIC, 0)
  out[4] = NEAR_WIRE_VERSION
  view.setUint32(8, json.length, true)
  out.set(json, 12)
  let at = bytesAt
  for (const key of BYTE_KEYS) {
    const arr = grid[key]
    if (arr.length !== byteLength(key, n)) throw new Error(`near grid: ${key} has ${arr.length} values`)
    out.set(arr, at)
    at += arr.length
  }
  at = floatsAt
  for (const key of FLOAT_KEYS) {
    const arr = grid[key]
    if (arr.length !== n) throw new Error(`near grid: ${key} has ${arr.length} values`)
    // Copied as raw bits, so every NaN payload and -0 survives.
    const bits = new Uint32Array(arr.buffer, arr.byteOffset, n)
    for (let i = 0; i < n; i++, at += 4) view.setUint32(at, bits[i], true)
  }
  return out
}

/** The grid in `bytes`, or null when they are not a grid of this version (never throws). */
export function decodeNearGrid(bytes: Uint8Array): NearLandGrid | null {
  try {
    if (bytes.length < 12 || MAGIC.some((b, i) => bytes[i] !== b) || bytes[4] !== NEAR_WIRE_VERSION) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const jsonLength = view.getUint32(8, true)
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + jsonLength))) as Header
    const size = header.size
    if (!Number.isInteger(size) || size <= 0 || size > 1000 || !Array.isArray(header.acquisitions)) return null
    const n = size * size
    const headEnd = 12 + jsonLength
    let at = headEnd + pad4(headEnd)
    const out: Partial<NearLandGrid> = {}
    for (const key of BYTE_KEYS) {
      const len = byteLength(key, n)
      if (at + len > bytes.length) return null
      out[key] = bytes.slice(at, at + len)
      at += len
    }
    at += pad4(at)
    if (at + FLOAT_KEYS.length * n * 4 !== bytes.length) return null
    for (const key of FLOAT_KEYS) {
      const arr = new Float32Array(n)
      const bits = new Uint32Array(arr.buffer)
      for (let i = 0; i < n; i++, at += 4) bits[i] = view.getUint32(at, true)
      out[key] = arr
    }
    return {
      date: header.date, source: header.source, fetchedAt: header.fetchedAt, lat: header.lat, lon: header.lon,
      utmZone: header.utmZone, utmSouth: header.utmSouth, originE: header.originE, originN: header.originN,
      reachM: header.reachM, stepM: header.stepM, size,
      acquisitions: header.acquisitions.map((a) => ({ date: a.date })),
      ...(out as Pick<NearLandGrid, ByteKey | FloatKey>),
    }
  } catch {
    return null
  }
}
