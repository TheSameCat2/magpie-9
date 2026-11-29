import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BIRD_HIT, TUNNEL_APOTHEM } from '../../config/world.js'
import { difficulty } from '../../config/rules.js'
import { createRng } from '../../lib/rng.js'
import { hexOutside, hitObstacle } from '../collision.js'
import { PLATE_DEPTH, createBulkheadGeometry } from './geometry.js'
import {
  GATE_TYPES,
  HOLE_W,
  HOLE_H,
  LASER_COL_MAX_X,
  LASER_COL_MIN_SCORE,
  LASER_GAP,
  OPENING_EDGES,
  layoutGate,
  openingShape,
  pickGateType,
  SLED_MAX_AMP,
  SLED_MIN_PERIOD,
} from './layout.js'

function centred() {
  return { x: 0, y: 0, z: 0 }
}

function hatchCorners(x, y) {
  const hw = HOLE_W * 0.5
  const hh = HOLE_H * 0.5
  return [
    [x - hw, y - hh],
    [x - hw, y + hh],
    [x + hw, y - hh],
    [x + hw, y + hh],
  ]
}

test('pylons always hit a bird sitting on the conduit centre', () => {
  for (const sideRand of [0, 0.49, 0.5, 0.99]) {
    const layout = layoutGate('pylon', 1, () => sideRand)
    const gate = { type: 'pylon', z: 0, depth: 0.42, side: layout.side, edge: layout.edge }
    assert.equal(hitObstacle(centred(), BIRD_HIT, gate), true, `side=${layout.side}`)
  }
})

test('early post-tutorial bulkheads leave the hull a centre path', () => {
  const rand = createRng(20260911)
  const offset = difficulty(2).offset
  let hits = 0
  const n = 80
  for (let i = 0; i < n; i++) {
    const layout = layoutGate('bulkhead', offset, rand)
    const gate = { type: 'bulkhead', z: 0, depth: 0.3, hole: layout.hole }
    if (hitObstacle(centred(), BIRD_HIT, gate)) hits += 1
  }
  assert.equal(hits, 0, `centred-hit rate ${hits}/${n}`)
})

test('capped-offset bulkheads still punish a bird that never strafes', () => {
  const rand = createRng(20260911)
  const offset = difficulty(20).offset
  let hits = 0
  const n = 200
  for (let i = 0; i < n; i++) {
    const layout = layoutGate('bulkhead', offset, rand)
    const gate = { type: 'bulkhead', z: 0, depth: 0.3, hole: layout.hole }
    if (hitObstacle(centred(), BIRD_HIT, gate)) hits += 1
  }
  assert.ok(hits / n >= 0.4, `centred-hit rate ${hits}/${n} = ${(hits / n).toFixed(3)}`)
})

test('every sampled bulkhead hole stays inside the hex', () => {
  const rand = createRng(99)
  for (let score = 0; score <= 20; score++) {
    const offset = score < 2 ? 0 : difficulty(score).offset
    for (let i = 0; i < 30; i++) {
      const { hole } = layoutGate('bulkhead', offset, rand)
      for (const [x, y] of hatchCorners(hole.x, hole.y)) {
        assert.equal(
          hexOutside(x, y, TUNNEL_APOTHEM),
          false,
          `score ${score} corner (${x.toFixed(3)}, ${y.toFixed(3)})`,
        )
      }
    }
  }
})

test('tutorial offset 0 leaves the centre lane open', () => {
  const layout = layoutGate('bulkhead', 0, () => 0.3)
  const gate = { type: 'bulkhead', z: 0, depth: 0.3, hole: layout.hole }
  assert.equal(hitObstacle(centred(), BIRD_HIT, gate), false)
})

test('tutorial offset 0 centres the laser band; runs still scatter it', () => {
  for (const r of [0, 0.25, 0.75, 0.99]) {
    assert.equal(layoutGate('laser-bar', 0, () => r).gapY, 0)
  }
  assert.notEqual(layoutGate('laser-bar', difficulty(3).offset, () => 0.99).gapY, 0)
})

test('sleds never appear before score 8 or inside the warm-up gates', () => {
  const lo = () => 0
  assert.equal(pickGateType(0, 20, lo), 'bulkhead')
  assert.equal(pickGateType(1, 20, lo), 'bulkhead')
  assert.equal(pickGateType(5, 7, lo), 'pylon')
  assert.equal(pickGateType(5, 8, lo), 'sled')
})

test('high rolls fall through to bulkhead at any score', () => {
  const hi = () => 0.99
  assert.equal(pickGateType(5, 20, hi), 'bulkhead')
})

test('sled motion stays bounded and quickens as the offset grows', () => {
  const soft = layoutGate('sled', difficulty(8).offset, createRng(7))
  const hard = layoutGate('sled', difficulty(20).offset, createRng(7))
  for (const layout of [soft, hard]) {
    assert.ok(layout.sled.amp <= SLED_MAX_AMP, `amp ${layout.sled.amp}`)
    assert.ok(layout.sled.period >= SLED_MIN_PERIOD, `period ${layout.sled.period}`)
  }
  assert.ok(hard.sled.period <= soft.sled.period)
})

test('every sled swing position stays inside the hex', () => {
  const rand = createRng(4242)
  for (let score = 8; score <= 22; score++) {
    const offset = difficulty(score).offset
    for (let i = 0; i < 20; i++) {
      const { sled } = layoutGate('sled', offset, rand)
      for (let k = 0; k < 8; k++) {
        const hx = sled.baseX + sled.amp * Math.sin((k / 8) * Math.PI * 2)
        for (const [x, y] of hatchCorners(hx, sled.baseY)) {
          assert.equal(
            hexOutside(x, y, TUNNEL_APOTHEM),
            false,
            `score ${score} phase ${k} corner (${x.toFixed(3)}, ${y.toFixed(3)})`,
          )
        }
      }
    }
  }
})

test('pickGateType still returns sleds regardless of score once unlocked', () => {
  assert.equal(
    pickGateType(8, 8, () => 0),
    'sled',
  )
  assert.equal(
    pickGateType(20, 20, () => 0),
    'sled',
  )
})

test('opening shape traces the hatch rect and follows a sled hatch live', () => {
  const shape = {}
  const gate = { type: 'sled', hole: { x: 0.4, y: -0.3, w: HOLE_W, h: HOLE_H } }
  openingShape(gate, shape)
  assert.deepEqual(shape, {
    x: 0.4,
    y: -0.3,
    hw: HOLE_W / 2,
    hh: HOLE_H / 2,
    edges: OPENING_EDGES.all,
    nx: 0,
  })
  gate.hole.x = 1.1
  assert.equal(openingShape(gate, shape).x, 1.1)
})

test('opening shape spans the conduit for a laser band, horizontal edges only', () => {
  const shape = openingShape({ type: 'laser-bar', gapY: 0.7, gapH: LASER_GAP }, {})
  assert.equal(shape.x, 0)
  assert.equal(shape.y, 0.7)
  assert.equal(shape.hh, LASER_GAP / 2)
  assert.ok(shape.hw >= TUNNEL_APOTHEM)
  assert.equal(shape.edges, OPENING_EDGES.horizontal)
})

test('opening shape for a pylon is its open edge with the normal facing the gap', () => {
  for (const sideRand of [0, 0.99]) {
    const layout = layoutGate('pylon', 1, () => sideRand)
    const shape = openingShape({ type: 'pylon', side: layout.side, edge: layout.edge }, {})
    assert.equal(shape.x, layout.edge)
    assert.equal(shape.hw, 0)
    assert.equal(shape.edges, OPENING_EDGES.vertical)
    assert.equal(shape.nx, layout.side === 'left' ? 1 : -1, `side=${layout.side}`)
    assert.ok(hexOutside(shape.x, shape.hh, TUNNEL_APOTHEM) === false)
  }
})

test('a sled is never followed directly by another sled', () => {
  const lo = () => 0
  assert.equal(pickGateType(9, 20, lo, 'sled'), 'pylon')
  for (const prev of [null, 'bulkhead', 'laser-bar', 'pylon']) {
    assert.equal(pickGateType(9, 20, lo, prev), 'sled', `prev=${prev}`)
  }
})

test('vertical lasers never appear below their unlock score', () => {
  const lo = () => 0
  assert.notEqual(pickGateType(50, LASER_COL_MIN_SCORE - 1, lo), 'laser-col')
  assert.equal(pickGateType(50, LASER_COL_MIN_SCORE, lo), 'laser-col')
  assert.equal(pickGateType(1, LASER_COL_MIN_SCORE, lo), 'bulkhead')
})

test('below the unlock, pickGateType draws the same RNG sequence as before', () => {
  let draws = 0
  const counting = () => {
    draws += 1
    return 0.99
  }
  pickGateType(50, LASER_COL_MIN_SCORE - 1, counting, 'bulkhead')
  // sled, pylon, laser-bar rolls: the vertical laser must not add one.
  assert.equal(draws, 3)
})

test('a vertical laser never follows another or a pylon', () => {
  const lo = () => 0
  for (const prev of ['laser-col', 'pylon']) {
    assert.notEqual(pickGateType(120, 120, lo, prev), 'laser-col', `prev=${prev}`)
  }
  for (const prev of [null, 'bulkhead', 'laser-bar', 'sled']) {
    assert.equal(pickGateType(120, 120, lo, prev), 'laser-col', `prev=${prev}`)
  }
})

test('vertical laser bands stay bounded and scatter off-centre', () => {
  const rand = createRng(1234)
  const offset = difficulty(LASER_COL_MIN_SCORE).offset
  for (let i = 0; i < 200; i++) {
    const { gapX, gapW } = layoutGate('laser-col', offset, rand)
    assert.equal(gapW, LASER_GAP)
    assert.ok(Math.abs(gapX) <= LASER_COL_MAX_X, `gapX ${gapX}`)
    assert.equal(hexOutside(gapX + gapW / 2, 0, TUNNEL_APOTHEM), false)
    assert.equal(hexOutside(gapX - gapW / 2, 0, TUNNEL_APOTHEM), false)
  }
  assert.equal(layoutGate('laser-col', 0, () => 0.9).gapX, 0)
  assert.notEqual(layoutGate('laser-col', offset, () => 0.99).gapX, 0)
})

test('opening shape for a vertical laser spans the conduit height, side edges only', () => {
  const shape = openingShape({ type: 'laser-col', gapX: -0.9, gapW: LASER_GAP }, {})
  assert.equal(shape.x, -0.9)
  assert.equal(shape.y, 0)
  assert.equal(shape.hw, LASER_GAP / 2)
  assert.ok(shape.hh >= TUNNEL_APOTHEM)
  assert.equal(shape.edges, OPENING_EDGES.columns)
})

test('createGateSlot allocates pooled mechanical details and configureGate positions them', async () => {
  const THREE = await import('three')
  const { createGateSlot, configureGate } = await import('./slot.js')
  const m = new THREE.MeshBasicMaterial()
  const materials = {
    plate: m,
    hatch: m,
    laserTop: m,
    laserBot: m,
    pylon: m,
    pylonEdge: m,
    metalHi: m,
    beak: m,
  }
  const slot = createGateSlot(materials)
  assert.equal(slot.pistons.length, 2, 'should have 2 hydraulic piston barrels')
  assert.equal(slot.pistonRods.length, 2, 'should have 2 chrome piston rods')
  assert.equal(slot.clamps.length, 4, 'should have 4 corner clamp dogs')
  assert.equal(slot.nozzles.length, 2, 'should have 2 laser emitter nozzles')
  assert.equal(slot.pylonBrackets.length, 2, 'should have 2 pylon wall brackets')

  // Bulkhead configuration activates pistons and clamps
  configureGate(slot, 'bulkhead', -10, 20, { hole: { x: 0.2, y: 0.4 } })
  assert.equal(slot.pistons[0].visible, true)
  assert.equal(slot.pistonRods[0].visible, true)
  assert.equal(slot.clamps[0].visible, true)
  assert.equal(slot.nozzles[0].visible, false)

  // Laser-bar configuration activates emitter nozzles and deactivates pistons
  configureGate(slot, 'laser-bar', -10, 20, { gapY: 0.5 })
  assert.equal(slot.pistons[0].visible, false)
  assert.equal(slot.nozzles[0].visible, true)
  assert.equal(slot.nozzles[1].visible, true)

  // Pylon configuration activates wall brackets
  configureGate(slot, 'pylon', -10, 20, { side: 'left', px: -1.5, edge: -0.2 })
  assert.equal(slot.nozzles[0].visible, false)
  assert.equal(slot.pylonBrackets[0].visible, true)
  assert.equal(slot.pylonBrackets[1].visible, true)
})

test('configureGate stands the laser slabs upright either side of a vertical band', async () => {
  const THREE = await import('three')
  const { createGateSlot, configureGate } = await import('./slot.js')
  const m = new THREE.MeshBasicMaterial()
  const slot = createGateSlot({
    plate: m,
    hatch: m,
    laserTop: m,
    laserBot: m,
    pylon: m,
    pylonEdge: m,
    metalHi: m,
    beak: m,
  })

  configureGate(slot, 'laser-col', -10, 20, { gapX: 0.8 })
  assert.equal(slot.gapX, 0.8)
  assert.equal(slot.gapW, LASER_GAP)
  const { laserBot: left, laserTop: right, frame } = slot
  assert.equal(left.visible, true)
  assert.equal(right.visible, true)
  assert.equal(left.rotation.z, -Math.PI / 2)
  // After the roll, scale.y is the slab's world width; its inner face is the gap edge.
  assert.ok(Math.abs(left.position.x + left.scale.y / 2 - (0.8 - LASER_GAP / 2)) < 1e-9)
  assert.ok(Math.abs(right.position.x - right.scale.y / 2 - (0.8 + LASER_GAP / 2)) < 1e-9)
  assert.equal(slot.nozzles[0].visible, true)
  assert.equal(frame.rotation.z, Math.PI / 2)

  // Reusing the slot for a horizontal laser or a bulkhead clears the roll.
  configureGate(slot, 'laser-bar', -10, 20, { gapY: 0.5 })
  assert.equal(slot.laserTop.rotation.z, 0)
  assert.equal(slot.laserBot.rotation.z, 0)
  assert.equal(frame.rotation.z, 0)
  configureGate(slot, 'laser-col', -10, 20, { gapX: 0 })
  configureGate(slot, 'bulkhead', -10, 20, { hole: { x: 0, y: 0 } })
  assert.equal(frame.rotation.z, 0)
  assert.equal(slot.laserTop.visible, false)
})

test('every hazard kind configures a pooled slot', async () => {
  const THREE = await import('three')
  const { createGateSlot, configureGate } = await import('./slot.js')
  const m = new THREE.MeshBasicMaterial()
  const slot = createGateSlot({
    plate: m,
    hatch: m,
    laserTop: m,
    laserBot: m,
    pylon: m,
    pylonEdge: m,
    metalHi: m,
    beak: m,
  })

  for (const type of GATE_TYPES) {
    configureGate(slot, type, -10, 20, layoutGate(type, 1, createRng(11)))
    assert.equal(slot.type, type, type)
    assert.equal(slot.active, true, type)
    assert.equal(slot.group.visible, true, type)
  }
})

test('configureGate updates bulkhead geometry in place without reallocating', async () => {
  const THREE = await import('three')
  const { createGateSlot, configureGate, updateSledX } = await import('./slot.js')
  const m = new THREE.MeshBasicMaterial()
  const slot = createGateSlot({
    plate: m,
    hatch: m,
    laserTop: m,
    laserBot: m,
    pylon: m,
    pylonEdge: m,
    metalHi: m,
    beak: m,
  })
  const initialGeo = slot.bulkhead.geometry
  const initialPosArray = initialGeo.getAttribute('position').array

  configureGate(slot, 'bulkhead', -24, 28, { hole: { x: 0.75, y: -0.45 } })
  assert.equal(slot.bulkhead.geometry, initialGeo)
  assert.equal(slot.bulkhead.geometry.getAttribute('position').array, initialPosArray)
  assert.equal(slot.bulkhead.matrixWorld.elements[14], -24)
  assert.equal(slot.rims[0].matrixWorld.elements[12], 0.75)

  configureGate(slot, 'sled', -36, 28, layoutGate('sled', 1.2, createRng(7)))
  assert.equal(slot.bulkhead.geometry, initialGeo)
  slot.hole.x = 0.9
  updateSledX(slot)
  assert.equal(slot.rims[0].matrixWorld.elements[12], 0.9)
})

/** A slot dressed with templates baked by the real prepareGateTemplate from boxes the shipped models' sizes. */
async function heroSlot({ heroes = true } = {}) {
  const THREE = await import('three')
  const slotApi = await import('./slot.js')
  const { prepareGateTemplate } = await import('./hero.js')
  const m = new THREE.MeshBasicMaterial()
  const slot = slotApi.createGateSlot({
    plate: m,
    hatch: m,
    laserTop: m,
    laserBot: m,
    pylon: m,
    pylonEdge: m,
    metalHi: m,
    beak: m,
  })
  const template = (kind, x, y, z) => boxTemplate(THREE, prepareGateTemplate, kind, x, y, z)
  if (heroes) {
    for (const kind of Object.keys(HERO_BOX))
      slotApi.installGateHero(slot, kind, template(kind, ...HERO_BOX[kind]))
  }
  return { THREE, slot, template, ...slotApi }
}

/** Box stand-ins the shipped models' sizes, before prepareGateTemplate turns and bakes them. */
const HERO_BOX = { bulkhead: [1.98, 1.69, 0.4], laser: [0.51, 0.32, 1.98], pylon: [0.37, 1.99, 0.9] }

function boxTemplate(THREE, prepareGateTemplate, kind, x, y, z) {
  const scene = new THREE.Group()
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(x, y, z), material))
  return prepareGateTemplate({ scene }, kind)
}

/** A real gate pool with no heroes yet, and `stream()` to land all three as a finished download would. */
async function heroPool() {
  const THREE = await import('three')
  const { createGates } = await import('./index.js')
  const { prepareGateTemplate } = await import('./hero.js')
  const m = new THREE.MeshBasicMaterial()
  const gates = createGates(new THREE.Scene(), new Proxy({}, { get: () => m }), { loadHeroes: false })
  const template = (kind, x, y, z) => boxTemplate(THREE, prepareGateTemplate, kind, x, y, z)
  const stream = () => {
    for (const kind of Object.keys(HERO_BOX)) gates.installHero(kind, template(kind, ...HERO_BOX[kind]))
  }
  return { THREE, gates, template, stream }
}

/** Everything about a gate the rules, the collider and the pass effects read. */
function gameplayState(gate) {
  return {
    active: gate.active,
    scored: gate.scored,
    type: gate.type,
    z: gate.z,
    gap: gate.gap,
    depth: gate.depth,
    hit: gate.hit,
    ringT: gate.ringT,
    ringVisible: gate.ring.visible,
    ringZ: gate.ring.matrixWorld.elements[14],
    hole: { ...gate.hole },
    gapY: gate.gapY,
    gapH: gate.gapH,
    gapX: gate.gapX,
    gapW: gate.gapW,
    side: gate.side,
    edge: gate.edge,
    sled: gate.sled && { ...gate.sled },
  }
}

const visibleHeroes = (gate) =>
  [gate.heroBulkhead, gate.heroPylon, gate.heroLaserA, gate.heroLaserB].filter((hero) => hero?.visible)

const near = (a, b) => Math.abs(a - b) < 1e-9

test('installed heroes dress each gate without covering its opening', async () => {
  const { slot, configureGate, updateSledX } = await heroSlot()

  // Bulkhead: hero replaces rims/clamps/pistons, plate keeps the exact hole,
  // and the hero sits on the hatch centre at the size it was baked to.
  configureGate(slot, 'bulkhead', -10, 20, { hole: { x: 0.2, y: 0.4 } })
  assert.equal(slot.heroBulkhead.visible, true)
  assert.equal(slot.bulkhead.visible, true)
  assert.equal(slot.rims[0].visible, false)
  assert.equal(slot.clamps[0].visible, false)
  assert.deepEqual(slot.heroBulkhead.position.toArray().slice(0, 2), [0.2, 0.4])

  // Laser bar: hero rails dress the gap edge, slabs still fill to the walls.
  configureGate(slot, 'laser-bar', -10, 20, { gapY: 0.5 })
  assert.equal(slot.heroLaserA.visible, true)
  assert.equal(slot.heroLaserB.visible, true)
  assert.equal(slot.laserTop.visible, true)
  assert.equal(slot.nozzles[0].visible, false)
  const rail = slot.heroTemplates.laser.size
  assert.ok(near(slot.heroLaserA.position.y - rail.y * 0.5, 0.5 + LASER_GAP * 0.5))
  assert.ok(near(slot.heroLaserB.position.y + rail.y * 0.5, 0.5 - LASER_GAP * 0.5))

  // Pylon: hero stands proud of the slab, gap-side edge on the collider edge.
  configureGate(slot, 'pylon', -10, 20, { side: 'left', px: -2.2, edge: 0.05 })
  assert.equal(slot.heroPylon.visible, true)
  assert.equal(slot.pylon.visible, true)
  assert.ok(near(slot.heroPylon.position.x + slot.heroTemplates.pylon.size.x * 0.5, 0.05))
  assert.equal(slot.heroTemplates.pylon.size.y, slot.pylon.scale.y, 'the hero is as tall as the slab')

  // Sled: the hero rides the moving hatch.
  configureGate(slot, 'sled', -10, 20, layoutGate('sled', 1.2, createRng(7)))
  assert.equal(slot.heroBulkhead.visible, true)
  slot.hole.x = 0.9
  updateSledX(slot)
  assert.equal(slot.heroBulkhead.matrixWorld.elements[12], 0.9)
})

test('heroes are placed at their baked size so the bend shaders light them true', async () => {
  const { slot, configureGate } = await heroSlot()
  const layouts = {
    bulkhead: { hole: { x: 0.2, y: 0.4 } },
    sled: layoutGate('sled', 1.2, createRng(7)),
    pylon: { side: 'right', px: 2.2, edge: -0.05 },
    'laser-bar': { gapY: 0.5 },
    'laser-col': { gapX: 0.5 },
  }
  for (const type of GATE_TYPES) {
    configureGate(slot, type, -10, 20, layouts[type])
    for (const hero of [slot.heroBulkhead, slot.heroPylon, slot.heroLaserA, slot.heroLaserB]) {
      if (!hero.visible) continue
      const { x, y, z } = hero.scale
      assert.equal(y, 1, type)
      assert.equal(z, 1, type)
      // Only a rail's length is stretched, by under 8%: at most 4.1 degrees of normal skew.
      assert.ok(Math.abs(x - 1) < (type.startsWith('laser') ? 0.08 : 1e-12), `${type} scale.x ${x}`)
    }
  }
})

test('hero rails span the conduit the way their slabs do: vertex to vertex, or flat to flat upright', async () => {
  const { slot, configureGate } = await heroSlot()
  const rail = slot.heroTemplates.laser.size
  configureGate(slot, 'laser-bar', -10, 20, { gapY: 0 })
  assert.ok(near(slot.heroLaserA.scale.x * rail.x, (TUNNEL_APOTHEM / Math.cos(Math.PI / 6)) * 2))
  assert.ok(near(slot.heroLaserB.scale.x * rail.x, (TUNNEL_APOTHEM / Math.cos(Math.PI / 6)) * 2))

  configureGate(slot, 'laser-col', -10, 20, { gapX: 0.5 })
  for (const hero of [slot.heroLaserA, slot.heroLaserB]) {
    assert.equal(hero.visible, true)
    // Rolled upright, the rail's length is the column's height: no more than the conduit's.
    assert.ok(near(hero.scale.x * rail.x, TUNNEL_APOTHEM * 2))
    assert.ok(near(Math.abs(hero.matrixWorld.elements[1]), hero.scale.x))
  }
  assert.ok(near(slot.heroLaserA.position.x + rail.y * 0.5, 0.5 - LASER_GAP * 0.5))
  assert.ok(near(slot.heroLaserB.position.x - rail.y * 0.5, 0.5 + LASER_GAP * 0.5))
})

test('a right-hand pylon hero is turned, not mirrored, to put its edge bus on the gap', async () => {
  const { THREE, slot, configureGate } = await heroSlot()
  const half = slot.heroTemplates.pylon.size.x * 0.5
  const busSide = new THREE.Vector3()
  const facing = (hero) => busSide.set(1, 0, 0).transformDirection(hero.matrixWorld).x

  configureGate(slot, 'pylon', -10, 20, { side: 'left', px: -2.2, edge: 0.05 })
  // The template's bus edge is its +X; a left-hand pylon's gap is to its right.
  assert.ok(near(facing(slot.heroPylon), 1))
  assert.ok(near(slot.heroPylon.position.x + half, 0.05))

  configureGate(slot, 'pylon', -10, 20, { side: 'right', px: 2.2, edge: -0.05 })
  assert.ok(near(facing(slot.heroPylon), -1))
  assert.ok(near(slot.heroPylon.position.x - half, -0.05), 'gap-side edge on the collider edge')
  // A negative scale would flip the winding and a single-sided hero would draw inside out.
  assert.ok(slot.heroPylon.matrixWorld.determinant() > 0)
  assert.deepEqual(slot.heroPylon.scale.toArray(), [1, 1, 1])

  // The pooled mesh turns back for the next left-hand pylon.
  configureGate(slot, 'pylon', -10, 20, { side: 'left', px: -2.2, edge: 0.05 })
  assert.ok(near(facing(slot.heroPylon), 1))
})

test('the frame sits ahead of the drawn face: the hero where one is placed, else the plate', async () => {
  const layouts = {
    bulkhead: { hole: { x: 0.2, y: 0.4 } },
    sled: layoutGate('sled', 1.2, createRng(7)),
    pylon: { side: 'left', px: -2.2, edge: 0.05 },
    'laser-bar': { gapY: 0.5 },
    'laser-col': { gapX: 0.5 },
  }
  const bare = await heroSlot({ heroes: false })
  const { slot, configureGate } = await heroSlot()
  for (const type of GATE_TYPES) {
    // Without a hero nothing moves: the face is the collider's and the frame is where it always was.
    bare.configureGate(bare.slot, type, -10, 20, layouts[type])
    assert.equal(bare.slot.faceZ, bare.slot.depth * 0.5, type)
    assert.equal(bare.slot.frame.position.z, bare.slot.depth * 0.5 + 0.05, type)
    assert.equal(bare.slot.frame.matrixWorld.elements[14], bare.slot.depth * 0.5 + 0.05 - 10, type)

    configureGate(slot, type, -10, 20, layouts[type])
    const heroes = [slot.heroBulkhead, slot.heroPylon, slot.heroLaserA, slot.heroLaserB].filter(
      (h) => h.visible,
    )
    assert.ok(heroes.length > 0, type)
    for (const hero of heroes) {
      hero.geometry.computeBoundingBox()
      const front = hero.position.z + hero.geometry.boundingBox.max.z
      assert.ok(slot.faceZ >= front - 1e-6, `${type} face ${slot.faceZ} behind its hero ${front}`)
      assert.ok(slot.faceZ <= front + 1e-6, `${type} face ${slot.faceZ} floats off its hero ${front}`)
    }
    assert.ok(slot.faceZ > slot.depth * 0.5, type)
    assert.equal(slot.frame.position.z, slot.faceZ + 0.05, type)
  }

  // A pooled slot recycled into a gate with no hero part drops back to the plate face.
  slot.heroLaserA = null
  configureGate(slot, 'laser-bar', -10, 20, layouts['laser-bar'])
  assert.equal(slot.faceZ, slot.depth * 0.5)
})

test('a hero that finishes streaming mid-run leaves a threaded gate threaded', async () => {
  for (const type of GATE_TYPES) {
    const { gates, stream } = await heroPool()
    const spawned = []
    gates.ensureAhead(0, difficulty(4), spawned, { typeFor: () => type, horizon: -200 })
    // The third gate is the first with a real offset (a sled with a swing).
    const gate = spawned[2]
    gates.scroll(3 - gate.z, 1 / 60)
    const passed = []
    gates.collectPassed(passed)
    assert.ok(passed.includes(gate), type)
    gates.celebrate(gate, 0.3, -0.2)
    gates.scroll(0.2, 1 / 60)
    assert.ok(gate.ringT > 0 && gate.hit > 0 && gate.hit < 1, type)
    const before = spawned.map(gameplayState)

    stream()

    assert.deepEqual(spawned.map(gameplayState), before, `${type}: gameplay state changed`)
    assert.equal(gates.collectPassed(passed), 0, `${type}: a gate already threaded was scored again`)
    for (const live of spawned.filter((g) => g.active)) {
      assert.ok(visibleHeroes(live).length > 0, `${type}: live gate left undressed`)
    }
  }
})

test('a hero landing during a hold dresses a sled where its hatch stands, with no scroll', async () => {
  const { slot, template, configureGate, installGateHero, updateSledX } = await heroSlot({ heroes: false })
  configureGate(slot, 'sled', -18, 28, layoutGate('sled', 1.2, createRng(7)))
  const { baseX, amp } = slot.sled
  assert.ok(amp > 0.5)
  slot.sled.phase = 1.1
  slot.hole.x = baseX + amp * Math.sin(1.1)
  updateSledX(slot)
  const hx = slot.hole.x
  assert.ok(Math.abs(hx - baseX) > 0.4, 'the hatch is well off the centre of its swing')
  const before = gameplayState(slot)

  // Paused, tap-wait or death card: nothing scrolls until the hold ends.
  installGateHero(slot, 'bulkhead', template('bulkhead', ...HERO_BOX.bulkhead))

  assert.deepEqual(gameplayState(slot), before)
  const hero = slot.heroBulkhead
  assert.equal(hero.visible, true)
  assert.equal(hero.matrixWorld.elements[12], hx)
  assert.equal(hero.matrixWorld.elements[13], slot.hole.y)
  assert.ok(near(hero.matrixWorld.elements[14], hero.position.z - 18))
  const reach = HOLE_W * 0.5 + amp + 0.2
  assert.ok(near(slot.shutters[0].matrixWorld.elements[12], hx - reach))
  assert.ok(near(slot.shutters[1].matrixWorld.elements[12], hx + reach))
  assert.equal(slot.shutters[0].visible, true)
  assert.equal(slot.frame.matrixWorld.elements[12], hx)
  // The parts the hero replaces go; the plate and its slot stay.
  for (const part of [...slot.rims, ...slot.clamps, ...slot.pistons, ...slot.pistonRods]) {
    assert.equal(part.visible, false)
    assert.equal(slot.activeParts.includes(part), false)
  }
  assert.equal(slot.bulkhead.visible, true)
  // The frame comes forward with the hero, as a spawn would have seated it.
  hero.geometry.computeBoundingBox()
  assert.ok(Math.abs(slot.faceZ - (hero.position.z + hero.geometry.boundingBox.max.z)) < 1e-6)
  assert.ok(slot.faceZ > slot.depth * 0.5)
  assert.equal(slot.frame.position.z, slot.faceZ + 0.05)
  assert.ok(near(slot.frame.matrixWorld.elements[14], slot.faceZ + 0.05 - 18))
})

test('a late hero dresses every gate type as a spawn with the hero would have', async () => {
  const layouts = {
    bulkhead: { hole: { x: 0.2, y: 0.4 } },
    sled: layoutGate('sled', 1.2, createRng(7)),
    pylon: { side: 'right', px: 2.2, edge: -0.05 },
    'laser-bar': { gapY: 0.5 },
    'laser-col': { gapX: 0.5 },
  }
  const { GATE_HERO_KIND } = await import('./hero.js')
  const drawn = (slot) =>
    slot.parts
      .concat([slot.heroBulkhead, slot.heroPylon, slot.heroLaserA, slot.heroLaserB])
      .map((part) => (part?.visible ? Array.from(part.matrixWorld.elements) : null))
  for (const type of GATE_TYPES) {
    const spawnedWith = await heroSlot()
    spawnedWith.configureGate(spawnedWith.slot, type, -10, 20, layouts[type])

    const late = await heroSlot({ heroes: false })
    late.configureGate(late.slot, type, -10, 20, layouts[type])
    const kind = GATE_HERO_KIND[type]
    late.installGateHero(late.slot, kind, late.template(kind, ...HERO_BOX[kind]))

    assert.deepEqual(drawn(late.slot), drawn(spawnedWith.slot), type)
    assert.equal(late.slot.faceZ, spawnedWith.slot.faceZ, type)
    assert.equal(new Set(late.slot.activeParts).size, late.slot.activeParts.length, type)
  }
})

test('a challenge course is cleared once per gate when heroes land between gates', async () => {
  const { gates, stream } = await heroPool()
  const course = ['bulkhead', 'laser-bar', 'sled', 'pylon', 'laser-col'].map((type) => ({
    type,
    offset: 1,
    spacing: 9,
    layout: layoutGate(type, 1, createRng(3)),
  }))
  const target = course.length
  const spawned = []
  const fresh = []
  const passed = []
  let cleared = 0
  let streamed = false
  for (let frame = 0; frame < 2000 && cleared < target; frame++) {
    gates.ensureAhead(0, difficulty(0), fresh, { course })
    spawned.push(...fresh)
    gates.scroll(0.25, 1 / 60)
    cleared += gates.collectPassed(passed)
    const behind = spawned.filter((gate) => gate.z >= 0).length
    assert.equal(cleared, behind, `frame ${frame}: ${cleared} clears for ${behind} gates behind the bird`)
    // Two gates threaded and still live behind the bird, three to go.
    if (!streamed && cleared === 2) {
      assert.ok(spawned[0].active && spawned[1].active)
      stream()
      streamed = true
    }
  }
  assert.equal(streamed, true)
  assert.equal(spawned.length, target)
  assert.equal(cleared, target)
  assert.ok(spawned[target - 1].z >= 0, 'the target is reached at the last gate, not before it')
})

test("a sled's frame outline rides the hatch, with or without a hero", async () => {
  for (const heroes of [false, true]) {
    const { slot, configureGate, updateSledX } = await heroSlot({ heroes })
    configureGate(slot, 'sled', -12, 28, layoutGate('sled', 1.2, createRng(7)))
    assert.equal(slot.frame.matrixWorld.elements[12], slot.hole.x)
    const z = slot.frame.matrixWorld.elements[14]
    slot.hole.x = slot.sled.baseX + 0.9
    updateSledX(slot)
    assert.equal(slot.frame.position.x, slot.hole.x)
    assert.equal(slot.frame.matrix.elements[12], slot.hole.x)
    assert.equal(slot.frame.matrixWorld.elements[12], slot.hole.x)
    assert.equal(slot.frame.matrixWorld.elements[14], z)
  }

  // Through the pool: the outline follows the swing frame by frame.
  const { gates } = await heroPool()
  const spawned = []
  gates.ensureAhead(0, difficulty(4), spawned, { typeFor: () => 'sled', horizon: -200 })
  const sled = spawned[2]
  let travel = 0
  for (let i = 0; i < 30; i++) {
    const from = sled.hole.x
    gates.scroll(0.1, 1 / 30)
    travel += Math.abs(sled.hole.x - from)
    assert.equal(sled.frame.matrixWorld.elements[12], sled.hole.x)
  }
  assert.ok(travel > 0.2, 'the hatch swung')
})

test('a sled spawned with its hatch off the swing centre is outlined at the hatch', async () => {
  for (const heroes of [false, true]) {
    const { slot, configureGate } = await heroSlot({ heroes })
    const layout = layoutGate('sled', 1.2, createRng(7))
    // layoutGate starts every hatch on its swing centre; a spawn need not.
    layout.hole.x = layout.sled.baseX + 0.6
    configureGate(slot, 'sled', -12, 28, layout)
    assert.equal(slot.frame.position.x, layout.hole.x)
    assert.equal(slot.frame.matrix.elements[12], layout.hole.x)
    assert.equal(slot.frame.matrixWorld.elements[12], layout.hole.x)
    assert.ok(
      near(
        slot.shutters[0].matrixWorld.elements[12] + slot.shutters[0].scale.x * 0.5,
        layout.hole.x - HOLE_W * 0.5,
      ),
    )
  }
})

test('a late hero, and a shallower one replacing it, re-seat the frame in both of its matrices', async () => {
  const { slot, template, configureGate, installGateHero } = await heroSlot({ heroes: false })
  configureGate(slot, 'pylon', -10, 20, { side: 'left', px: -2.2, edge: 0.05 })
  const plateFace = slot.depth * 0.5
  const seated = (faceZ) => {
    assert.ok(near(slot.faceZ, faceZ), `face ${slot.faceZ}, expected ${faceZ}`)
    assert.equal(slot.frame.position.z, slot.faceZ + 0.05)
    // A forced scene.updateMatrixWorld(true) rebuilds from the local matrix, so it has to agree.
    assert.equal(slot.frame.matrix.elements[14], slot.faceZ + 0.05)
    assert.ok(near(slot.frame.matrixWorld.elements[14], slot.faceZ + 0.05 - 10))
  }
  seated(plateFace)

  const first = template('pylon', ...HERO_BOX.pylon)
  installGateHero(slot, 'pylon', first)
  const deepFace = slot.heroPylon.position.z + first.size.z * 0.5
  assert.ok(deepFace > plateFace)
  seated(deepFace)

  // Half as deep, still ahead of the slab: the frame comes back to it, not left at the old hero's face.
  const second = template('pylon', ...HERO_BOX.pylon)
  second.geometry.scale(1, 1, 0.5)
  second.size.z *= 0.5
  installGateHero(slot, 'pylon', second)
  const shallowFace = slot.heroPylon.position.z + second.size.z * 0.5
  assert.ok(shallowFace > plateFace && shallowFace < deepFace)
  seated(shallowFace)
})

test('the pool asks wantHeroes when the deferred fetch comes due, and a no fetches nothing', async (t) => {
  const THREE = await import('three')
  const { createGates } = await import('./index.js')
  const m = new THREE.MeshBasicMaterial()
  const materials = new Proxy({}, { get: () => m })
  const tasks = []
  const had = Object.getOwnPropertyDescriptor(globalThis, 'requestIdleCallback')
  globalThis.requestIdleCallback = (task) => tasks.push(task)
  t.after(() => {
    if (had) Object.defineProperty(globalThis, 'requestIdleCallback', had)
    else delete globalThis.requestIdleCallback
  })

  createGates(new THREE.Scene(), materials, {
    loadHeroes: false,
    wantHeroes: () => assert.fail('never asked'),
  })
  assert.equal(tasks.length, 0, 'loadHeroes: false schedules nothing')

  let asked = 0
  const gates = createGates(new THREE.Scene(), materials, {
    loadHeroes: true,
    // The lowest quality rung: read when the fetch would start, and it says no.
    wantHeroes: () => {
      asked += 1
      return false
    },
  })
  assert.equal(tasks.length, 1)
  assert.equal(asked, 0, 'not asked while the pool is being built')
  tasks[0]()
  assert.equal(asked, 1)
  assert.deepEqual(gates.slots[0].heroTemplates, { bulkhead: null, laser: null, pylon: null })
})

test('a template the placement code cannot use is refused and the procedural gate stays', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const { THREE, slot, template, configureGate, installGateHero } = await heroSlot({ heroes: false })
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const material = new THREE.MeshBasicMaterial()
  const unusable = [
    ['bulkhead', { geometry, material }],
    ['bulkhead', { geometry, material, size: new THREE.Vector3(2, 0, 1) }],
    ['laser', { geometry, material, size: new THREE.Vector3(2, NaN, 1) }],
    ['pylon', { geometry, size: new THREE.Vector3(1, 1, 1) }],
    ['pylon', null],
    ['hatch', template('bulkhead', ...HERO_BOX.bulkhead)],
  ]
  for (const [kind, bad] of unusable) {
    const warned = warn.mock.callCount()
    assert.equal(installGateHero(slot, kind, bad), false)
    assert.equal(warn.mock.callCount(), warned + 1)
    assert.match(warn.mock.calls.at(-1).arguments[0], new RegExp(`gate hero '${kind}' not installed`))
  }
  assert.deepEqual(slot.heroTemplates, { bulkhead: null, laser: null, pylon: null })
  assert.deepEqual(visibleHeroes(slot), [])
  for (const type of GATE_TYPES) {
    configureGate(slot, type, -10, 20, layoutGate(type, 1, createRng(11)))
  }
  configureGate(slot, 'bulkhead', -10, 20, { hole: { x: 0, y: 0 } })
  assert.equal(slot.rims[0].visible, true)

  // The pool says it once, not once per slot, and keeps spawning.
  const { gates } = await heroPool()
  const before = warn.mock.callCount()
  assert.equal(gates.installHero('bulkhead', { geometry, material }), false)
  assert.equal(warn.mock.callCount(), before + 1)
  gates.ensureAhead(0, difficulty(0), [])
  assert.equal(gates.slots.filter((g) => g.active).length > 0, true)
})

test('a second template for a kind replaces the first in the pooled meshes', async () => {
  const { slot, template, configureGate, installGateHero } = await heroSlot()
  configureGate(slot, 'laser-bar', -10, 20, { gapY: 0.5 })
  const meshes = [slot.heroLaserA, slot.heroLaserB]
  const children = slot.group.children.length
  const next = template('laser', 0.51, 0.32, 1.98)
  // A taller rail than the first: placement has to follow the new size, not the old mesh.
  next.geometry.scale(1, 2, 1)
  next.size.y *= 2

  assert.equal(installGateHero(slot, 'laser', next), true)

  assert.deepEqual([slot.heroLaserA, slot.heroLaserB], meshes, 'the pooled meshes are reused')
  assert.equal(slot.group.children.length, children)
  for (const hero of meshes) {
    assert.equal(hero.geometry, next.geometry)
    assert.equal(hero.material, next.material)
    assert.equal(hero.visible, true)
    assert.equal(slot.activeParts.filter((part) => part === hero).length, 1)
  }
  assert.ok(near(slot.heroLaserA.position.y - next.size.y * 0.5, 0.5 + LASER_GAP * 0.5))
  assert.ok(near(slot.heroLaserA.matrixWorld.elements[13], slot.heroLaserA.position.y))

  // The pool owns its templates: the one it drops is released, the new one is not.
  const { gates, template: make } = await heroPool()
  const first = make('pylon', ...HERO_BOX.pylon)
  const second = make('pylon', ...HERO_BOX.pylon)
  const disposed = []
  for (const [name, t] of [
    ['first', first],
    ['second', second],
  ]) {
    t.geometry.addEventListener('dispose', () => disposed.push(`${name} geometry`))
    t.material.addEventListener('dispose', () => disposed.push(`${name} material`))
  }
  gates.installHero('pylon', first)
  gates.installHero('pylon', first)
  assert.deepEqual(disposed, [], 'installing the same template again releases nothing')
  gates.installHero('pylon', second)
  assert.deepEqual(disposed, ['first geometry', 'first material'])
  for (const gate of gates.slots) assert.equal(gate.heroPylon.geometry, second.geometry)
})

test('bulkhead side-wall UVs keep the ExtrudeGeometry V direction', () => {
  const geo = createBulkheadGeometry(0, 0)
  const uv = geo.getAttribute('uv').array
  const vAt = (vertex) => uv[vertex * 2 + 1]

  // Outer walls start at vertex 60; hole walls start at vertex 96.
  assert.equal(vAt(60), 1)
  assert.ok(Math.abs(vAt(62) - (1 - PLATE_DEPTH)) < 1e-6)
  assert.equal(vAt(96), 1)
  assert.ok(Math.abs(vAt(98) - (1 - PLATE_DEPTH)) < 1e-6)
})
