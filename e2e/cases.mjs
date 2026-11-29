// The pixel test moments (docs/design/CANVAS-SCENE-PLAN.md §3, tier 2): the 8 baseline places at 4 hours, the weather
// moments at Haifa, Jerusalem and Tiberias, and 6 references at dpr 2 for crispness.
export const PLACES = ['shadmot-mehola', 'tel-aviv', 'jerusalem', 'haifa', 'rosh-pina', 'ramon-crater', 'tiberias', 'ein-gedi']
export const HOURS = ['06:20', '12:00', '16:30', '21:00']
const DAY = '2026-11-17'
const WEATHER = [['rain', '12:00'], ['overcast', '12:00'], ['clear', '21:00'], ['dust', '12:00'], ['snow', '12:00']]

export const CASES = [
  ...PLACES.flatMap((place) => HOURS.map((hour) => ({ place, at: `${DAY}T${hour}` }))),
  ...['haifa', 'jerusalem', 'tiberias'].flatMap((place) => WEATHER.map(([weather, hour]) => ({ place, at: `${DAY}T${hour}`, weather }))),
  ...[['haifa', '16:30'], ['jerusalem', '06:20'], ['tiberias', '12:00'], ['tel-aviv', '12:00'], ['ein-gedi', '16:30'],
    ['shadmot-mehola', '06:20']].map(([place, hour]) => ({ place, at: `${DAY}T${hour}`, dpr: 2 })),
  // C8: the land not known yet (the mist and the forming line, still: the line whole), offline (the quiet mist), loading
  // in rain, and the land arriving part way (its reveal 0.7 s in, laid with motion).
  ...[['haifa', '16:30', 'loading'], ['jerusalem', '12:00', 'offline'], ['ein-gedi', '21:00', 'loading'],
    ['tiberias', '12:00', 'loading', 'rain'], ['haifa', '16:30', 'arrive', '', '0.7'], ['rosh-pina', '06:20', 'arrive', '', '1.2']]
    .map(([place, hour, land, weather = '', phase = '0']) => ({ place, at: `${DAY}T${hour}`, land, weather, phase })),
  { place: 'rosh-pina', at: '2026-02-15T12:00', weather: 'land-wind', name: 'land-wind-rosh-pina' },
  { place: 'kalya', at: '2026-02-15T12:00', weather: 'land-wind', phase: '0.8', nearPalmFixture: true, name: 'land-wind-kalya-palms' },
  { place: 'ramon-crater', at: '2026-08-15T12:00', weather: 'land-wind', phase: '2', name: 'land-wind-ramon-crater' },
  // The observed map (docs/plans/sky-now.md, B): the real /v1/sky-now answer of 29 Nov 2026 at its own minute, a band to
  // the north and north-west and the south clear, over a synthetic model day of 56 % everywhere. In both styles.
  ...['real', 'drawn'].map((style) => ({ place: 'shadmot-mehola', at: '2026-11-29T16:30', sky: 'shadmot-mehola-2026-11-29', style,
    name: `sky-now-shadmot-mehola-2026-11-29-1630-${style}` })),
]

// The wear card's clothesline (`scene.html?wear=`): calm and sunny, a gale, rain, dusk and night, two at dpr 2. Each its own
// garments, so every shape is seen; the still is the card's box on its paper (`WEAR_CLIP`).
export const WEAR_CLIP = { x: 0, y: 0, width: 375, height: 150 }
const WEAR = [
  ['calm', '12:00', 'calm', 'tee,longSleeve,sunHat,water'],
  ['windy', '12:00', 'gale', 'sweater,jacket,umbrella'],
  ['rain', '12:00', 'rain', 'jacket,rainJacket,umbrella'],
  ['dusk', '16:30', 'clear', 'longSleeve,coat,umbrella'],
  ['night', '21:00', 'clear', 'coat,sweater,rainJacket'],
]
CASES.push(...WEAR.map(([name, hour, weather, wear]) => ({ place: 'jerusalem', at: `${DAY}T${hour}`, weather, wear, name: `wear-${name}` })),
  ...WEAR.filter(([name]) => name === 'calm' || name === 'rain')
    .map(([name, hour, weather, wear]) => ({ place: 'jerusalem', at: `${DAY}T${hour}`, weather, wear, name: `wear-${name}`, dpr: 2 })))
