import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import {
  TUNNEL_HERO_FILES,
  TUNNEL_HERO_KINDS,
  TUNNEL_HERO_SIZE,
  loadTunnelHeroes,
  prepareTunnelTemplate,
  tunnelHeroFault,
} from './tunnel-hero.js'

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
  const file = readFileSync(new URL(`../../public/models/${TUNNEL_HERO_FILES[kind]}`, import.meta.url))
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

function rounded(vector) {
  return vector.toArray().map((v) => Math.round(v * 1000) / 1000)
}

test('every tunnel hero kind has a file and a baked size', () => {
  assert.deepEqual(TUNNEL_HERO_KINDS, ['panel', 'gantry', 'junction'])
  assert.deepEqual(rounded(TUNNEL_HERO_SIZE.panel), [1.4, 0.9, 0.22])
  assert.ok(TUNNEL_HERO_SIZE.gantry.x > 4 && TUNNEL_HERO_SIZE.gantry.x < 4.5)
  assert.deepEqual(rounded(TUNNEL_HERO_SIZE.junction), [1.6, 0.65, 0.5])
})

test('prepareTunnelTemplate bakes each kind to its world size, centred on the origin', () => {
  for (const kind of TUNNEL_HERO_KINDS) {
    const template = prepareTunnelTemplate(fakeGltf(0.4, 0.3, 2), kind)
    assert.ok(template, kind)
    assert.deepEqual(rounded(template.size), rounded(TUNNEL_HERO_SIZE[kind]))
    const box = template.geometry.boundingBox
    assert.deepEqual(rounded(box.getSize(new THREE.Vector3())), rounded(template.size))
    assert.deepEqual(
      rounded(box.getCenter(new THREE.Vector3())).map((v) => Math.abs(v)),
      [0, 0, 0],
    )
  }
})

test('prepareTunnelTemplate draws the shell single-sided, self-lit from its texture', () => {
  const gltf = fakeGltf()
  const source = gltf.scene.children[0].material
  const { material } = prepareTunnelTemplate(gltf, 'panel')
  assert.equal(material.side, THREE.FrontSide)
  assert.equal(material.emissiveMap, source.map)
  assert.equal(source.side, THREE.DoubleSide, 'the loaded material is left alone')
  assert.equal(typeof material.onBeforeCompile, 'function')
  assert.match(material.customProgramCacheKey(), /^bend\|/)
})

test('prepareTunnelTemplate keeps the procedural prop for a file it cannot place faithfully', (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const rejected = (gltf, kind = 'panel') => {
    const before = warn.mock.callCount()
    assert.equal(prepareTunnelTemplate(gltf, kind), null)
    assert.equal(warn.mock.callCount(), before + 1, 'says why')
  }
  rejected({ scene: new THREE.Group() })
  rejected(fakeGltf(2, 1, 0.4, new THREE.MeshStandardMaterial({ color: 0xe7e7e7 })))
  rejected(fakeGltf(2, 1, 0.4, new THREE.MeshBasicMaterial({ map: new THREE.Texture() })))
  rejected(fakeGltf(2, 1, 0.4, [texturedMaterial(), texturedMaterial()]))
  const twoMeshes = fakeGltf()
  twoMeshes.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), texturedMaterial()))
  rejected(twoMeshes)
  const mirrored = fakeGltf()
  mirrored.scene.children[0].scale.x = -1
  rejected(mirrored)
  rejected(fakeGltf(2, 1, 0), 'panel')
  rejected(fakeGltf(), 'bulkhead')
})

test('tunnelHeroFault names why a template cannot be installed', () => {
  assert.equal(tunnelHeroFault('panel', null), 'no geometry or material')
  assert.equal(
    tunnelHeroFault('nope', { geometry: {}, material: {}, size: new THREE.Vector3(1, 1, 1) }),
    'unknown kind',
  )
  assert.equal(
    tunnelHeroFault('panel', { geometry: {}, material: {}, size: new THREE.Vector3(1, 0, 1) }),
    'no size, or a flat one',
  )
  assert.equal(
    tunnelHeroFault('panel', { geometry: {}, material: {}, size: new THREE.Vector3(1, 1, 1) }),
    null,
  )
})

test('the shipped tunnel heroes prepare to their baked sizes', () => {
  for (const kind of TUNNEL_HERO_KINDS) {
    const template = prepareTunnelTemplate(shippedGltf(kind), kind)
    assert.ok(template, kind)
    assert.deepEqual(rounded(template.size), rounded(TUNNEL_HERO_SIZE[kind]))
  }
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

test('loadTunnelHeroes fetches nothing until its scheduled moment', async () => {
  const chunk = fakeLoaderChunk()
  const tasks = []
  const installed = []
  loadTunnelHeroes((kind, template) => installed.push([kind, template]), {
    schedule: (task) => tasks.push(task),
    importLoader: chunk.importLoader,
  })
  await settle()
  assert.equal(tasks.length, 1)
  assert.equal(chunk.imports, 0)
  assert.equal(chunk.loads.length, 0)

  tasks[0]()
  await settle()
  assert.equal(chunk.imports, 1)
  assert.deepEqual(
    chunk.loads.map((l) => l.url),
    ['/models/tunnel-panel.glb', '/models/tunnel-gantry.glb', '/models/tunnel-junction.glb'],
  )
  chunk.loads[0].onLoad(fakeGltf())
  assert.equal(installed.length, 1)
  assert.equal(installed[0][0], 'panel')
  assert.ok(installed[0][1].geometry && installed[0][1].size.x > 0)
})

test('loadTunnelHeroes skips the fetch when heroes are not wanted at that moment', async () => {
  const chunk = fakeLoaderChunk()
  const tasks = []
  let wanted = true
  loadTunnelHeroes(() => assert.fail('nothing to install'), {
    wanted: () => wanted,
    schedule: (task) => tasks.push(task),
    importLoader: chunk.importLoader,
  })
  wanted = false
  tasks[0]()
  await settle()
  assert.equal(chunk.imports, 0)
  assert.equal(chunk.loads.length, 0)
})

test('loadTunnelHeroes logs a failed file or chunk and keeps the other heroes', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const chunk = fakeLoaderChunk()
  const installed = []
  loadTunnelHeroes((kind) => installed.push(kind), {
    schedule: (task) => task(),
    importLoader: chunk.importLoader,
  })
  await settle()
  const failure = new Error('404')
  chunk.loads[1].onError(failure)
  assert.equal(warn.mock.callCount(), 1)
  assert.match(warn.mock.calls[0].arguments[0], /tunnel hero 'gantry' not loaded/)
  assert.equal(warn.mock.calls[0].arguments[1], failure)
  chunk.loads[2].onLoad(fakeGltf())
  assert.deepEqual(installed, ['junction'])

  const offline = new Error('chunk offline')
  loadTunnelHeroes(() => assert.fail('nothing to install'), {
    schedule: (task) => task(),
    importLoader: () => Promise.reject(offline),
  })
  await settle()
  assert.equal(warn.mock.callCount(), 2)
  assert.match(warn.mock.calls[1].arguments[0], /tunnel hero loader not loaded/)
  assert.equal(warn.mock.calls[1].arguments[1], offline)
})
