import * as THREE from 'three'
import { THEME } from '../../config/theme.js'
import { TUNNEL_APOTHEM, TUNNEL_VERTEX_RADIUS } from '../../config/world.js'
import { bendMaterial } from '../../render/bend.js'
import { PLATE_DEPTH } from './geometry.js'
import { HOLE_H, HOLE_W } from './kinds.js'

// Generated hero meshes (public/models/gate-*.glb) dress each gate's opening.
// The procedural plate, slabs and pylon stay the fallback and own the exact
// opening; a hero is sized so its own opening or edge stays on or outside the
// collider geometry (kinds.js), never over it. They stream like the orb
// heroes (world/powerups.js), through the lazy GLTFLoader chunk, but only
// once the page is idle; a failed or skipped load keeps the procedural gate.
// A hero that lands mid-run dresses the live gates where they stand
// (slot.js installGateHero) and changes no gameplay state.
//
// A template is baked to its final world size here, not scaled where it is
// placed: the bend shaders (render/bend.js) turn normals with the model
// matrix itself, which is only right for a rotation or a uniform scale.

export const GATE_HERO_FILES = {
  bulkhead: 'gate-bulkhead.glb',
  laser: 'gate-laser.glb',
  pylon: 'gate-pylon.glb',
}

/** Gate type -> hero kind. Sleds reuse the bulkhead frame; columns reuse the laser rail. */
export const GATE_HERO_KIND = {
  bulkhead: 'bulkhead',
  sled: 'bulkhead',
  'laser-bar': 'laser',
  'laser-col': 'laser',
  pylon: 'pylon',
}

export const GATE_HERO_KINDS = Object.keys(GATE_HERO_FILES)

/**
 * The clear rectangle inside the bulkhead model's hatch, in model units:
 * centre relative to the bounding-box centre, and half extents. The hatch is
 * chamfered and sits slightly off the box centre, so this is its centre-line
 * opening (0.3835 x 0.4753) shrunk until the chamfers fall outside it.
 * hero.test.js checks it against the shipped GLB, both that it is clear and
 * that it is tight.
 */
export const BULKHEAD_OPENING = { x: -0.0005, y: 0.00525, hw: 0.357, hh: 0.4425 }

/** How much deeper than the plate the bulkhead hero is, so its detail stands off it. */
const BULKHEAD_HERO_EXTRA_DEPTH = 0.24
/** Hero rail cross-section (the laser model is stretched along its length to span the conduit). */
const LASER_HERO_H = 0.55
const LASER_HERO_D = 0.6
/** Bars run vertex to vertex across the hexagon, columns flat to flat. */
export const LASER_BAR_SPAN = TUNNEL_VERTEX_RADIUS * 2
export const LASER_COL_SPAN = TUNNEL_APOTHEM * 2
/**
 * Rail length baked into the template. One geometry serves both spans, so it
 * is baked at their geometric mean and each placement stretches it by the
 * same 7% either way (see the trap in the header: that residual skews normals
 * by at most 4.1 degrees, against 8.2 if one span were baked exactly).
 */
const LASER_HERO_SPAN = Math.sqrt(LASER_BAR_SPAN * LASER_COL_SPAN)
/** Hero pylon: width across the conduit, height (the slab's, slot.js PYLON_H) and depth. */
const PYLON_HERO_W = 3.4
const PYLON_HERO_H = 8.2
const PYLON_HERO_D = 0.5

/**
 * Per kind: the quarter turn about Y that faces the model the right way, and
 * the world size its bounding box is baked to. The laser rail and the pylon
 * are both modelled with their broad side along Z; the turn puts the rail's
 * length along X, and a broad face of the pylon toward the camera with its
 * sodium edge bus (the model's -Z edge) on +X, the gap side of a left-hand
 * pylon, and its wall brackets on -X.
 */
const BAKE = {
  bulkhead: { turnY: 0, size: null },
  laser: { turnY: Math.PI / 2, size: new THREE.Vector3(LASER_HERO_SPAN, LASER_HERO_H, LASER_HERO_D) },
  pylon: { turnY: -Math.PI / 2, size: new THREE.Vector3(PYLON_HERO_W, PYLON_HERO_H, PYLON_HERO_D) },
}

function modelUrl(file) {
  const base = import.meta.env?.BASE_URL ?? '/'
  return `${base}models/${file}`
}

function reject(kind, why) {
  console.warn(`gate hero '${kind}' skipped: ${why}`)
  return null
}

/**
 * Normalise a loaded GLTF into a shared template: the one mesh's geometry,
 * cloned, taken out of its node transform, turned, anchored on the origin
 * and baked to world size; material single-sided, relit and bent like the
 * orb heroes. The anchor is the bounding-box centre, except the bulkhead's,
 * which is the centre of its opening in X/Y.
 *
 * Returns null, keeping the procedural gate, for anything it cannot place
 * faithfully: no mesh, several meshes or materials (a multi-primitive file),
 * a mirrored node, a material that is not textured PBR. A texture the
 * browser refused (CSP, decode) arrives as a null map and lands here too.
 *
 * @param {{ scene: THREE.Object3D }} gltf
 * @param {string} kind  one of GATE_HERO_KINDS
 * @returns {{ geometry: THREE.BufferGeometry, material: THREE.Material, size: THREE.Vector3 } | null}
 */
export function prepareGateTemplate(gltf, kind) {
  const bake = BAKE[kind]
  if (!bake) return reject(kind, 'unknown kind')
  /** @type {THREE.Mesh[]} */
  const meshes = []
  gltf.scene.traverse((o) => {
    if (/** @type {THREE.Mesh} */ (o).isMesh) meshes.push(/** @type {THREE.Mesh} */ (o))
  })
  if (meshes.length === 0) return reject(kind, 'no mesh')
  // GLTFLoader splits a multi-primitive mesh into sibling meshes; drawing
  // one of them would silently drop the rest of the model.
  if (meshes.length > 1) return reject(kind, `${meshes.length} meshes, expected one`)
  const mesh = meshes[0]
  if (Array.isArray(mesh.material)) return reject(kind, 'several materials')
  const source = /** @type {THREE.MeshStandardMaterial} */ (mesh.material)
  if (!source?.isMeshStandardMaterial) return reject(kind, 'material is not MeshStandardMaterial')
  if (!source.map) return reject(kind, 'no base colour texture')

  gltf.scene.updateMatrixWorld(true)
  // A mirroring node would turn every triangle inside out under FrontSide.
  if (mesh.matrixWorld.determinant() <= 0) return reject(kind, 'mirrored or collapsed node transform')
  const geometry = mesh.geometry.clone()
  geometry.applyMatrix4(mesh.matrixWorld)
  if (bake.turnY !== 0) geometry.rotateY(bake.turnY)
  geometry.computeBoundingBox()
  const box = geometry.boundingBox
  if (!box) return reject(kind, 'no bounds')
  const anchor = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  if (!(size.x > 0 && size.y > 0 && size.z > 0)) return reject(kind, 'flat or empty geometry')
  let sx, sy
  if (kind === 'bulkhead') {
    anchor.x += BULKHEAD_OPENING.x
    anchor.y += BULKHEAD_OPENING.y
    sx = HOLE_W / (BULKHEAD_OPENING.hw * 2)
    sy = HOLE_H / (BULKHEAD_OPENING.hh * 2)
  } else {
    sx = bake.size.x / size.x
    sy = bake.size.y / size.y
  }
  const sz = (bake.size ? bake.size.z : PLATE_DEPTH + BULKHEAD_HERO_EXTRA_DEPTH) / size.z
  geometry.translate(-anchor.x, -anchor.y, -anchor.z)
  // geometry.scale carries normals through the inverse transpose, which a
  // scale on the placed mesh would not (see the header).
  geometry.scale(sx, sy, sz)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  size.set(size.x * sx, size.y * sy, size.z * sz)

  const material = source.clone()
  // The GLBs are closed shells exported double-sided; single-sided, the
  // camera sees through a hero it flies inside instead of its interior.
  material.side = THREE.FrontSide
  material.metalness = 0.35
  material.roughness = 0.5
  // Self-lit from its own texture so the detail reads in the dark conduit
  // before the headlamp reaches it; the gate frame shader still carries it at range.
  material.emissiveMap = material.map
  material.emissive = new THREE.Color(THEME.ink)
  material.emissiveIntensity = 0.45
  bendMaterial(material)
  return { geometry, material, size }
}

/** One pooled hero mesh from a shared template; the slot places it like any other part. */
export function createGateHeroMesh(template) {
  const mesh = new THREE.Mesh(template.geometry, template.material)
  mesh.visible = false
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.matrixWorldAutoUpdate = false
  mesh.updateMatrix()
  return mesh
}

/** Longest the hero fetch waits for an idle moment before it goes anyway. */
const HERO_IDLE_TIMEOUT_MS = 4000
/** Wait after boot where there is no idle callback (Safari). */
const HERO_FALLBACK_DELAY_MS = 1500

/** Run `task` once boot and first paint are out of the way. */
function whenIdle(task) {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => task(), { timeout: HERO_IDLE_TIMEOUT_MS })
  } else {
    setTimeout(task, HERO_FALLBACK_DELAY_MS)
  }
}

function warnNotLoaded(what, error) {
  console.warn(`gate hero ${what} not loaded, keeping the procedural gate:`, error)
}

/**
 * Stream every gate hero in behind the procedural fallback and hand each
 * prepared template to `install(kind, template)`. Nothing is fetched until
 * `schedule` runs the task: about 5.5 MB of models must not compete with
 * first paint. Never rejects; a failure is logged and the procedural gate
 * stays.
 *
 * @param {(kind: string, template: NonNullable<ReturnType<typeof prepareGateTemplate>>) => void} install
 * @param {object} [options]
 * @param {() => boolean} [options.wanted]  asked when the fetch is about to start; false skips it
 * @param {(task: () => void) => void} [options.schedule]  when to start; the page's first idle moment by default
 * @param {() => Promise<{ GLTFLoader: new () => { load: Function } }>} [options.importLoader]  the lazy loader chunk
 */
export function loadGateHeroes(
  install,
  {
    wanted = () => true,
    schedule = whenIdle,
    importLoader = () => import('three/addons/loaders/GLTFLoader.js'),
  } = {},
) {
  schedule(() => {
    if (!wanted()) return
    importLoader()
      .then(({ GLTFLoader }) => {
        const loader = new GLTFLoader()
        for (const kind of GATE_HERO_KINDS) {
          const failed = (error) => warnNotLoaded(`'${kind}'`, error)
          // A load that throws instead of calling back must not cost the kinds after it.
          try {
            loader.load(
              modelUrl(GATE_HERO_FILES[kind]),
              (gltf) => {
                const template = prepareGateTemplate(gltf, kind)
                if (template) install(kind, template)
              },
              undefined,
              failed,
            )
          } catch (error) {
            failed(error)
          }
        }
      })
      .catch((error) => warnNotLoaded('loader', error))
  })
}
