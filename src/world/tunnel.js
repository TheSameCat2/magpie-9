import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createInstanceBatch, syncBeforeRender } from '../render/instancing.js'
import { SEGMENT_COUNT, SEGMENT_LENGTH, TUNNEL_APOTHEM, TUNNEL_VERTEX_RADIUS } from '../config/world.js'
import { createTunnelHeroMesh, loadTunnelHeroes, tunnelHeroFault } from './tunnel-hero.js'

const WALL_WIDTH = 2 * TUNNEL_APOTHEM * Math.tan(Math.PI / 6)
const WALL_THICKNESS = 0.2
/** Z of the segment nearest the camera at rest. */
const HEAD_Z = 10
/** A segment past this Z is behind the camera and wraps to the back of the pool. */
const WRAP_Z = 12
const POOL_LENGTH = SEGMENT_LENGTH * SEGMENT_COUNT
/** Slices along Z per segment-long box, so the vertex bend curves walls instead of kinking them. */
const BEND_SLICES = 5

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3(1, 1, 1)
const _axis = new THREE.Vector3(0, 0, 1)

function placed(geo, x, y, z, rotZ) {
  const g = geo.clone()
  _q.setFromAxisAngle(_axis, rotZ)
  _p.set(x, y, z)
  _m.compose(_p, _q, _s)
  g.applyMatrix4(_m)
  return g
}

/** Six copies of `geo` around the hex, one per face (offset 30°) or per vertex. */
function hexRing(geo, radius, z, atVertices) {
  const parts = []
  for (let i = 0; i < 6; i++) {
    const theta = i * (Math.PI / 3) + (atVertices ? 0 : Math.PI / 6)
    parts.push(placed(geo, Math.cos(theta) * radius, Math.sin(theta) * radius, z, theta - Math.PI / 2))
  }
  const merged = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  return merged
}

/** Merged ring geometry from a box, disposing the source. */
function ringOf(w, h, d, radius, z, atVertices = false, slices = 1) {
  const box = new THREE.BoxGeometry(w, h, d, 1, 1, slices)
  const ring = hexRing(box, radius, z, atVertices)
  box.dispose()
  return ring
}

let sharedGeometry = null

/** Geometry every segment shares: plates, rib, vertex strips, gantry, shaft, cable, panel. Built once. */
function segmentGeometry() {
  if (!sharedGeometry) {
    sharedGeometry = {
      plate: ringOf(
        WALL_WIDTH,
        WALL_THICKNESS,
        SEGMENT_LENGTH,
        TUNNEL_APOTHEM + WALL_THICKNESS * 0.5,
        0,
        false,
        BEND_SLICES,
      ),
      rib: ringOf(WALL_WIDTH * 0.97, 0.08, 0.08, TUNNEL_APOTHEM - 0.05, SEGMENT_LENGTH * 0.5 - 0.05),
      strip: ringOf(0.055, 0.055, SEGMENT_LENGTH, TUNNEL_VERTEX_RADIUS - 0.09, 0, true, BEND_SLICES),
      gantry: ringOf(WALL_WIDTH * 0.9, 0.3, 0.34, TUNNEL_APOTHEM - 0.14, SEGMENT_LENGTH * 0.5 - 0.3),
      shaft: new THREE.CylinderGeometry(0.35, 1.5, 5.2, 16, 1, true),
      cable: new THREE.BoxGeometry(0.07, 0.07, SEGMENT_LENGTH * 0.85, 1, 1, BEND_SLICES),
      panel: new THREE.BoxGeometry(1.4, 0.9, 0.06),
    }
  }
  return sharedGeometry
}

/** Angle of hex face `i`. */
function faceAngle(i) {
  return (i % 6) * (Math.PI / 3) + Math.PI / 6
}

const SHAFT_Z = SEGMENT_LENGTH * 0.5 - 0.3

/**
 * One batch per part kind. Ribs alternate colour by segment, so they take two
 * batches; everything else is one draw for the whole pool.
 */
function createSegmentBatches(materials) {
  const geo = segmentGeometry()
  return {
    plate: createInstanceBatch(geo.plate, materials.metal, { name: 'tunnel.plate' }),
    ribIce: createInstanceBatch(geo.rib, materials.ribIce, { name: 'tunnel.ribIce' }),
    ribSodium: createInstanceBatch(geo.rib, materials.ribSodium, { name: 'tunnel.ribSodium' }),
    strip: createInstanceBatch(geo.strip, materials.stripIce, { name: 'tunnel.strip' }),
    gantry: createInstanceBatch(geo.gantry, materials.metalHi, { name: 'tunnel.gantry' }),
    shaft: createInstanceBatch(geo.shaft, materials.volumetricShaft, { name: 'tunnel.shaft' }),
    cable: createInstanceBatch(geo.cable, materials.metalHi, { name: 'tunnel.cable' }),
    panel: createInstanceBatch(geo.panel, materials.plate, { name: 'tunnel.panel' }),
  }
}

/** A stand-in from `batch`, shown (stand-ins start hidden). */
function part(batch) {
  const standIn = batch.add()
  standIn.visible = true
  return standIn
}

/** Show each detail prop as its procedural part or its hero, per the recycle roll. */
function applyDetailVisibility(segment) {
  segment.panel.visible = segment.showPanel && !segment.heroPanel
  if (segment.heroPanel) segment.heroPanel.visible = segment.showPanel
  segment.gantry.visible = segment.showGantry && !segment.heroGantry
  if (segment.heroGantry) segment.heroGantry.visible = segment.showGantry
  segment.cable.visible = segment.showCable
  if (segment.heroJunction) segment.heroJunction.visible = segment.showCable
}

function createSegment(batches, index) {
  const group = new THREE.Group()
  const even = index % 2 === 0

  const plate = part(batches.plate)
  const rib = part(even ? batches.ribIce : batches.ribSodium)
  const strip = part(batches.strip)
  group.add(plate, rib, strip)

  // Detail props are toggled at random on each recycle so the loop never reads as a loop.
  const gantry = part(batches.gantry)
  group.add(gantry)

  const shaft = part(batches.shaft)
  shaft.position.set(0, 1.3, SHAFT_Z)
  shaft.visible = even && index % 4 === 0
  group.add(shaft)

  const cable = part(batches.cable)
  const cableTheta = faceAngle(index)
  cable.position.set(
    Math.cos(cableTheta) * (TUNNEL_APOTHEM - 0.12),
    Math.sin(cableTheta) * (TUNNEL_APOTHEM - 0.12),
    0,
  )
  group.add(cable)

  const panel = part(batches.panel)
  const panelTheta = faceAngle(index + 2)
  panel.position.set(
    Math.cos(panelTheta) * (TUNNEL_APOTHEM - 0.08),
    Math.sin(panelTheta) * (TUNNEL_APOTHEM - 0.08),
    even ? -1.5 : 1.2,
  )
  panel.lookAt(0, 0, panel.position.z)
  group.add(panel)

  group.updateMatrixWorld(true)
  // Culling reads straight-conduit bounds, which a bend moves the mesh away from.
  group.traverse((o) => {
    o.frustumCulled = false
    o.matrixAutoUpdate = false
    o.matrixWorldAutoUpdate = false
  })
  const segment = {
    group,
    plate,
    rib,
    strip,
    gantry,
    shaft,
    cable,
    panel,
    cableTheta,
    showPanel: even,
    showGantry: even,
    showCable: index % 3 !== 0,
    /** Generated hero meshes, installed by installHero; null keeps the procedural prop. */
    heroPanel: null,
    heroGantry: null,
    heroJunction: null,
  }
  applyDetailVisibility(segment)
  return segment
}

/** Copy a hero's local matrix into its world matrix at the segment's depth. */
function syncHeroZ(hero, z) {
  hero.matrixWorld.copy(hero.matrix)
  hero.matrixWorld.elements[14] = hero.matrix.elements[14] + z
}

function setSegmentZ(segment, z) {
  const { group, plate, rib, strip, gantry, shaft, cable, panel } = segment
  group.position.z = z
  group.matrix.elements[14] = z
  group.matrixWorld.elements[14] = z
  plate.matrixWorld.elements[14] = z
  rib.matrixWorld.elements[14] = z
  strip.matrixWorld.elements[14] = z
  gantry.matrixWorld.elements[14] = z
  shaft.matrixWorld.elements[14] = z + SHAFT_Z
  cable.matrixWorld.elements[14] = z
  panel.matrixWorld.elements[14] = z + panel.position.z
  // The panel hero rides the procedural panel's placement, rerolls included.
  if (segment.heroPanel) {
    segment.heroPanel.position.copy(panel.position)
    segment.heroPanel.quaternion.copy(panel.quaternion)
    segment.heroPanel.updateMatrix()
    syncHeroZ(segment.heroPanel, z)
  }
  if (segment.heroGantry) syncHeroZ(segment.heroGantry, z)
  if (segment.heroJunction) syncHeroZ(segment.heroJunction, z)
}

/** Randomise the detail props when a segment wraps to the back. */
function rerollDetails(segment) {
  const gantryVis = Math.random() > 0.5
  segment.showCable = Math.random() > 0.35
  segment.showGantry = gantryVis
  segment.shaft.visible = gantryVis && Math.random() > 0.35
  segment.showPanel = Math.random() > 0.45
  applyDetailVisibility(segment)
  const pz = (Math.random() - 0.5) * 4
  segment.panel.position.z = pz
  segment.panel.matrix.elements[14] = pz
}

/** Place the junction hero on its segment's cable run: cables onto the conduit axis, face toward the centre. */
function placeJunction(segment, mesh) {
  const theta = segment.cableTheta
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(-Math.sin(theta), Math.cos(theta), 0),
    new THREE.Vector3(-Math.cos(theta), -Math.sin(theta), 0),
  )
  mesh.quaternion.setFromRotationMatrix(basis)
  mesh.position.set(Math.cos(theta) * (TUNNEL_APOTHEM - 0.24), Math.sin(theta) * (TUNNEL_APOTHEM - 0.24), 0)
  mesh.updateMatrix()
}

/**
 * @param {import('three').Scene} scene
 * @param {Record<string, import('three').Material>} materials  shared materials (createMaterials)
 * @param {object} [options]
 * @param {Record<string, object | null> | null} [options.heroTemplates]  prepared hero templates to install now (tests)
 * @param {boolean} [options.loadHeroes]  stream the hero GLBs in; off outside a browser
 * @param {() => boolean} [options.wantHeroes]  asked when the deferred fetch is about to start; false skips it
 */
export function createTunnel(
  scene,
  materials,
  { heroTemplates = null, loadHeroes = typeof window !== 'undefined', wantHeroes } = {},
) {
  const root = new THREE.Group()
  root.name = 'tunnel'
  root.matrixAutoUpdate = false
  root.matrixWorldAutoUpdate = false
  const segments = []
  const batches = createSegmentBatches(materials)

  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const segment = createSegment(batches, i)
    root.add(segment.group)
    segments.push(segment)
  }
  syncBeforeRender(scene, root, Object.values(batches))
  scene.add(root)

  const installedTemplates = { panel: null, gantry: null, junction: null }
  /** The six-face ring merged from the gantry template, shared by every segment. */
  let gantryRingGeometry = null

  /**
   * Install one prepared hero template into every segment. Safe mid-run:
   * each segment is dressed where it stands and no scroll state changes.
   * A second template for a kind replaces the first, which is disposed.
   *
   * @returns {boolean} false when the template was refused and the procedural props stay
   */
  function installHero(kind, template) {
    const fault = tunnelHeroFault(kind, template)
    if (fault) {
      console.warn(`tunnel hero '${kind}' not installed: ${fault}`)
      return false
    }
    const replaced = installedTemplates[kind]
    installedTemplates[kind] = template
    let geometry = template.geometry
    if (kind === 'gantry') {
      const ring = hexRing(template.geometry, TUNNEL_APOTHEM - 0.14, SHAFT_Z, false)
      if (gantryRingGeometry) gantryRingGeometry.dispose()
      gantryRingGeometry = ring
      geometry = ring
    }
    const field = { panel: 'heroPanel', gantry: 'heroGantry', junction: 'heroJunction' }[kind]
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]
      const old = segment[field]
      if (old) segment.group.remove(old)
      const mesh = createTunnelHeroMesh(template, geometry)
      if (kind === 'panel') {
        mesh.position.copy(segment.panel.position)
        mesh.quaternion.copy(segment.panel.quaternion)
        mesh.updateMatrix()
      } else if (kind === 'junction') {
        placeJunction(segment, mesh)
      }
      segment[field] = mesh
      segment.group.add(mesh)
      applyDetailVisibility(segment)
      setSegmentZ(segment, segment.group.position.z)
    }
    if (replaced && replaced !== template) {
      if (replaced.geometry !== template.geometry) replaced.geometry.dispose()
      if (replaced.material !== template.material) replaced.material.dispose()
    }
    return true
  }

  if (heroTemplates) {
    for (const kind of Object.keys(heroTemplates)) {
      if (heroTemplates[kind]) installHero(kind, heroTemplates[kind])
    }
  } else if (loadHeroes) {
    // Heroes stream in behind the procedural fallback, once the page is idle;
    // a failed or skipped load just keeps it.
    loadTunnelHeroes(installHero, { wanted: wantHeroes })
  }

  function reset() {
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      setSegmentZ(segments[i], HEAD_Z - i * SEGMENT_LENGTH)
    }
  }

  function scroll(dz) {
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const segment = segments[i]
      let z = segment.group.position.z + dz
      if (z > WRAP_Z) {
        z -= POOL_LENGTH
        rerollDetails(segment)
      } else if (z <= WRAP_Z - POOL_LENGTH) {
        // Rewinding (spare life) can pull a segment off the far end; bring it round to the front.
        z += POOL_LENGTH
      }
      setSegmentZ(segment, z)
    }
  }

  reset()

  return {
    root,
    scroll,
    reset,
    installHero,
    /** Every pooled segment, in pool order; check the `show*` rolls rather than copying. */
    get segments() {
      return segments
    },
  }
}
