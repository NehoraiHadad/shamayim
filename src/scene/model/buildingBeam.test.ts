import { expect, it } from 'vitest'
import { beamSeen, reflectedGround, sunlitGround, type BuildingSurroundings } from './buildingGround'
import type { LandIrradiance } from './landIrradiance'

const dir = { x: 0, y: -.6, up: .5 } as unknown as LandIrradiance['sunDir']
const irr = {
  eSunPi: 3, eMoonPi: 0, eSkyPi: 1, sunDir: dir, moonDir: { x: 0, y: 0, up: -1 }, sunAz: 200, sunAlt: 30,
  yHorizon: 1, wetFactor: 1, skyBias: 0, eSunVec: [3.2, 3, 2.6], eMoonVec: [0, 0, 0], eSkyVec: [.9, 1, 1.2], eGlowVec: [1, 1, 1],
} as unknown as LandIrradiance
const rho: [number, number, number] = [.2, .17, .12]
const state: BuildingSurroundings = { irr, air: [.5, .55, .6], rho, ground: reflectedGround(rho, irr, .92, sunlitGround(dir)), streetY: .2 }

it('keeps the surroundings whole while the place sees the whole beam', () => {
  expect(beamSeen(state, 1)).toBe(state)
})

it('takes the beam off the faces and the street together in the terrain\'s shadow, the sky kept', () => {
  const shaded = beamSeen(state, 0)
  expect(shaded.irr.eSunVec).toEqual([0, 0, 0])
  expect(shaded.irr.eSkyVec).toBe(irr.eSkyVec)
  shaded.ground.forEach((v, i) => expect(v).toBeCloseTo(.92 * rho[i] * irr.eSkyVec[i]))
  expect(shaded.streetY).toBeLessThan(beamSeen(state, .99).streetY)
  const half = beamSeen(state, .5)
  half.ground.forEach((v, i) => expect(v).toBeGreaterThan(shaded.ground[i]))
})
