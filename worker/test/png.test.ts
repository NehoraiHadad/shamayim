import { describe, expect, it } from 'vitest'
import { decodePng } from '../src/png'
import { fixture, sha256 } from './fixtures'

/**
 * Real EUMETView answers (test/fixtures/README.md) and the SHA-256 of their RGBA pixels as Pillow decodes them
 * (`Image.open(f).convert('RGBA').tobytes()`), recorded with the fixtures.
 */
const CASES: [file: string, width: number, height: number, sha: string, what: string][] = [
  ['clm-20261129T1430.png', 184, 292, 'ba596325acf072d077ca115a51350b66649abe6118b3a6afbf90b11fb9f4d9f6', 'RGBA, 8 bits'],
  ['cth-20261129T1430.png', 184, 292, 'dcf5387e6bf31a971a7026a053f2b5f844e1f041a14f024ca29aa13b8ddb0e8a', 'RGBA with transparency'],
  ['clm-20261129T1430-png8.png', 184, 292, 'ba596325acf072d077ca115a51350b66649abe6118b3a6afbf90b11fb9f4d9f6', 'palette, 2 bits'],
  ['cth-20261129T1430-png8.png', 184, 292, '8266103b54d214bab2dec66b250810f3b57f1fac2c5903f439195a93317eea69', 'palette, 8 bits, tRNS'],
  ['cth-small-4bit.png', 24, 24, 'ba0613e3807788ce339797bc3b9a68895ff1d2794fcff2d28db403030584097d', 'palette, 4 bits, tRNS'],
  ['clm-small-1bit.png', 16, 16, 'b8399400d1ea8a85534b1986602eda5e12c278170b503be5c4f36aa5c2fb8f52', 'palette, 1 bit'],
  ['clm-small-rgb.png', 24, 24, '71ceffb3fd0d518152949920a4b67a1afb59b9c7969d4ba86f828780df34a7c3', 'RGB, 8 bits'],
  // The legend's rows use all five filter types (none: 16 rows, sub: 3, up: 41, average: 2, Paeth: 18).
  ['cth-legend.png', 640, 80, 'd8fcef2a1152fb9c96594b189a69f4a0bf5d82e885dc6ecfabd4693442b138cb', 'palette, all filters'],
]

describe('decodePng', () => {
  it.each(CASES)('decodes %s as Pillow does', async (file, width, height, sha) => {
    const image = await decodePng(fixture(file))
    expect([image.width, image.height]).toEqual([width, height])
    expect(await sha256(image.rgba)).toBe(sha)
  })

  it('reads the cloud mask colours', async () => {
    const { rgba } = await decodePng(fixture('clm-20261129T1430.png'))
    const colours = new Set<string>()
    for (let i = 0; i < rgba.length; i += 4) colours.add(rgba.subarray(i, i + 4).join(','))
    expect([...colours].sort()).toEqual(['0,0,255,255', '0,192,0,255', '255,255,255,255'])
  })

  it('refuses what it does not read', async () => {
    await expect(decodePng(new TextEncoder().encode('<?xml version="1.0"?>'))).rejects.toThrow('Not a PNG')
    const interlaced = fixture('clm-small-rgb.png').slice()
    interlaced[8 + 8 + 12] = 1
    await expect(decodePng(interlaced)).rejects.toThrow('Interlaced')
    await expect(decodePng(fixture('clm-small-rgb.png').slice(0, 60))).rejects.toThrow()
  })
})
