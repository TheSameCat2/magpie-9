import * as THREE from 'three'
import { FIRST_GATE_Z } from '../../config/rules.js'
import { RECYCLE_Z } from '../../config/world.js'
import { clamp01 } from '../../lib/math.js'
import { hitObstacle } from '../collision.js'
import { syncBeforeRender } from '../../render/instancing.js'
import { configureGate, createGateBatches, createGateSlot, installGateHero, updateSledX } from './slot.js'
import { loadGateHeroes } from './hero.js'
import { HOLE_H, HOLE_W, layoutGate, openingShape, pickGateType } from './layout.js'
import { GATE_COLOR, GATE_KINDS, isHatchGate } from './kinds.js'

export { GATE_COLOR } from './kinds.js'
export * from './layout.js'

const POOL_SIZE = 12
/** Gates deeper than this are far enough ahead; stop spawning. */
const SPAWN_HORIZON_Z = -48
const RING_EXPAND = 3.2
/** Distance over which the frame's proximity glow ramps up. */
const PROX_RANGE = 38
const PASS_FADE_Z = 4.2
const RING_FADE_Z = 3.4

/**
 * The pooled hazard gates. Spawning is driven by `ensureAhead`, which fills
 * the conduit to the horizon using either random picks (`pickGateType`),
 * a fixed order (`typeFor`, tutorial), or a precomputed `course` (challenge).
 *
 * @param {import('three').Scene} scene
 * @param {Record<string, import('three').Material>} materials  shared materials (createMaterials)
 * @param {object} [options]
 * @param {Record<string, object | null> | null} [options.heroTemplates]  prepared hero templates to install now (tests)
 * @param {boolean} [options.loadHeroes]  stream the hero GLBs in; off outside a browser
 * @param {() => boolean} [options.wantHeroes]  asked when the deferred fetch is about to start; false skips it
 */
export function createGates(
  scene,
  materials,
  { heroTemplates = null, loadHeroes = typeof window !== 'undefined', wantHeroes } = {},
) {
  const root = new THREE.Group()
  root.name = 'gates'
  root.matrixAutoUpdate = false
  root.matrixWorldAutoUpdate = false
  scene.add(root)

  const pool = []
  const batches = createGateBatches(materials)
  for (let i = 0; i < POOL_SIZE; i++) {
    const slot = createGateSlot(materials, batches)
    root.add(slot.group)
    pool.push(slot)
  }
  syncBeforeRender(scene, root, Object.values(batches))
  // Culling reads straight-conduit bounds, which a bend moves the mesh away from.
  root.traverse((o) => {
    o.frustumCulled = false
  })

  /**
   * Install one prepared hero template into every pooled slot. Safe mid-run:
   * live gates are dressed where they stand and no gameplay state changes.
   * A second template for a kind replaces the first, which is disposed.
   *
   * @returns {boolean} false when the template was refused and the procedural gates stay
   */
  function installHero(kind, template) {
    const replaced = pool[0].heroTemplates[kind]
    for (let i = 0; i < POOL_SIZE; i++) {
      // A refusal is about the template, so the first slot speaks for all twelve.
      if (!installGateHero(pool[i], kind, template)) return false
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
    loadGateHeroes(installHero, { wanted: wantHeroes })
  }

  let spawnIndex = 0
  let lastType = null
  /** Live spawns refused because the pool was full; exposed for debug, never reset. */
  let dropped = 0

  function deactivate(gate) {
    gate.active = false
    gate.group.visible = false
    gate.ringT = -1
    gate.ring.visible = false
  }

  function reset() {
    spawnIndex = 0
    lastType = null
    for (let i = 0; i < POOL_SIZE; i++) deactivate(pool[i])
  }

  function spawn(score, diff, z, gap, typeFor, spec) {
    let gate = null
    for (let i = 0; i < POOL_SIZE; i++) {
      if (!pool[i].active) {
        gate = pool[i]
        break
      }
    }
    if (!gate) {
      dropped += 1
      return null
    }
    const type =
      spec?.type ?? (typeFor ? typeFor(spawnIndex) : pickGateType(spawnIndex, score, Math.random, lastType))
    // The first two gates of any run are centred warm-ups.
    const offset = spec ? spec.offset : spawnIndex < 2 ? 0 : diff.offset
    configureGate(gate, type, z, gap, spec?.layout ?? layoutGate(type, offset))
    lastType = type
    spawnIndex += 1
    return gate
  }

  /** Z of the deepest live gate, or null when none is active. */
  function farthestZ() {
    let z = null
    for (let i = 0; i < POOL_SIZE; i++) {
      const gate = pool[i]
      if (gate.active && (z === null || gate.z < z)) z = gate.z
    }
    return z
  }

  /**
   * Spawn until the conduit is filled to the horizon. New gates are pushed
   * into `out` so the caller can drop orbs behind them.
   *
   * @param typeFor  fixed gate order by spawn index (tutorial)
   * @param course   precomputed gates (challenge)
   * @param gapFor   spacing back to the previous gate for spawn index i (bends widen some gaps)
   * @param horizon  stop once the deepest gate is at or past this z
   */
  function ensureAhead(score, diff, out, opts) {
    const typeFor = opts?.typeFor
    const course = opts?.course
    const gapFor = opts?.gapFor
    const horizon = opts?.horizon ?? SPAWN_HORIZON_Z
    if (out) out.length = 0
    for (let guard = 0; guard < 8; guard++) {
      if (course && spawnIndex >= course.length) break
      const spec = course?.[spawnIndex]
      const deepest = farthestZ()
      if (deepest !== null && deepest <= horizon) break
      const spacing = spec?.spacing ?? (deepest !== null && gapFor ? gapFor(spawnIndex, diff) : diff.spacing)
      const gap = deepest === null ? FIRST_GATE_Z : spacing
      const z = deepest === null ? -FIRST_GATE_Z : deepest - spacing
      const gate = spawn(score, diff, z, gap, typeFor, spec)
      if (!gate) break
      if (out) out.push(gate)
    }
  }

  function animateFrame(gate, dt) {
    const u = gate.frame.material.uniforms
    const prox = gate.z < 0 ? clamp01(1 + gate.z / PROX_RANGE) : 1
    u.uProx.value = prox * prox
    if (gate.hit > 0) gate.hit = Math.max(0, gate.hit - dt * 3.2)
    u.uHit.value = gate.hit
    // Fade the frame out once threaded so it never sits on the lens as it passes the camera.
    const fade = gate.z > 0 ? clamp01(1 - gate.z / PASS_FADE_Z) : 1
    u.uFade.value = fade
    gate.frame.visible = fade > 0.001
  }

  function animateRing(gate, dt) {
    if (gate.ringT < 0) return
    gate.ringT += dt * 2.1
    const fade = clamp01(1 - gate.z / RING_FADE_Z)
    if (gate.ringT >= 1 || fade <= 0) {
      gate.ringT = -1
      gate.ring.visible = false
      return
    }
    gate.ring.material.uniforms.uT.value = gate.ringT
    gate.ring.material.uniforms.uFade.value = fade
  }

  function animateSled(gate, dt) {
    // The hatch rides its sine; collision reads gate.hole live. Frozen while
    // paused (dt = 0) so a resume never meets a jumped hatch.
    gate.sled.phase += dt * gate.sled.freq
    gate.hole.x = gate.sled.baseX + gate.sled.amp * Math.sin(gate.sled.phase)
    updateSledX(gate)
  }

  function scroll(dz, dt) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const gate = pool[i]
      if (!gate.active) continue
      const z = gate.z + dz
      gate.z = z
      gate.group.position.z = z
      if (z > RECYCLE_Z) {
        deactivate(gate)
        continue
      }
      gate.group.matrix.elements[14] = z
      gate.group.matrixWorld.elements[14] = z
      const activeParts = gate.activeParts
      for (let j = 0; j < activeParts.length; j++) {
        const part = activeParts[j]
        part.matrixWorld.elements[14] = part.matrix.elements[14] + z
      }
      if (gate.ringT >= 0) {
        gate.ring.matrixWorld.elements[14] = gate.ring.matrix.elements[14] + z
      }
      if (gate.sled) animateSled(gate, dt)
      animateFrame(gate, dt)
      animateRing(gate, dt)
    }
  }

  /** Fires the pass flash + shockwave on a gate that was just threaded at (bx, by). */
  function celebrate(gate, bx, by) {
    gate.hit = 1
    gate.ringT = 0
    const ring = gate.ring
    const u = ring.material.uniforms
    u.uT.value = 0
    u.uFade.value = 1
    u.uColor.value.set(GATE_COLOR[gate.type])
    if (isHatchGate(gate)) {
      const w = HOLE_W + RING_EXPAND * 2 + 1
      const h = HOLE_H + RING_EXPAND * 2 + 1
      u.uSize.value.set(w, h)
      u.uHalf.value.set(HOLE_W * 0.5, HOLE_H * 0.5)
      ring.scale.set(w, h, 1)
      ring.position.set(gate.hole.x, gate.hole.y, gate.depth * 0.5 + 0.08)
    } else {
      const s = RING_EXPAND * 2 + 1
      u.uSize.value.set(s, s)
      u.uHalf.value.set(0, 0)
      ring.scale.set(s, s, 1)
      ring.position.set(bx, by, gate.depth * 0.5 + 0.08)
    }
    u.uExpand.value = RING_EXPAND
    ring.visible = true
    ring.updateMatrix()
    ring.matrixWorld.copy(ring.matrix)
    ring.matrixWorld.elements[14] = ring.matrix.elements[14] + gate.z
  }

  /** Marks gates the bird has passed this frame and pushes them into `out`. */
  function collectPassed(out) {
    out.length = 0
    for (let i = 0; i < POOL_SIZE; i++) {
      const gate = pool[i]
      if (gate.active && !gate.scored && gate.z >= 0) {
        gate.scored = true
        out.push(gate)
      }
    }
    return out.length
  }

  function hits(pos, hit) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const gate = pool[i]
      if (gate.active && hitObstacle(pos, hit, gate)) return gate
    }
    return null
  }

  /** The closest gate the bird has not yet passed. */
  function nearestAhead() {
    let nearest = null
    for (let i = 0; i < POOL_SIZE; i++) {
      const gate = pool[i]
      if (!gate.active || gate.scored) continue
      if (!nearest || gate.z > nearest.z) nearest = gate
    }
    return nearest
  }

  /** Where sparks should erupt from for a gate threaded at (bx, by); writes into `shape`. */
  function burstShape(gate, bx, by, shape) {
    GATE_KINDS[gate.type].burst(gate, bx, by, shape)
    shape.color = GATE_COLOR[gate.type]
    return shape
  }

  /** The full opening perimeter of a gate, for continuous edge sparks; writes into `shape`. */
  function edgeShape(gate, shape) {
    return openingShape(gate, shape)
  }

  return {
    installHero,
    reset,
    ensureAhead,
    scroll,
    collectPassed,
    celebrate,
    burstShape,
    edgeShape,
    hits,
    nearestAhead,
    /** Every pooled slot, live or not; iterate and check `active` rather than copying. */
    get slots() {
      return pool
    },
    /** Spawns refused because the pool was full, for the debug overlay. */
    get dropped() {
      return dropped
    },
  }
}
