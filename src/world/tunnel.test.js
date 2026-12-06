import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { SEGMENT_COUNT } from '../config/world.js'
import { createTunnel } from './tunnel.js'

function stubMaterials() {
  const stub = () => new THREE.MeshBasicMaterial()
  return {
    metal: stub(),
    ribIce: stub(),
    ribSodium: stub(),
    stripIce: stub(),
    metalHi: stub(),
    volumetricShaft: stub(),
    plate: stub(),
  }
}

function fakeTemplate() {
  return {
    geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshStandardMaterial({ map: new THREE.Texture() }),
    size: new THREE.Vector3(1, 1, 1),
  }
}

test('heroes replace their procedural props and follow the recycle rolls', () => {
  const scene = new THREE.Scene()
  const tunnel = createTunnel(scene, stubMaterials(), {
    loadHeroes: false,
    heroTemplates: { panel: fakeTemplate(), gantry: fakeTemplate(), junction: fakeTemplate() },
  })
  assert.equal(tunnel.segments.length, SEGMENT_COUNT)
  for (const segment of tunnel.segments) {
    assert.equal(segment.heroPanel.visible, segment.showPanel)
    assert.equal(segment.panel.visible, false, 'the procedural panel gives way to its hero')
    assert.equal(segment.heroGantry.visible, segment.showGantry)
    assert.equal(segment.gantry.visible, false, 'the procedural gantry gives way to its hero')
    // The junction dresses the cable run; the cable itself stays.
    assert.equal(segment.heroJunction.visible, segment.showCable)
    assert.equal(segment.cable.visible, segment.showCable)
  }
})

test('heroes scroll with their segment and reset restores the pool depth', () => {
  const scene = new THREE.Scene()
  const tunnel = createTunnel(scene, stubMaterials(), {
    loadHeroes: false,
    heroTemplates: { gantry: fakeTemplate() },
  })
  const segment = tunnel.segments[0]
  const before = segment.heroGantry.matrixWorld.elements[14]
  tunnel.scroll(2)
  assert.equal(segment.heroGantry.matrixWorld.elements[14], before + 2)
  tunnel.reset()
  assert.equal(segment.group.position.z, 10)
  assert.equal(segment.heroGantry.matrixWorld.elements[14], segment.heroGantry.matrix.elements[14] + 10)
})

test('a refused hero keeps the procedural prop', (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const scene = new THREE.Scene()
  const tunnel = createTunnel(scene, stubMaterials(), { loadHeroes: false })
  const segment = tunnel.segments[0]
  const panelWasVisible = segment.panel.visible
  assert.equal(tunnel.installHero('panel', { geometry: null, material: null }), false)
  assert.equal(warn.mock.callCount(), 1)
  assert.equal(segment.heroPanel, null)
  assert.equal(segment.panel.visible, panelWasVisible)
  // An installed hero can still land afterwards.
  assert.equal(tunnel.installHero('panel', fakeTemplate()), true)
  assert.equal(segment.panel.visible, false)
})
