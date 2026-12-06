import * as THREE from 'three'
import { THEME } from '../config/theme.js'
import { TUNNEL_APOTHEM } from '../config/world.js'
import { bendMaterial } from '../render/bend.js'

// Generated hero meshes (public/models/tunnel-*.glb) dress the conduit's
// detail props: the wall panel, the gantry crossbar, and the cable junction.
// The procedural boxes stay the fallback; a hero streams in once the page is
// idle (never on the lowest quality rung) and replaces only its own prop, so
// the bend-sliced plates, ribs, and strips that form the conduit itself are
// untouched. A template is baked to its final world size here, not scaled
// where it is placed: the bend shaders turn normals with the model matrix
// itself, which is only right for a rotation or a uniform scale.

export const TUNNEL_HERO_FILES = {
  panel: 'tunnel-panel.glb',
  gantry: 'tunnel-gantry.glb',
  junction: 'tunnel-junction.glb',
}

export const TUNNEL_HERO_KINDS = Object.keys(TUNNEL_HERO_FILES)

/** Width of one conduit wall, so the gantry bar spans a face like the box it replaces. */
const FACE_WIDTH = 2 * TUNNEL_APOTHEM * Math.tan(Math.PI / 6)

/**
 * World size each kind's bounding box is baked to, in model axes: the panel
 * is flat on a wall (width, height, depth), the gantry runs along its length,
 * and the junction's cables run along its local X, which placement turns
 * onto the conduit axis.
 */
export const TUNNEL_HERO_SIZE = {
  panel: new THREE.Vector3(1.4, 0.9, 0.22),
  gantry: new THREE.Vector3(FACE_WIDTH * 0.9, 0.46, 0.46),
  junction: new THREE.Vector3(1.6, 0.65, 0.5),
}

function modelUrl(file) {
  const base = import.meta.env?.BASE_URL ?? '/'
  return `${base}models/${file}`
}

function reject(kind, why) {
  console.warn(`tunnel hero '${kind}' skipped: ${why}`)
  return null
}

/**
 * Why `template` cannot dress a `kind` prop, or null when it can. Placement
 * reads `size` for every segment, so a template without one is turned away
 * here rather than throwing inside the frame loop.
 */
export function tunnelHeroFault(kind, template) {
  if (!TUNNEL_HERO_KINDS.includes(kind)) return 'unknown kind'
  if (!template?.geometry || !template?.material) return 'no geometry or material'
  const size = template.size
  const extent = (v) => Number.isFinite(v) && v > 0
  if (!size || !extent(size.x) || !extent(size.y) || !extent(size.z)) return 'no size, or a flat one'
  return null
}

/**
 * Normalise a loaded GLTF into a shared template: the one mesh's geometry,
 * cloned, taken out of its node transform, centred on the origin and baked
 * to world size; material single-sided, relit and bent like the gate heroes.
 * Returns null, keeping the procedural prop, for anything it cannot place
 * faithfully: no mesh, several meshes or materials, a mirrored node, or a
 * material that is not textured PBR.
 *
 * @param {{ scene: THREE.Object3D }} gltf
 * @param {string} kind  one of TUNNEL_HERO_KINDS
 * @returns {{ geometry: THREE.BufferGeometry, material: THREE.Material, size: THREE.Vector3 } | null}
 */
export function prepareTunnelTemplate(gltf, kind) {
  const target = TUNNEL_HERO_SIZE[kind]
  if (!target) return reject(kind, 'unknown kind')
  /** @type {THREE.Mesh[]} */
  const meshes = []
  gltf.scene.traverse((o) => {
    if (/** @type {THREE.Mesh} */ (o).isMesh) meshes.push(/** @type {THREE.Mesh} */ (o))
  })
  if (meshes.length === 0) return reject(kind, 'no mesh')
  if (meshes.length > 1) return reject(kind, `${meshes.length} meshes, expected one`)
  const mesh = meshes[0]
  if (Array.isArray(mesh.material)) return reject(kind, 'several materials')
  const source = /** @type {THREE.MeshStandardMaterial} */ (mesh.material)
  if (!source?.isMeshStandardMaterial) return reject(kind, 'material is not MeshStandardMaterial')
  if (!source.map) return reject(kind, 'no base colour texture')

  gltf.scene.updateMatrixWorld(true)
  if (mesh.matrixWorld.determinant() <= 0) return reject(kind, 'mirrored or collapsed node transform')
  const geometry = mesh.geometry.clone()
  geometry.applyMatrix4(mesh.matrixWorld)
  geometry.computeBoundingBox()
  const box = geometry.boundingBox
  if (!box) return reject(kind, 'no bounds')
  const centre = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  if (!(size.x > 0 && size.y > 0 && size.z > 0)) return reject(kind, 'flat or empty geometry')
  geometry.translate(-centre.x, -centre.y, -centre.z)
  // geometry.scale carries normals through the inverse transpose, which a
  // scale on the placed mesh would not (see the header).
  geometry.scale(target.x / size.x, target.y / size.y, target.z / size.z)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  size.copy(target)

  const material = source.clone()
  // The GLBs are closed shells exported double-sided; single-sided, the
  // camera sees through a hero it passes instead of its interior.
  material.side = THREE.FrontSide
  material.metalness = 0.35
  material.roughness = 0.5
  // Self-lit from its own texture so the detail reads in the dark conduit
  // before the headlamp reaches it.
  material.emissiveMap = material.map
  material.emissive = new THREE.Color(THEME.ink)
  material.emissiveIntensity = 0.45
  bendMaterial(material)
  return { geometry, material, size }
}

/** One hero mesh from a shared template; the tunnel places it like any other part. */
export function createTunnelHeroMesh(template, geometry = template.geometry) {
  const mesh = new THREE.Mesh(geometry, template.material)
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
  console.warn(`tunnel hero ${what} not loaded, keeping the procedural prop:`, error)
}

/**
 * Stream every tunnel hero in behind the procedural fallback and hand each
 * prepared template to `install(kind, template)`. Nothing is fetched until
 * `schedule` runs the task: the models must not compete with first paint.
 * Never rejects; a failure is logged and the procedural prop stays.
 *
 * @param {(kind: string, template: NonNullable<ReturnType<typeof prepareTunnelTemplate>>) => void} install
 * @param {object} [options]
 * @param {() => boolean} [options.wanted]  asked when the fetch is about to start; false skips it
 * @param {(task: () => void) => void} [options.schedule]  when to start; the page's first idle moment by default
 * @param {() => Promise<{ GLTFLoader: new () => { load: Function } }>} [options.importLoader]  the lazy loader chunk
 */
export function loadTunnelHeroes(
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
        for (const kind of TUNNEL_HERO_KINDS) {
          const failed = (error) => warnNotLoaded(`'${kind}'`, error)
          // A load that throws instead of calling back must not cost the kinds after it.
          try {
            loader.load(
              modelUrl(TUNNEL_HERO_FILES[kind]),
              (gltf) => {
                const template = prepareTunnelTemplate(gltf, kind)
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
