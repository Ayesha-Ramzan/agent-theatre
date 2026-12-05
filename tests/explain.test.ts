import assert from 'node:assert/strict'
import { test } from 'node:test'
import { explain } from '../web/src/explain.js'
import { URDU_STATION_COPY } from '../web/src/explainUrdu.js'
import { emptyScene } from '../web/src/scene.js'
import { CATEGORIES } from '../web/src/theme.js'

test('Stage explanations default to English and can explain the same step in Roman Urdu', () => {
  const scene = emptyScene()
  assert.equal(explain(scene).title, 'Waiting')
  assert.equal(explain(scene, 'ur-Latn').title, 'Intezaar')
  scene.step = 'observe'
  assert.match(explain(scene, 'ur-Latn').body, /Tool ka nateeja/)
})

test('Roman Urdu covers every tool station and the helper explanation', () => {
  const scene = emptyScene()
  scene.step = 'act'
  for (const category of CATEGORIES) {
    scene.category = category
    assert.match(explain(scene, 'ur-Latn').title, /Tool chal raha hai/)
    assert.ok(URDU_STATION_COPY[category].purpose)
  }
  scene.current = { kind: 'thinking', id: 'helper', agent: 'helper', session: 'fixture', ts: 0 }
  assert.equal(explain(scene, 'ur-Latn').title, 'Helper kaam kar raha hai')
})
