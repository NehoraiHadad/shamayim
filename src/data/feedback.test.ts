import { describe, expect, it } from 'vitest'
import { MAX_TEXT, parseFeedback } from './feedback'
import { ladybugState } from '../ui/feedback/ladybugState'
import { feedbackContext, type AppState, type DeviceState } from './feedbackContext'

const app: AppState = { place: { id: 'shadmot-mehola', nameHe: 'שדמות מחולה', lat: 32.3465, lon: 35.5325 }, now: '2026-12-01T18:05',
  sceneAt: null, status: 'ready', freshness: 'fresh', source: 'open-meteo', theme: 'dusk', sceneStyle: 'real' }
const device: DeviceState = { userAgent: 'phone', language: 'he-IL', timeZone: 'Asia/Jerusalem', screen: '390x844@3',
  viewport: '390x700', standalone: true, online: true, reducedMotion: false, dark: false, connection: '4g' }

describe('feedbackContext', () => {
  const context = feedbackContext(app, device, new Date('2026-12-01T16:05:00Z'), 'abc1234')

  it('rounds the place to about a kilometre and carries the build', () => {
    expect(context).toMatchObject({ placeId: 'shadmot-mehola', lat: 32.35, lon: 35.53, build: 'abc1234', sentAt: '2026-12-01T16:05:00.000Z' })
  })

  it('passes the Worker’s own check', () => {
    expect(parseFeedback({ kind: 'bug', text: 'x', contact: null, context })?.context).toEqual(context)
  })
})

describe('parseFeedback', () => {
  const ok = { kind: 'idea', text: '  גרף רוח  ', contact: ' ', context: null }

  it('trims the text, and an empty contact is none', () => {
    expect(parseFeedback(ok)).toEqual({ kind: 'idea', text: 'גרף רוח', contact: null, context: null })
  })

  it.each([
    ['an unknown kind', { ...ok, kind: 'spam' }],
    ['an empty text', { ...ok, text: '   ' }],
    ['a long text', { ...ok, text: 'א'.repeat(MAX_TEXT + 1) }],
    ['a missing field', { kind: 'idea', text: 'x', contact: null }],
    ['an extra field', { ...ok, ip: '1.2.3.4' }],
    ['a nested context', { ...ok, context: { place: { lat: 1 } } }],
    ['a strange key', { ...ok, context: { 'a b': 1 } }],
    ['an array', [ok]],
  ])('refuses %s', (_, body) => {
    expect(parseFeedback(body)).toBeNull()
  })
})

describe('ladybugState', () => {
  it('follows the kind while writing, and the send after', () => {
    expect(ladybugState('edit', 'idea')).toBe('idea')
    expect(ladybugState('sending', 'idea')).toBe('busy')
    expect(ladybugState('sent', 'bug')).toBe('success')
    expect(ladybugState('failed', 'bug')).toBe('error')
    expect(ladybugState('busy', 'other')).toBe('error')
  })
})
