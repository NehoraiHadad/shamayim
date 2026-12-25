import { expect, it } from 'vitest'
import type { LayerDesc } from '../model/types'
import { DEFAULT_STYLE, SCENE_STYLES, styleKey, traitsOf } from './hands'
import { LOOKS } from './looks'
import { PAINTERS } from './painters'
import { STYLES } from './styles'

const KINDS = Object.keys(PAINTERS[DEFAULT_STYLE]) as (keyof typeof PAINTERS[typeof DEFAULT_STYLE])[]
const layer = (kind: string) => ({ kind }) as LayerDesc

it('registers the same styles everywhere', () => {
  for (const registry of [PAINTERS, LOOKS, STYLES]) expect(Object.keys(registry)).toEqual(SCENE_STYLES)
  for (const style of SCENE_STYLES) expect(LOOKS[style].light).toBe(STYLES[style].light)
})

it.each(SCENE_STYLES)('knows what the %s painters are without loading them', (style) => {
  for (const kind of KINDS) {
    const painter = PAINTERS[style][kind], traits = traitsOf(layer(kind))
    expect([kind, Boolean(traits.light), Boolean(traits.formless)]).toEqual([kind, Boolean(painter.light), Boolean(painter.formless)])
    expect([kind, styleKey(layer(kind), style)]).toEqual([kind, painter === PAINTERS[DEFAULT_STYLE][kind] ? '' : `~${style}`])
  }
})
