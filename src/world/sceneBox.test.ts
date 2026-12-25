import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { SCENE_H } from './sceneBox'

it('the page gives the scene the height it is painted at (168 px of page for 148 px of canvas stretched the land)', () => {
  expect(readFileSync('src/ui/tokens.css', 'utf8')).toContain(`--scene-h: ${SCENE_H}px;`)
})
