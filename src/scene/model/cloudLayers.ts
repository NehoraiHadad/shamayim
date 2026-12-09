import { daylitShare } from '../../domain/cloudDaylight'
import { smoothstep } from '../../world/ridgeLighting'
import type { CloudLevel, WorldState } from '../../world/types'
import { towerLayerOf } from './cloudCells'
import { inDust } from './cloudDust'
import { sunlitTone } from './cloudSunlit'
import { cityLit } from './cityLight'
import { DECK_GREY, lightOn, RAIN_GREY, sunsetLit, tonesAt, WHITE, type CloudLight, type Tones } from './cloudLight'
import { cloudSheetOf, OVERCAST_HORIZON } from './cloudSheet'
import { skyBoxKey } from './keys'
import { coversOf, skyStops, stopAt } from './skyColour'
import { skyGeom, type SkyGeom } from './skyGeom'
import { mixLight, mixRgb, scaleLight } from './tone'
import { lowSheetRgb, type Beyond } from './towerStorms'
import type { LayerOf, RGB, SceneBox } from './types'

/*
 * The clouds (C6, rebuilt on the field, SPEC §6.0: layers before shapes): each field layer as one sheet over the dome,
 * and the towers, which stand up out of any sheet, as sprites. One light per level (`lightOn`), the tones of the sky
 * behind (`tonesAt`). Pure: the world and the box.
 */

/** How far the afterglow takes a lit layer's body, and its shade toward a deeper copy of the lit colour (its light × this). */
const AFTER_BODY = 0.85, AFTER_SHADE = 0.55, AFTER_DEEP = 0.62
/** Where the low glowing sky stands down the sky stops, and its share of the airlight before an afterglow-lit deck. */
const AIRLIGHT_ROW = 0.95, AIRLIGHT_LOW = 0.5
/** A layer in Earth's shadow under a glowing sky: what of the lit decks' colour its sky light has, how much dimmer than the
 *  sky its body is (linear), its shade against its body, and how far its tones go to these. */
const SHADOW_GLOW = 0.15, SHADOW_DIM = 0.7, SHADOW_TAKES = 0.7, SHADOW_DEEP = 0.6

export type CloudLayerDesc = LayerOf<'cloudSheet'> | LayerOf<'cloudCells'>

const cloudMemo = new WeakMap<WorldState, { box: string; layers: CloudLayerDesc[] }>()

/** Reuse the physical cloud descriptors between the scene stack and its contrast solver. */
export function cloudLayersForSky(world: WorldState, box: SceneBox, geom?: SkyGeom): CloudLayerDesc[] {
  const key = skyBoxKey(box).join(',')
  const previous = cloudMemo.get(world)
  if (previous?.box === key) return previous.layers
  const layers = cloudLayersOf(world, box, geom)
  cloudMemo.set(world, { box: key, layers })
  return layers
}

/** How much of the field's rain falls from this level, 0–1 (the rate eases it in; mid and low share it). */
function rainWeightAt(world: WorldState, level: CloudLevel, rains: boolean): number {
  const rain = world.cloudField?.field.rain
  if (!rain) return Number(rains)
  const midWeight = rain.midWeight ?? Number(rain.level === 'mid')
  return smoothstep(0, 0.2, rain.rate) * (level === 'mid' ? midWeight : level === 'low' ? 1 - midWeight : 0)
}

export function cloudLayersOf(world: WorldState, box: SceneBox, geom: SkyGeom = skyGeom(world, box)): CloudLayerDesc[] {
  const stops = skyStops(world, box)
  const { low, mid, high } = coversOf(world)
  const union = 1 - (1 - low) * (1 - mid) * (1 - high)
  const { altitude } = world.bodies.sun
  const day = smoothstep(-8, 3, altitude)
  const out: CloudLayerDesc[] = []
  // The towers last: they stand before the low sheet, so they are seen against it.
  const towersLast = (s: NonNullable<WorldState['cloudField']>['snapshot'][number]) => Number(s.layer?.lattice === 'tower')
  let beyond: Beyond | null = null
  for (const snapshot of [...world.cloudField?.snapshot ?? []].sort((a, b) => towersLast(a) - towersLast(b))) {
    const fieldLayer = snapshot.layer
    if (!fieldLayer) continue
    const level: CloudLevel = fieldLayer.lattice === 'tower' ? 'low' : fieldLayer.lattice
    const cloud = world.clouds.find((l) => l.level === level)
    if (!cloud) continue
    // After sunset a layer keeps the sun as long as its middle stands over Earth's shadow; a tower as long as its top does.
    const km = fieldLayer.lattice === 'tower' ? Math.max(0, ...snapshot.cells.map((c) => c.baseKm + c.vKm))
      : fieldLayer.baseKm + fieldLayer.meanVKm / 2
    const light = lightOn(world, box, geom, cloud, km)
    if (fieldLayer.lattice === 'tower') {
      const towers = towerLayerOf(world, box, geom, snapshot, light, stops, beyond)
      if (towers) out.push(towers)
      continue
    }
    const rain = rainWeightAt(world, level, cloud.rains)
    const tones = tonesAt(world, box, stops, level, geom.dome(4) * 0.6, union, rain, 3)
    // Six tenths cover still exposes the sides of Sc rolls; at deck closure (tonesOf's 0.95) the base is a diffuse slab.
    const closed = smoothstep(0.6, 0.95, fieldLayer.cover)
    const base = mixRgb(mixRgb(DECK_GREY, WHITE, 0.5), RAIN_GREY, rain)
    const grey = mixRgb(DECK_GREY, RAIN_GREY, rain)
    const body = inDust(world, mixRgb(tones.body, base, day), fieldLayer.baseKm)
    // An open deck shows the sun the sides of its cells, a closed one its flat top.
    const facing = 1 - closed * (1 - Math.sin(Math.max(0, altitude) * Math.PI / 180))
    const dayShade = inDust(world, mixRgb(tones.shade, mixRgb(grey, scaleLight(base, OVERCAST_HORIZON), closed), day), fieldLayer.baseKm)
    // After sunset (`twilightTones`) a layer in Earth's shadow is lit by the glowing sky alone, one over it by the last sun.
    // Moonlight lifts the lit endpoint in proportion to the beam reaching the sheet; at moonset it merges into the body.
    const plainLit = light ? mixRgb(tones.body, mixRgb(light.rgb, tones.behind, tones.fade),
      light.sun || light.under > 0 ? 1 : light.strength * light.above) : tones.body
    const twilight = light?.sun ? null
      : twilightTones(world, light, km, stops, tones, { body, shade: dayShade, lit: light && light.under > 0 ? tones.body : plainLit })
    const lit = twilight?.lit ?? plainLit
    const colours = {
      body: twilight?.body ?? body,
      // The Eddington boundary source at μ=0 has 2/5 of its zenith value.
      shade: twilight?.shade ?? dayShade,
      lit: light?.sun ? sunlitTone(world, fieldLayer.baseKm + fieldLayer.meanVKm / 2,
        light.above * facing * (1 - tones.fade), body, lit) : lit,
      closed: closed * day,
      daylit: daylitShare(altitude),
      light: light?.sun ? light.strength * light.above : 0,
    }
    // By night a deck over the towns gives their light back from its base (an overcast city night is not black).
    const sheet = cloudSheetOf(world, geom, snapshot, colours, cityLit(world, level, fieldLayer.cover))
    if (level === 'low') beyond = { rgb: lowSheetRgb(colours, light), cover: fieldLayer.cover, sheet: sheet ?? null }
    if (sheet) out.push(sheet)
  }
  return out
}

/**
 * A layer's tones after sunset. Under Earth's shadow, while the sky over it still glows, it is lit by that sky alone: no
 * longer the day's white but the twilight sky's own blue-violet a little dimmer, with a touch of the lit decks above it, its
 * side toward the open western sky the palest so its form holds. Over the shadow the last sun, grazing in under it, lights
 * its whole underside: the base the eye sees takes the afterglow through, its thick parts deeper and redder, not grey. A
 * layer the shadow is climbing is both, by how much of it is still lit (`sunsetLit`). `unlit`: its lit tone with no
 * afterglow (the moon's, or its body). Null when neither applies.
 */
type Three = { body: RGB; shade: RGB; lit: RGB }
function twilightTones(world: WorldState, light: CloudLight | null, km: number, stops: [number, RGB][], tones: Tones,
  { body, shade, lit: unlit }: Three): Three | null {
  const { altitude } = world.bodies.sun
  const glow = world.light.afterglow
  if (!glow || altitude >= 0.5) return null
  const sun = sunsetLit(altitude, km)
  const shadowed = (1 - sun) * smoothstep(0.5, -1.5, altitude) * smoothstep(-7, -5, altitude)
  const sky = scaleLight(mixRgb(stopAt(stops, 0.2), glow.rgb, SHADOW_GLOW), SHADOW_DIM)
  const t = SHADOW_TAKES * shadowed
  const inShadow = { body: mixRgb(body, sky, t), shade: mixRgb(shade, scaleLight(sky, SHADOW_DEEP), t),
    lit: mixRgb(unlit, scaleLight(sky, 1 / SHADOW_DIM), t) }
  const after = light && light.under > 0 ? light.strength : 0
  if (!after) return inShadow
  // The afterglow adds its light to the sky's, so the lit tones are mixed as light: in Oklab the red-orange glow and the
  // blue-violet twilight sky met in a magenta no dusk sky shows; added, they keep the glow's rose-orange. The air between
  // the eye and a lit deck is lit by the same low glow: its airlight is the glowing low sky's as much as the violet above.
  const air = mixLight(tones.behind, stopAt(stops, AIRLIGHT_ROW), AIRLIGHT_LOW)
  const lit = mixLight(inShadow.lit, mixLight(light!.rgb, air, tones.fade), after)
  return { lit, body: mixLight(inShadow.body, lit, AFTER_BODY * after), shade: mixLight(inShadow.shade, scaleLight(lit, AFTER_DEEP), AFTER_SHADE * after) }
}
