import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { TUNNEL_APOTHEM, TUNNEL_VERTEX_RADIUS } from '../../config/world.js'
import { PLATE_DEPTH } from './geometry.js'
import { HOLE_H, HOLE_W } from './kinds.js'
import {
  BULKHEAD_OPENING,
  GATE_HERO_FILES,
  GATE_HERO_KIND,
  LASER_BAR_SPAN,
  LASER_COL_SPAN,
  loadGateHeroes,
  prepareGateTemplate,
} from './hero.js'

function texturedMaterial(options = {}) {
  return new THREE.MeshStandardMaterial({ map: new THREE.Texture(), side: THREE.DoubleSide, ...options })
}

function fakeGltf(w = 2, h = 1, d = 0.4, material = texturedMaterial()) {
  const geometry = new THREE.BoxGeometry(w, h, d)
  geometry.translate(0.5, 0.25, 0)
  const mesh = new THREE.Mesh(geometry, material)
  const scene = new THREE.Group()
  scene.add(mesh)
  return { scene }
}

/** The geometry of a shipped GLB, read straight from the file (no texture decode in node). */
function shippedGltf(kind) {
  const file = readFileSync(new URL(`../../../public/models/${GATE_HERO_FILES[kind]}`, import.meta.url))
  const jsonLength = file.readUInt32LE(12)
  const json = JSON.parse(file.toString('utf8', 20, 20 + jsonLength))
  const bin = file.subarray(20 + jsonLength + 8)
  const read = (index) => {
    const accessor = json.accessors[index]
    const view = json.bufferViews[accessor.bufferView]
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type]
    const Type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[accessor.componentType]
    const start = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    const array = new Type(bin.buffer.slice(start, start + accessor.count * width * Type.BYTES_PER_ELEMENT))
    return new THREE.BufferAttribute(array, width)
  }
  assert.equal(json.meshes.length, 1)
  assert.equal(json.meshes[0].primitives.length, 1)
  const primitive = json.meshes[0].primitives[0]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', read(primitive.attributes.POSITION))
  geometry.setAttribute('normal', read(primitive.attributes.NORMAL))
  geometry.setIndex(read(primitive.indices))
  const scene = new THREE.Group()
  scene.add(new THREE.Mesh(geometry, texturedMaterial()))
  return { scene }
}

/** How many triangles of `geometry`, projected on XY, overlap the open rectangle |x| < hw, |y| < hh. */
function trianglesInside(geometry, hw, hh) {
  const position = geometry.getAttribute('position')
  const index = geometry.index
  const p = [
    [0, 0],
    [0, 0],
    [0, 0],
  ]
  let count = 0
  for (let t = 0; t < index.count; t += 3) {
    for (let k = 0; k < 3; k++) {
      p[k][0] = position.getX(index.getX(t + k))
      p[k][1] = position.getY(index.getX(t + k))
    }
    if (Math.min(p[0][0], p[1][0], p[2][0]) >= hw || Math.max(p[0][0], p[1][0], p[2][0]) <= -hw) continue
    if (Math.min(p[0][1], p[1][1], p[2][1]) >= hh || Math.max(p[0][1], p[1][1], p[2][1]) <= -hh) continue
    // Separating axis: the rectangle lies wholly outside one of the triangle's edges.
    let apart = false
    for (let e = 0; e < 3 && !apart; e++) {
      const a = p[e]
      const b = p[(e + 1) % 3]
      const o = p[(e + 2) % 3]
      let nx = a[1] - b[1]
      let ny = b[0] - a[0]
      const inward = nx * (o[0] - a[0]) + ny * (o[1] - a[1])
      if (inward === 0) continue
      if (inward > 0) {
        nx = -nx
        ny = -ny
      }
      apart = -(nx * a[0] + ny * a[1]) - (Math.abs(nx) * hw + Math.abs(ny) * hh) >= 0
    }
    if (!apart) count++
  }
  return count
}

function rounded(vector) {
  return vector.toArray().map((v) => Math.round(v * 1000) / 1000)
}

test('every gate type maps to a hero kind', () => {
  assert.deepEqual(GATE_HERO_KIND, {
    bulkhead: 'bulkhead',
    sled: 'bulkhead',
    'laser-bar': 'laser',
    'laser-col': 'laser',
    pylon: 'pylon',
  })
})

test('prepareGateTemplate bakes each kind to its world size, centred on the origin', () => {
  const laser = prepareGateTemplate(fakeGltf(0.4, 0.3, 2), 'laser')
  const pylon = prepareGateTemplate(fakeGltf(0.37, 1.99, 0.9), 'pylon')
  assert.deepEqual(rounded(pylon.size), [3.4, 8.2, 0.5])
  assert.deepEqual(rounded(laser.size).slice(1), [0.55, 0.6])
  for (const template of [laser, pylon]) {
    const box = template.geometry.boundingBox
    assert.deepEqual(rounded(box.getSize(new THREE.Vector3())), rounded(template.size))
    assert.deepEqual(
      rounded(box.getCenter(new THREE.Vector3())).map((v) => Math.abs(v)),
      [0, 0, 0],
    )
  }
})

test('the laser rail is baked between the two spans it is stretched to', () => {
  const { size } = prepareGateTemplate(fakeGltf(0.4, 0.3, 2), 'laser')
  assert.equal(LASER_BAR_SPAN, TUNNEL_VERTEX_RADIUS * 2)
  assert.equal(LASER_COL_SPAN, TUNNEL_APOTHEM * 2)
  // Equal stretch either way, and small: the placement scale is what skews normals.
  assert.ok(Math.abs(LASER_BAR_SPAN / size.x - size.x / LASER_COL_SPAN) < 1e-9)
  assert.ok(LASER_BAR_SPAN / size.x < 1.08)
})

test('baked normals stay perpendicular to the stretched surface', () => {
  const scene = new THREE.Group()
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 32), texturedMaterial()))
  const { geometry } = prepareGateTemplate({ scene }, 'pylon')
  const normal = geometry.getAttribute('normal')
  const position = geometry.getAttribute('position')
  const n = new THREE.Vector3()
  const expected = new THREE.Vector3()
  // The baked sphere is an ellipsoid with these semi-axes; its normal is the gradient.
  const semi = new THREE.Vector3(3.4, 8.2, 0.5).multiplyScalar(0.5)
  let worst = 0
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(normal, i)
    expected.fromBufferAttribute(position, i).divide(semi).divide(semi).normalize()
    worst = Math.max(worst, n.angleTo(expected))
  }
  assert.ok(
    worst < THREE.MathUtils.degToRad(0.5),
    `worst normal error ${THREE.MathUtils.radToDeg(worst)} degrees`,
  )
})

test('prepareGateTemplate takes the geometry out of its node transform', () => {
  const plain = prepareGateTemplate(fakeGltf(0.37, 1.99, 0.9), 'bulkhead')
  const gltf = fakeGltf(37, 199, 90)
  const mesh = gltf.scene.children[0]
  // A re-export with a centimetre-scaled node under a Z-up root.
  mesh.scale.setScalar(0.01)
  const root = new THREE.Group()
  root.rotation.x = -Math.PI / 2
  root.add(mesh)
  gltf.scene.add(root)
  const nested = prepareGateTemplate(gltf, 'bulkhead')
  // Width and depth are baked to fixed sizes; the height keeps the model's proportion.
  const turned = prepareGateTemplate(fakeGltf(0.37, 0.9, 1.99), 'bulkhead')
  assert.deepEqual(rounded(nested.size), rounded(turned.size))
  assert.notDeepEqual(rounded(nested.size), rounded(plain.size))
})

test('prepareGateTemplate draws the shell single-sided, self-lit from its texture', () => {
  const gltf = fakeGltf()
  const source = gltf.scene.children[0].material
  const { material } = prepareGateTemplate(gltf, 'bulkhead')
  assert.equal(material.side, THREE.FrontSide)
  assert.equal(material.emissiveMap, source.map)
  assert.equal(source.side, THREE.DoubleSide, 'the loaded material is left alone')
  assert.equal(typeof material.onBeforeCompile, 'function')
  assert.match(material.customProgramCacheKey(), /^bend\|/)
})

test('prepareGateTemplate keeps the procedural gate for a file it cannot place faithfully', (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const rejected = (gltf, kind = 'pylon') => {
    const before = warn.mock.callCount()
    assert.equal(prepareGateTemplate(gltf, kind), null)
    assert.equal(warn.mock.callCount(), before + 1, 'says why')
  }
  rejected({ scene: new THREE.Group() })
  // A texture the browser refused resolves as a null map.
  rejected(fakeGltf(2, 1, 0.4, new THREE.MeshStandardMaterial({ color: 0xe7e7e7 })))
  // KHR_materials_unlit loads as MeshBasicMaterial.
  rejected(fakeGltf(2, 1, 0.4, new THREE.MeshBasicMaterial({ map: new THREE.Texture() })))
  rejected(fakeGltf(2, 1, 0.4, [texturedMaterial(), texturedMaterial()]))
  // GLTFLoader turns a two-primitive mesh into two sibling meshes.
  const twoPrimitives = fakeGltf()
  twoPrimitives.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), texturedMaterial()))
  rejected(twoPrimitives)
  const mirrored = fakeGltf()
  mirrored.scene.children[0].scale.x = -1
  rejected(mirrored)
  rejected(fakeGltf(2, 1, 0), 'bulkhead')
  rejected(fakeGltf(), 'turnstile')
})

test('the shipped bulkhead hero draws nothing inside the collider hole', () => {
  const template = prepareGateTemplate(shippedGltf('bulkhead'), 'bulkhead')
  assert.ok(template)
  const hw = HOLE_W * 0.5
  const hh = HOLE_H * 0.5
  assert.equal(trianglesInside(template.geometry, hw, hh), 0)
  // Tight as well as clear: a regenerated model with a different hatch must fail here.
  assert.ok(trianglesInside(template.geometry, hw * 1.01, hh * 1.01) > 0)
  assert.ok(Math.abs(template.size.z - (PLATE_DEPTH + 0.24)) < 1e-6)
  // The opening is the model's centre-line hatch pulled in past its chamfers, no more.
  const lineHw = 0.3835
  const lineHh = 0.4753
  assert.ok(BULKHEAD_OPENING.hw / lineHw > 0.93 && BULKHEAD_OPENING.hw < lineHw)
  assert.ok(BULKHEAD_OPENING.hh / lineHh > 0.93 && BULKHEAD_OPENING.hh < lineHh)
})

test('the shipped pylon hero shows a broad face with its edge bus on +X', () => {
  const template = prepareGateTemplate(shippedGltf('pylon'), 'pylon')
  assert.ok(template)
  assert.deepEqual(rounded(template.size), [3.4, 8.2, 0.5])
  // Told apart by shape: the bus edge leans, flush with the box at the foot
  // and pulled in at the head, while the wall side is a straight back with
  // two brackets standing off it at mid height.
  const position = template.geometry.getAttribute('position')
  const half = template.size.x * 0.5
  const reach = (from, to) => {
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < position.count; i++) {
      const v = position.getY(i) / template.size.y + 0.5
      if (v < from || v > to) continue
      lo = Math.min(lo, position.getX(i))
      hi = Math.max(hi, position.getX(i))
    }
    return { lo, hi }
  }
  const foot = reach(0, 0.1)
  const head = reach(0.9, 1)
  assert.ok(half - foot.hi < 0.01, `bus edge meets the box at the foot (${foot.hi})`)
  assert.ok(half - head.hi > 0.5, `bus edge leans in at the head (${head.hi})`)
  assert.ok(head.lo + half > 0.5, `the wall side's back is straight, inside the brackets (${head.lo})`)
  assert.ok(reach(0.5, 0.7).lo + half < 0.01, 'a wall bracket reaches the box on -X')
})

test('the shipped laser hero runs along X at a near-true scale', () => {
  const template = prepareGateTemplate(shippedGltf('laser'), 'laser')
  assert.ok(template)
  assert.deepEqual(rounded(template.size).slice(1), [0.55, 0.6])
  assert.ok(template.size.x > LASER_COL_SPAN && template.size.x < LASER_BAR_SPAN)
})

/** A stand-in for the lazy GLTFLoader chunk that records each `load` and lets the test settle it. */
function fakeLoaderChunk() {
  const loads = []
  let imports = 0
  class GLTFLoader {
    load(url, onLoad, _onProgress, onError) {
      loads.push({ url, onLoad, onError })
    }
  }
  return {
    loads,
    get imports() {
      return imports
    },
    importLoader() {
      imports += 1
      return Promise.resolve({ GLTFLoader })
    },
  }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

test('loadGateHeroes fetches nothing until its scheduled moment', async () => {
  const chunk = fakeLoaderChunk()
  const tasks = []
  const installed = []
  loadGateHeroes((kind, template) => installed.push([kind, template]), {
    schedule: (task) => tasks.push(task),
    importLoader: chunk.importLoader,
  })
  await settle()
  assert.equal(tasks.length, 1)
  assert.equal(chunk.imports, 0, 'the loader chunk is not requested at boot')
  assert.equal(chunk.loads.length, 0)

  tasks[0]()
  await settle()
  assert.equal(chunk.imports, 1)
  assert.deepEqual(
    chunk.loads.map((l) => l.url),
    ['/models/gate-bulkhead.glb', '/models/gate-laser.glb', '/models/gate-pylon.glb'],
  )
  chunk.loads[0].onLoad(fakeGltf())
  assert.equal(installed.length, 1)
  assert.equal(installed[0][0], 'bulkhead')
  assert.ok(installed[0][1].geometry && installed[0][1].size.x > 0)
})

test('loadGateHeroes skips the fetch when heroes are not wanted at that moment', async () => {
  const chunk = fakeLoaderChunk()
  const tasks = []
  let wanted = true
  loadGateHeroes(() => assert.fail('nothing to install'), {
    wanted: () => wanted,
    schedule: (task) => tasks.push(task),
    importLoader: chunk.importLoader,
  })
  // The quality rung is read when the fetch would start, not when the pool was built.
  wanted = false
  tasks[0]()
  await settle()
  assert.equal(chunk.imports, 0)
  assert.equal(chunk.loads.length, 0)
})

test('loadGateHeroes logs a failed file or chunk and keeps the other heroes', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const chunk = fakeLoaderChunk()
  const installed = []
  loadGateHeroes((kind) => installed.push(kind), {
    schedule: (task) => task(),
    importLoader: chunk.importLoader,
  })
  await settle()
  const failure = new Error('404')
  chunk.loads[1].onError(failure)
  assert.equal(warn.mock.callCount(), 1)
  assert.match(warn.mock.calls[0].arguments[0], /gate hero 'laser' not loaded/)
  assert.equal(warn.mock.calls[0].arguments[1], failure)
  chunk.loads[2].onLoad(fakeGltf())
  assert.deepEqual(installed, ['pylon'])

  // The lazy chunk itself failing to load is logged too, and never rejects.
  const offline = new Error('chunk offline')
  loadGateHeroes(() => assert.fail('nothing to install'), {
    schedule: (task) => task(),
    importLoader: () => Promise.reject(offline),
  })
  await settle()
  assert.equal(warn.mock.callCount(), 2)
  assert.match(warn.mock.calls[1].arguments[0], /gate hero loader not loaded/)
  assert.equal(warn.mock.calls[1].arguments[1], offline)
})

test('loadGateHeroes keeps the other heroes when one load throws instead of calling back', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const chunk = fakeLoaderChunk()
  const thrown = new TypeError('Failed to parse URL')
  class ThrowingLoader {
    load(url, onLoad, onProgress, onError) {
      if (url.endsWith('gate-bulkhead.glb')) throw thrown
      chunk.loads.push({ url, onLoad, onError })
    }
  }
  const installed = []
  loadGateHeroes((kind) => installed.push(kind), {
    schedule: (task) => task(),
    importLoader: () => Promise.resolve({ GLTFLoader: ThrowingLoader }),
  })
  await settle()
  assert.equal(warn.mock.callCount(), 1)
  assert.match(warn.mock.calls[0].arguments[0], /gate hero 'bulkhead' not loaded/)
  assert.equal(warn.mock.calls[0].arguments[1], thrown)
  assert.deepEqual(
    chunk.loads.map((l) => l.url),
    ['/models/gate-laser.glb', '/models/gate-pylon.glb'],
  )
  chunk.loads[1].onLoad(fakeGltf())
  assert.deepEqual(installed, ['pylon'])
})
