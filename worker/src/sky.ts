/**
 * The observed sky map (plan `docs/plans/sky-now.md`, A): pure grid maths over Meteosat's cloud mask (`msg_fes:clm`)
 * and cloud-top height (`msg_fes:cth`), read once per slot over one area around Israel, then cut per place.
 *
 * The area is the one `research/verification/verify_cloud_nowcast.py` reads: EPSG:3857 metres, 2500 m a pixel. A
 * Mercator pixel is 2.5 km only at the equator (about 2.1 km of ground over Israel), so a place's box is sampled the
 * way that script samples its 30 km cover: cells 2.5 km apart on the ground, each the nearest Mercator pixel. The
 * middle 12×12 cells of a box are exactly the pixels behind the verified 30 km cover.
 */
import type { Decoded } from './png'
import { heightOf } from './cthRamp'

export const AREA = { west: 3650000, south: 3320000, east: 4110000, north: 4050000, pixelM: 2500 } as const
export const AREA_WIDTH = (AREA.east - AREA.west) / AREA.pixelM
export const AREA_HEIGHT = (AREA.north - AREA.south) / AREA.pixelM
/** A box is this many cells a side, `KM_PER_CELL` apart: 160 km, so cloud on its way in is seen before it arrives. */
export const BOX_CELLS = 64
export const KM_PER_CELL = 2.5

const EARTH_M = 6378137
/** On the Mercator sphere, as the research script's 1/cos(lat) pixel steps assume. */
const KM_PER_DEG_LAT = (EARTH_M / 1000) * (Math.PI / 180)

/**
 * One character per area pixel, row-major, north row first. Mask: '#' cloud, '.' clear, '?' no data. Tops: the
 * cloud-top height in 250 m steps from '0' (0 m) to 'p' (16000 m), '-' none.
 */
export type AreaGrid = string

/** Cell codes of a place's box: '.' clear, 'l' low, 'm' mid, 'h' high cloud, 'c' cloud of unknown top, '?' no data. */
export type Cell = '.' | 'l' | 'm' | 'h' | 'c' | '?'
/** Tops under this are low cloud, and up to `MID_TOP_M` mid cloud; above that high (the field's `GENERA` bases). */
export const LOW_TOP_M = 2500
export const MID_TOP_M = 6000
const TOP_STEP_M = 250
const TOP_ZERO = 48 // '0'
const NO_TOP = 45 // '-'
const CLOUD = 35, CLEAR = 46, NO_DATA = 63 // '#', '.', '?'

/** ASCII character codes as a string (UTF-8 is ASCII below 128, and the Workers runtime decodes UTF-8). */
const text = (codes: Uint8Array) => new TextDecoder().decode(codes)

function checkSize(image: Decoded): void {
  if (image.width !== AREA_WIDTH || image.height !== AREA_HEIGHT) {
    throw new Error(`Image is ${image.width}×${image.height}, not the area's ${AREA_WIDTH}×${AREA_HEIGHT}`)
  }
}

/** The cloud mask: cloud is drawn white, clear land green and clear sea blue; transparent is no data. */
export function maskGrid(image: Decoded): AreaGrid {
  checkSize(image)
  const { rgba } = image
  const out = new Uint8Array(rgba.length / 4)
  for (let k = 0, i = 0; k < out.length; k++, i += 4) {
    out[k] = rgba[i + 3] < 128 ? NO_DATA : rgba[i] > 200 && rgba[i + 1] > 200 && rgba[i + 2] > 200 ? CLOUD : CLEAR
  }
  return text(out)
}

/** Cloud-top heights; transparent pixels and colours off the legend's ramp have none. */
export function topGrid(image: Decoded): AreaGrid {
  checkSize(image)
  const { rgba } = image
  const out = new Uint8Array(rgba.length / 4)
  for (let k = 0, i = 0; k < out.length; k++, i += 4) {
    const metres = rgba[i + 3] < 128 ? null : heightOf(rgba[i], rgba[i + 1], rgba[i + 2])
    out[k] = metres === null ? NO_TOP : TOP_ZERO + Math.round(metres / TOP_STEP_M)
  }
  return text(out)
}

/** The cloud-top height (m) a tops character stands for, or null. */
export const topMetres = (code: string): number | null => (code === '-' ? null : (code.charCodeAt(0) - TOP_ZERO) * TOP_STEP_M)

const layerOf = (metres: number): Cell => (metres < LOW_TOP_M ? 'l' : metres <= MID_TOP_M ? 'm' : 'h')

/** Area pixel coordinates (fractional; integers are pixel centres) of a longitude and latitude. */
function pixelOf(lat: number, lon: number): { x: number; y: number } {
  const phi = (lat * Math.PI) / 180
  return {
    x: (EARTH_M * ((lon * Math.PI) / 180) - AREA.west) / AREA.pixelM - 0.5,
    y: (AREA.north - EARTH_M * Math.asinh(Math.tan(phi))) / AREA.pixelM - 0.5,
  }
}

function lonLatOf(x: number, y: number): { lat: number; lon: number } {
  const mx = (x + 0.5) * AREA.pixelM + AREA.west
  const my = AREA.north - (y + 0.5) * AREA.pixelM
  return { lat: (Math.atan(Math.sinh(my / EARTH_M)) * 180) / Math.PI, lon: (mx / EARTH_M) * (180 / Math.PI) }
}

/** A place's box: the area pixel at its centre, and which area pixel each cell reads. */
export interface Box {
  /** The area pixel nearest the place: the cache key, shared by every place within it. */
  pixel: { x: number; y: number }
  /** The centre pixel's latitude and longitude. */
  centre: { lat: number; lon: number }
  /** Area pixel index of each cell, row-major, north row first. */
  cells: Int32Array
}

/** The box around the area pixel nearest a place, or null when any of it falls outside the area. */
export function boxAt(lat: number, lon: number): Box | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 80) return null
  const near = pixelOf(lat, lon)
  const pixel = { x: Math.round(near.x), y: Math.round(near.y) }
  const centre = lonLatOf(pixel.x, pixel.y)
  const cells = new Int32Array(BOX_CELLS * BOX_CELLS)
  const half = (BOX_CELLS - 1) / 2
  for (let j = 0; j < BOX_CELLS; j++) {
    // Each row at its own latitude, each column at that latitude's Mercator stretch: ground km both ways.
    const rowLat = centre.lat + ((half - j) * KM_PER_CELL) / KM_PER_DEG_LAT
    const y = Math.round(pixelOf(rowLat, centre.lon).y)
    const stretch = (KM_PER_CELL * 1000) / (AREA.pixelM * Math.cos((rowLat * Math.PI) / 180))
    for (let i = 0; i < BOX_CELLS; i++) {
      const x = Math.round(pixel.x + (i - half) * stretch)
      if (x < 0 || y < 0 || x >= AREA_WIDTH || y >= AREA_HEIGHT) return null
      cells[j * BOX_CELLS + i] = y * AREA_WIDTH + x
    }
  }
  return { pixel, centre, cells }
}

/** Km east and north of the box centre to the place itself (within about a pixel). */
export function offsetKm(box: Box, lat: number, lon: number): { east: number; north: number } {
  const round = (v: number) => Math.round(v * 100) / 100
  const cos = Math.cos((box.centre.lat * Math.PI) / 180)
  return { east: round((lon - box.centre.lon) * KM_PER_DEG_LAT * cos), north: round((lat - box.centre.lat) * KM_PER_DEG_LAT) }
}

/**
 * One slot's box as a string of `Cell`s (row-major, north row first). Without the slot's tops, every cloud is 'c';
 * a cloudy pixel without a height is 'c' too. A top over a clear pixel is ignored: the mask decides where cloud is.
 */
export function cutBox(box: Box, mask: AreaGrid, tops: AreaGrid | null): string {
  const out: string[] = []
  for (const k of box.cells) {
    const seen = mask[k]
    if (seen !== '#') { out.push(seen === '.' ? '.' : '?'); continue }
    const metres = tops ? topMetres(tops[k]) : null
    out.push(metres === null ? 'c' : layerOf(metres))
  }
  return out.join('')
}
