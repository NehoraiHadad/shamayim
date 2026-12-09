// Geometry masks use the scene painter and visible draw order.
export async function buildingRasterMasks(layers, outside, w, h) {
  const { paintBoxGeometry } = await import('/src/scene/paint/real/outsideBox.ts')
  const { capDepth, topPlane } = await import('/src/scene/paint/shared/town/buildingFaces.ts')
  const { paintTower } = await import('/src/scene/paint/real/outsideTower.ts')
  const { roofClutter } = await import('/src/scene/paint/real/town/roofClutter.ts')
  const { facadeDetail } = await import('/src/scene/model/buildingDetail.ts')
  const { receiverMaterial } = await import('/src/scene/model/buildingMaterial.ts')
  const { albedoOf, capTone, ownPlaster, quarryOf, skyShare } = await import('/src/scene/paint/real/town/bodyForm.ts')
  const { dressFaces, finishOf } = await import('/src/scene/paint/real/town/material.ts')
  const { paintFarCities } = await import('/src/scene/paint/shared/town/farCities.ts')
  const { isField } = await import('/src/world/glyphSpecs.ts')
  const { drawGlyph } = await import('/src/scene/paint/shared/town/glyphs/index.ts')
  const canvas = () => Object.assign(document.createElement('canvas'), { width: w, height: h })
  const m = canvas().getContext('2d', { willReadFrequently: true })
  const caps = canvas().getContext('2d', { willReadFrequently: true })
  const builtObjects = canvas().getContext('2d', { willReadFrequently: true })
  const industrial = canvas().getContext('2d', { willReadFrequently: true })
  const clutter = canvas().getContext('2d', { willReadFrequently: true })
  const scale = 4, superWidth = scale * w
  const owner = Object.assign(document.createElement('canvas'), { width: superWidth, height: scale * h })
    .getContext('2d', { willReadFrequently: true })
  owner.scale(scale, scale)
  const ownerColors = new Map()
  // What the real hand dresses each body in (`town/material`): its finish (whitewash, cream, sand, concrete, a stone
  // town's limestone), a reflectance, and in a stone town the light its limestone streets bounce up its walls. Every band
  // below was measured on the receivers' plaster over the place's own ground, so a face's pixel is divided by what the
  // dressing makes of that face (the face dressed alone, through its own air, the curve left out: the curve is no
  // material and must hold to the bands), owner id by owner id: front, sunward and shaded return apart.
  const lin = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4
  const seenY = c => {
    const l = c.map(lin)
    return .2126 * l[0] + .7152 * l[1] + .0722 * l[2]
  }
  // A px no one body owns keeps its own tone where no street bounces (a cap's edge); in a stone town it is left out.
  const finishes = [], unowned = outside.shine.stone ? undefined : 1
  const f = c => ({ wall: c, eave: c, foot: c })
  const black = [0, 0, 0], tile = [1, 0, 1], red = [1, 0, 0], green = [0, 1, 0], blue = [0, 0, 1], yellow = [1, 1, 0]
  const props = { panel: black, heater: black }
  const shine = { ...outside.shine, glint: 0, windows: 0 }
  let index = 0
  for (const b of outside.items) {
    if (b.kind === 'tower') {
      paintTower(builtObjects, b, outside.tiers[b.tier], shine, [], outside.receivers[b.tier][b.receiver], 1)
      if (b.industrial) {
        industrial.fillStyle = 'red'
        industrial.fillRect(b.x - .75, b.base - .85 * b.h, 1.5, .32 * b.h)
      }
    }
    if (b.kind !== 'box' || b.beyond) continue
    const p = outside.receivers[b.tier][b.receiver]
    const luminance = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2]
    const right = luminance(p.right.wall) >= luminance(p.left.wall)
    const facade = { ...p, front: f(red), left: f(right ? blue : green), right: f(right ? green : blue),
      top: yellow, tile: [tile, tile, tile], tileBase: tile, recess: black, unresolved: red }
    const id = ++index
    finishes[id] = finishSeen(b, p, right)
    const hash = Math.imul(id + 1000, 0x45d9f3b) >>> 0
    const key = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) & 0xffffff
    ownerColors.set(key, id)
    const value = [key & 255, (key >> 8) & 255, key >> 16].map(v => v / 255)
    const owned = { ...p, front: f(value), left: f(value), right: f(value),
      top: value, tile: [value, value, value], tileBase: value, recess: value, unresolved: value }
    paintBoxGeometry(m, { ...b, heater: false }, outside.tiers[b.tier], shine, facade, props)
    // A return takes off its street's sky in proportion to its own share of the seen colour (`town/facets`): under a
    // full veil none, so the owner's colour stays its key on the return as on the front.
    paintBoxGeometry(owner, { ...b, heater: false }, outside.tiers[b.tier], shine, owned, props, 0, 1)
    if (b.roof !== 'tile') topPlane(caps, b.x - b.w / 2, b.top, b.w, capDepth(b.w, b.foot - b.top), yellow)
    // The real hand stands tanks, collectors and stair heads on a flat roof (`town/roofClutter`), in tones made from the
    // roof's and the front's: in the mask's colours they come out as a return's or a front's, over the wall of the body
    // behind. They are raised accessories, no face: the same marks, at full cover, keep their pixels out of the faces.
    if (b.roof !== 'tile') roofClutter(clutter, b.x - b.w / 2, b.top, b.w, b.seed, { tank: black, panel: black, head: black },
      Math.min(1, 4 * facadeDetail(b.w, b.foot - b.top)))
  }

  function finishSeen(b, p, right) {
    const s = outside.shine, haze = outside.haze?.[b.tier] ?? 0
    if (receiverMaterial(b.receiver).glass && s.night < 1) return { front: 1, sun: 1, side: 1, roof: 1 }
    const walls = { stone: 0, quarry: quarryOf(b.seed), glass: 0 }
    const plaster = ownPlaster(p, albedoOf(b.seed), walls)
    const dress = (f, stone = s.stone ?? 0) => dressFaces(f, finishOf(b.seed, s.stone ?? 0, false, walls.quarry, b.roof === 'tile'),
      outside.tiers[b.tier].mist, haze, stone)
    // No pivot (a mean of no light), no curve: the finish and the bounce alone.
    const dressed = dress({ ...plaster, unresolved: [0, 0, 0] })
    const of = face => seenY(dressed[face].wall) / seenY(plaster[face].wall)
    // A flat roof's cap is mixed from its front's tone and its sky-lit top (`capTone`), so it takes a share of the stone
    // street's bounce on that front; its finish is the roof's look, and the roof bands were measured with it.
    const sky = skyShare(s), cap = seenY(capTone(dress(plaster), sky)) / seenY(capTone(dress(plaster, 0), sky))
    return { front: of('front'), sun: of(right ? 'right' : 'left'), side: of(right ? 'left' : 'right'), roof: cap }
  }

  const domeCtx = canvas().getContext('2d')
  const marks = layers.flatMap(l => l.kind === 'marks' ? l.glyphs : l.kind === 'outside'
    ? l.items.flatMap(i => i.kind === 'mark' ? [i.glyph] : []) : [])
  for (const layer of layers.filter(l => l.kind === 'farCities')) paintFarCities(builtObjects, { ...layer, lights: [] }, { scale: 1 })
  for (const glyph of marks) {
    if (!isField(glyph.kind) && glyph.kind !== 'palms') drawGlyph(builtObjects, glyph, shine)
    if (glyph.kind === 'chimney' || glyph.kind === 'cooling') {
      industrial.fillStyle = glyph.kind === 'chimney' ? 'red' : 'blue'
      const x = glyph.x + (glyph.kind === 'chimney' ? 2.2 * glyph.hand * glyph.scale : 0)
      industrial.fillRect(x - .5, glyph.base - .90 * glyph.h * glyph.scale, 1, .28 * glyph.h * glyph.scale)
    }
    if (glyph.kind !== 'babShrine') continue
    const { tones, surfaces } = glyph
    const dark = Object.fromEntries(Object.keys(tones).map(key => [key, black]))
    const pairs = [black, black], shell = Array(4).fill(Array(7).fill(yellow))
    drawGlyph(domeCtx, { ...glyph, tones: dark, gilding: shell, surfaces: { ...surfaces, wall: pairs, stone: pairs,
      round: [black, black] } }, shine)
  }

  return { m, caps, clutter, finishes, unowned, industrial, owner, ownerColors, domeCtx, builtObjects, scale, superWidth }
}
