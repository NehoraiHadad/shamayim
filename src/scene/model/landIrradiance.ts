//# allFunctionsCalledOnLoad
import type { Camera } from '../../domain/camera'
import { MOON_RGB } from '../../world/light'
import { cloudLight } from '../../world/lightCloud'
import { moonlightStrength } from '../../world/moonlight'
import type { LightDir, Normal } from '../../world/livingLight'
import { smoothstep } from '../../world/ridgeLighting'
import { aerosolDepth, solarBeam } from '../../world/sceneLight'
import type { RGB, WorldState } from '../../world/types'
import { dirAtBearing, linearLuminance, srgbRgbToLinear, unitChroma, WET_REFLECTANCE_DROP } from './landRadiance'
import { afterglowWeight, DAY_CLOUD_DHI_GAIN, diffuseSky } from './landSkyIrradiance'

export type RadianceLight = Pick<WorldState['light'], 'azimuth' | 'altitude' | 'dir' | 'palette' | 'ambient' | 'shares' | 'diffuse'>
  & Partial<Pick<WorldState['light'], 'afterglow'>>

export type RadianceWorld = Pick<WorldState, 'ground'> & {
  light: RadianceLight
  bodies?: Pick<WorldState['bodies'], 'sun' | 'moon'>
  air?: Pick<WorldState['air'], 'visibilityKm' | 'dustWeight'> & Partial<Pick<WorldState['air'], 'farFade' | 'humidity'>>
  camera?: Pick<Camera, 'heading' | 'handed'>
  cloudField?: WorldState['cloudField']
}
export interface LandIrradiance {
  eSunPi: number; eMoonPi: number; eSkyPi: number
  cSun: [number, number, number]; cMoon: [number, number, number]; cSky: [number, number, number]
  sunDir: LightDir; moonDir: LightDir; sunAz: number; sunAlt: number; moonAz: number; moonAlt: number
  yHorizon: number; wetFactor: number; skyBias: number
  eSunVec: [number, number, number]; eMoonVec: [number, number, number]; eSkyVec: [number, number, number]
  /** The colour of the sky's sun-side moment (`skyBias`), at the sky's irradiance: the sky about the sun, not the dome's mean. */
  eGlowVec: [number, number, number]
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const scale = (rgb: RGB, k: number): [number, number, number] => [rgb[0] * k, rgb[1] * k, rgb[2] * k]
const normalized = (rgb: RGB) => scale(rgb, 1 / Math.max(1e-6, linearLuminance(rgb)))

/** Cosine integral of an isotropic dome plus the first azimuthal moment of the solar-side lobe. */
export function skyView(normal: Normal, sun: LightDir, bias: number) {
  const horizontal = Math.hypot(sun.across, sun.ahead) || 1
  return clamp01((1 + normal[2]) * 0.5 + bias * (normal[0] * sun.across + normal[1] * sun.ahead) / horizontal)
}

/**
 * The sky's light on a receiver (linear RGB): the dome's even part (`(1 + n_z)/2`) in the dome's mean colour, and its
 * sun-side moment (`skyBias`, the same first azimuthal moment `skyView` takes) in the colour of the sky about the sun.
 * The luminance is `skyView`'s; only its colour is split: a face turned to the sun sees the bright, beam-coloured sky on
 * that side (forward scatter, the afterglow, a deck's sun-lit bases) over the dome's mean; a face turned away sees less of
 * the dome, in the dome's own cooler colour (the Earth's shadow, the deck's unlit bases), not a sky with the glow taken out.
 */
export function skyOn(normal: Normal, sun: LightDir, irr: Pick<LandIrradiance, 'eSkyVec' | 'eGlowVec' | 'skyBias'>, view = 1,
  out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const iso = clamp01((1 + normal[2]) * 0.5), turn = skyView(normal, sun, irr.skyBias) - iso
  const lean = turn > 0 ? irr.eGlowVec : irr.eSkyVec
  for (let i = 0; i < 3; i++) out[i] = Math.max(0, (irr.eSkyVec[i] * iso + lean[i] * turn) * view)
  return out
}

/**
 * The sun-side lean of the sky's light while the sun is low (sunrise and sunset, and the afterglow after it): the twilight
 * arch and the forward-scattered sky stand on the sun's side, the Earth's shadow on the other; under a deck the low beam
 * lights the bases on the sun's side (from under the deck's edge and through its gaps) while the far bases see only the
 * light the deck lets through. All-sky radiance under a low sun runs some 2–3× brighter on the sun's half than on the far
 * one (clear and broken skies alike); a vertical face's irradiance from a dome of radiance `1 + k cos φ` leans by a moment
 * `b`, the sun-facing wall over the turned-away one being `(½ + b)/(½ − b)`: `LOW_LOBE` makes that 2. A closed thick deck
 * spreads its light evenly (Lambertian base), so most of it goes as the deck closes (`CLOSED_LEAN`).
 */
export const LOW_LOBE = 1 / 6
const CLOSED_LEAN = 0.6
export const lowSkyLean = (sunAlt: number, cloud: number) =>
  LOW_LOBE * smoothstep(15, 4, sunAlt) * smoothstep(-6.5, -1, sunAlt) * (1 - CLOSED_LEAN * smoothstep(0.92, 1, cloud))

// Bird & Hulstrom (SERI/TR-642-761), evaluated at 52° zenith, air mass 1.62, 101325 Pa,
// 1361 W/m² extraterrestrial DNI, 0.30 atm-cm ozone, 1.5 cm water, 0.116 AOD at 500 nm,
// 0.166 at 380 nm (Ångström 1.3), 0.85 aerosol asymmetry and 0.18 ground albedo:
// The unrounded DNI and DHI (about 828 and 109 W/m²) give the clear beam/fill ratio 7.62.
// The 5.65 divisor is the illustration's daytime radiance scale, independent of horizon azimuth.
const DAY_DHI = 1 / 5.65
export const SUN_TO_SKY = 7.62
const DAY_DNI = SUN_TO_SKY * DAY_DHI
const REF_AIR = { visibilityKm: 30, dustWeight: 0 }
export const REF_BEAM = solarBeam(38, REF_AIR).strength
const REF_SCATTER = 0.099 + aerosolDepth(REF_AIR)[1]

// Kyba, Mohar & Posch 2017, doi:10.1093/astrogeo/atx025: ~0.05–0.1 lx typical moonlight,
// peak near 0.3 lx. Moon share carries phase, height, air and open deck. Use 0.30 lx full moon
// against a 0.625 lx illustration reference at night, with a daylight-relative fade in twilight.
const FULL_MOON_LUX = 0.30
const NIGHT_EXPOSURE_LUX = 0.625
/**
 * The night's exposure under the moon: the eye (and a night photograph) opens to the moonlight, so a bright moon high in an
 * open sky lifts the whole land's display by up to `1 + MOON_EXPOSURE` (the land silvered, its moonlit slopes and walls
 * standing off their moon shadows), in proportion to the moon's own share (phase, height, air, the deck's openings). A
 * moonless night keeps the night's exposure as it was; twilight keeps the sky's own meter.
 */
const MOON_EXPOSURE = 2.6
// Keep the existing land exposure cap at 115% of the reference DNI.
const beamShare = (strength: number) => Math.min(1.15, strength / REF_BEAM)
const CLEAR_NOON_BEAM = DAY_DNI * beamShare(solarBeam(90, REF_AIR).strength)
const memo = new WeakMap<RadianceWorld, LandIrradiance>()

/** Direct beam in the picture's own exposure relative to clear noon, before receiver wet reflectance. */
export function clearNoonBeamShare(world: RadianceWorld, body: 'sun' | 'moon'): number {
  const { eSunPi, eMoonPi } = landIrradiance(world)
  return (body === 'sun' ? eSunPi : eMoonPi) / CLEAR_NOON_BEAM
}

/** How much of a cloud deck's diffuse takes the beam's colour (its lit bases), and the zenith beam it is measured against. */
const CLOUD_BEAM = 0.5
const ZENITH_BEAM = solarBeam(90, REF_AIR).transmission

/**
 * The share of the daylight diffuse that the excess aerosol adds (over the reference air), against the whole: the same
 * `DAY_CLOUD_DHI_GAIN` step the dome takes for it, less what a cloud deck already greys.
 */
const aerosolDhi = (cloud: number, scatter: number) =>
  Math.max(0, DAY_CLOUD_DHI_GAIN * (Math.max(cloud, scatter) - cloud)) / (1 + DAY_CLOUD_DHI_GAIN * Math.max(cloud, scatter))

/**
 * Haze adds diffuse light that is not the blue of the clear dome: aerosol (Mie) scattering is nearly grey, so the light it
 * scatters down keeps the colour of the beam it took it from, here the beam halfway down its slant path (the square
 * root of the whole path's transmission). A hazy afternoon's shade is a warm white, not the clear sky's blue.
 */
function hazyDiffuse(sky: [number, number, number], transmission: readonly number[], share: number): [number, number, number] {
  if (share <= 1e-4) return sky
  // Against the high sun's own (white on the illustration's daylight reference), so only the beam's reddening tints it.
  const half = normalized(transmission.map((t, i) => Math.sqrt(t / ZENITH_BEAM[i])) as unknown as RGB)
  return normalized(sky.map((c, i) => c + (half[i] - c) * share) as unknown as RGB)
}

/** Unit-luminance colour of the sky about the sun: the half-path beam (as `hazyDiffuse`), turning to the afterglow's. */
function glowChroma(transmission: readonly number[], afterglow: number, glow?: RGB): [number, number, number] {
  const half = transmission.map((t, i) => Math.sqrt(t / ZENITH_BEAM[i]))
  const rgb = glow && afterglow > 0 ? normalized(srgbRgbToLinear(glow)) : null
  const mixed = normalized(half.map((h, i) => {
    const n = h / Math.max(1e-6, linearLuminance(half as unknown as RGB))
    return rgb ? n + (rgb[i] - n) * afterglow : n
  }) as unknown as RGB)
  return [Math.min(3, mixed[0]), Math.min(3, mixed[1]), Math.min(3, mixed[2])]
}

/**
 * The air the beam crosses on its way down, from the visibility measured at the ground. Hygroscopic haze swells in humid
 * air (Hänel 1976: extinction grows as `((1 − RH)/(1 − RH₀))^−γ`, γ ≈ 0.5 for continental and mixed aerosol), and that
 * growth is the ground's: the layer above it is drier, so the column holds the dry particles' extinction, not the
 * swollen one Koschmieder reads at eye level. Without a humidity, or in dry air, the measured visibility stands.
 */
const HYGRO_GAMMA = 0.5, DRY_RH = 40, MOST_RH = 95, AIR_EXTINCTION = 0.0116
export function columnAir<A extends { visibilityKm: number; humidity?: number | null }>(air: A): A {
  const rh = air.humidity
  if (rh == null || rh <= DRY_RH) return air
  const growth = ((100 - Math.min(MOST_RH, rh)) / (100 - DRY_RH)) ** -HYGRO_GAMMA
  const wet = Math.max(0, 3.912 / Math.max(1, air.visibilityKm) - AIR_EXTINCTION)
  return { ...air, visibilityKm: 3.912 / (wet / growth + AIR_EXTINCTION) }
}

export function landIrradiance(world: RadianceWorld): LandIrradiance {
  const known = memo.get(world)
  if (known) return known
  const { light } = world
  const sunAz = world.bodies?.sun.azimuth ?? light.azimuth
  const sunAlt = world.bodies?.sun.altitude ?? (light.shares.moon > light.shares.sun ? -15 : light.altitude)
  const moonAz = world.bodies?.moon.azimuth ?? light.azimuth
  const moonAlt = world.bodies?.moon.altitude ?? (light.shares.moon > light.shares.sun ? light.altitude : -15)
  const air = columnAir(world.air ?? REF_AIR)
  const beam = solarBeam(sunAlt, air)
  const field = world.cloudField?.field
  const open = field ? cloudLight({ low: 0, mid: 0, high: 0 }, field).open : undefined
  // The viewer's disc can be below a ridge while the terrain across the valley is in the beam.
  // Solar and lunar terrain clearance are evaluated at the receiver. Minimal worlds without
  // a cloud field use their supplied world light shares.
  const openVisible = open === undefined ? clamp01(light.shares.sun / Math.max(1e-4, beam.strength ** 0.35))
    : open * smoothstep(-0.265, 0.265, sunAlt)
  const moon = world.bodies?.moon
  const moonShare = open === undefined || !moon ? light.shares.moon
    : open * moonlightStrength({ altitude: moon.altitude, azimuth: moon.azimuth, fraction: moon.illumination },
      sunAlt, 0, world.air?.farFade ?? 0)
  const day = smoothstep(2, 15, sunAlt)
  const tau = 0.099 + aerosolDepth(air)[1]
  const scatter = Math.min(0.7, Math.max(0, 1 - Math.exp(REF_SCATTER - tau)))
  const sky = diffuseSky(light, sunAlt, tau)
  const eSkyPi = sky.amount * (1 - day) + DAY_DHI * (1 + DAY_CLOUD_DHI_GAIN * Math.max(clamp01(light.diffuse), scatter)) * day
  const eSunPi = DAY_DNI * openVisible * beamShare(beam.strength)
  const eMoonPi = FULL_MOON_LUX / NIGHT_EXPOSURE_LUX * clamp01(moonShare)
  const cSun = normalized(beam.transmission as unknown as RGB), cMoon = unitChroma(MOON_RGB)
  // Grey scatterers (haze, a cloud deck lit from the sun's side) hand down the beam's colour, not the clear dome's blue.
  const cloudLit = CLOUD_BEAM * clamp01(light.diffuse) * smoothstep(0, 3, sunAlt)
  const cSky = hazyDiffuse(normalized(sky.rgb), beam.transmission, clamp01(day * aerosolDhi(clamp01(light.diffuse), scatter) + cloudLit))
  // The sky about the sun: the beam's colour halfway down its path (forward scatter), the afterglow once it is set.
  const skyBias = Math.max(sky.bias, lowSkyLean(sunAlt, clamp01(light.diffuse)))
  const cGlow = glowChroma(beam.transmission, light.afterglow ? afterglowWeight(sunAlt) : 0, light.afterglow?.rgb)
  const wetFactor = 1 - WET_REFLECTANCE_DROP * clamp01(world.ground.wet)
  const heading = world.camera?.heading ?? 180, handed = world.camera?.handed ?? 1
  const sunDir = world.bodies ? dirAtBearing(sunAz, sunAlt, heading, handed) : light.dir
  const moonDir = world.bodies ? dirAtBearing(moonAz, moonAlt, heading, handed) : light.dir
  const irr: LandIrradiance = {
    eSunPi, eMoonPi, eSkyPi, cSun, cMoon, cSky, sunDir, moonDir, sunAz, sunAlt, moonAz, moonAlt,
    yHorizon: sky.exposure * (1 + MOON_EXPOSURE * smoothstep(-4, -10, sunAlt) * clamp01(moonShare)), wetFactor, skyBias,
    eSunVec: scale(cSun, eSunPi * wetFactor), eMoonVec: scale(cMoon, eMoonPi * wetFactor), eSkyVec: scale(cSky, eSkyPi * wetFactor),
    eGlowVec: scale(cGlow, eSkyPi * wetFactor),
  }
  memo.set(world, irr)
  return irr
}
