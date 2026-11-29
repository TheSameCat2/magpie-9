# MAGPIE-9 — implementation plan

3D Flappy homage: mechanical magpie in a cyberpunk service conduit.
Do not ship the name “Flappy Bird,” pipes, or the original bird sprite.

## Rails (do not leave)

1. Vanilla Three.js. No React/Vue. No Cannon/Rapier/Ammo. Sphere vs box/plane only.
2. Bird is fixed in Z relative to the camera. The world scrolls toward the camera.
3. One play loop: Menu → Playing → (Respawn → Playing) → Dead → Menu. Credits is a static screen off the menu; Help is the field-manual modal (also H / HELP button on menu and reboot). Tutorial is the same loop with `mode = 'tutorial'` rules (see `src/config/tutorial.js`). Pause is a hold inside Playing (`paused`, `dt = 0`), never a state: PAUSE / P / Esc opens the pause menu, which only CONTINUE (or the pause key) releases, via a 3 s `countdown` hold that goes live without a flap (the pause key cancels it back to the menu); rotate, hidden, jump-to-begin, and lessons reuse the same hold (`src/game/hold.js`). The challenge clock (`src/game/clock.js`) excludes every hold, and the board is told the held time on submit.
4. Procedural geometry only in v1. No GLTF, no texture CDNs. CanvasTexture / data-URI if needed. (Hero meshes in `public/models/` are the shipped exception: orb heroes, the cyber-magpie, and the gate heroes `gate-*.glb`; the procedural look remains the fallback until each GLB loads, and gate heroes dress an opening without ever covering the collider hole/gap/edge. Gate heroes are fetched once the page is idle and skipped on the lowest quality rung; one that lands mid-run changes only what is drawn. See `docs/models/manifest-3d.md`.)
5. No story, shop, or multiplayer. Three orbs: gold damper, green spare-life (`+`, one per 10-gate sector), and ice shunt. A spare life rewinds to just inside the last passed gate and waits for a tap.
6. Gameplay before bloom. Silhouette, fog, lights first.
7. Original art: conduit / magpie drone.
8. Keyboard and touch are first-class. Mouse click flaps. Touch: left-half stick, right-half flap.
9. 60 fps budget. Pool meshes. No per-frame allocs in the hot path.

## Stack

```
magpie-9/
  package.json          # three pinned, vite, prettier
  index.html            # HUD markup only; styles in src/styles
  src/
    main.js             # bootstrap: renderer, world, game, rAF
    config/             # numbers: theme, world dims, rules, tutorial
    lib/                # pure helpers: math, rng, time, storage
    platform/           # browser edges: input, screen
    render/             # scene, materials, textures, shaders, postfx, quality
    world/              # bird, tunnel, gates/, powerups, fx, collision
    audio/              # WebAudio graph, drone, hazard hum, one-shots
    hud/                # DOM overlay, one file per panel
    game/               # state machine, run rules, hold, scoreboard
    styles/             # CSS, one file per HUD area
  api/                  # Vercel functions: run tokens + score board
  desktop/              # Electron shell around dist/. Not a game dependency.
```

`AGENTS.md` has the file-by-file map and the conventions.

Pin exact `three` version. `WebGLRenderer`, `SRGBColorSpace`, `ACESFilmicToneMapping`, pixel ratio capped at 2.

## Coordinates (source of truth)

| Axis | Meaning       |
| ---- | ------------- |
| +X   | right (D / →) |
| +Y   | up (flap)     |
| +Z   | toward camera |

- Bird rest: `(0, 0, 0)`
- Camera: `(0, 0.6, 9)` looking at `(0, 0.15, 0)`, lerp to bird X/Y
- World objects spawn at negative Z, increase Z each frame
- Recycle when `z > camera.z + 2`
- Tunnel inner apothem **R = 4.2**
- Bird faces **−Z** (into the tunnel)

## Feel

**Vertical:** gravity `−28` u/s²; flap sets `vy = +9.5` (impulse, not hold-to-hover); `vy` clamp `[−16, +11]`. Edge trigger only.

**Horizontal:** accel `55`, max `|vx| = 7`, damping `~10/s` on release. Clamp to playable hex. Bank `z-rot ∝ −vx`, pitch `x-rot ∝ vy`.

**Forward:** base scroll `12` u/s; after each gate `speed *= 1.021`, cap `22`. Bird does not move in Z.

**Fail:** sphere vs tunnel wall or obstacle. With lives > 1, consume one spare, rewind the world to just inside the last passed gate (never forward), recenter the bird, and wait for a tap. Last life: freeze scroll, tumble, “REBOOT”, Space/click returns to title (consume that edge so it does not also arm).

**Score:** +1 when obstacle Z passes the bird (once). Best: `localStorage['magpie9.best']`.

**Start:** MENU, gravity off. NEW GAME (or TUTORIAL) drops into PLAYING held on jump-to-begin.

**Tutorial:** fixed speed 9 (dampers trim 0.5 each, floor 7; shunt overdrive adds its boost on top), spacing 34, offset 0, hazards in a fixed order, an orb after every gate rotating damper / life / shunt, no gate counter, no best, no sectors. First pickup of each orb type pauses under an explainer card; closing it holds the run on jump-to-resume.

## Tunnel

Hexagonal conduit, 6 plates + emissive rib. Segment length `10`, pool **8**. FogExp2. Recycle by subtracting pool length; optional detail roll on recycle.

## Obstacles

| Id          | What                                       | Hole                      |
| ----------- | ------------------------------------------ | ------------------------- |
| `bulkhead`  | Hex plate, rectangular hatch offset in X/Y | 2.8 × 3.2                 |
| `laser-bar` | Horizontal energy slab, open band          | band height 3.0, random Y |
| `laser-col` | Upright energy slabs, vertical open band   | band width 3.0, random X  |
| `pylon`     | Left **or** right blocked past centre      | forces strafe             |
| `sled`      | Bulkhead hatch sliding sideways in X       | 2.8 × 3.2, offset-scaled  |

First gate `z = −32`. Spacing `28` shrinking toward `18`. Mostly bulkhead; laser-bar after score 3; pylon after score 5; sled after score 8 (never twice in a row); laser-col after score 100 (never twice in a row or straight after a pylon, and absent from the 40-gate daily course). First two hatches are centred (warm-up; Tutorial mode keeps offset 0 throughout). After that, hatch offset is `min(0.8 + score * 0.12, 1.8)` so the conduit centre is not a safe lane. Hole stays inside the hex.

Store collider descriptors (not `Box3` of a meshed hole). `src/world/gates/kinds.js` is the single descriptor table for layout, collision, and spark shapes.

## Bird

Low-poly magpie drone: hull, head, beak, two wing planes, eye point-lights. Graphite + white belly + magenta leading edge. Collider sphere `r = 0.5` (hit tests use `0.9r` so wing tips do not kill). `KeyB` toggles wireframe sphere.

## Theme

void `#07080c` · metal `#161a22` · metal-hi `#2a3140` · sodium `#e8a030` · gold `#ffd166` · mag `#ff2a6d` · ice `#3de0ff` · ink `#dce8f0`

Type: condensed techno sans, two weights max. Not Inter.

HUD: DOM overlay. Score top-left, best top-right, center prompts. No glass cards.

Bloom optional: UnrealBloomPass threshold ≥ 0.8, strength ≤ 0.4. Drop if it costs frames. Honor `prefers-reduced-motion` for bloom/shake only.

## Input

Space / click / tap / W / ↑ = flap (edge). A/← left. D/→ right. R or Space on dead = restart. M mute. B collider debug.

Touch (coarse pointer, landscape): left-half drag is a floating analog stick (`strafe` in [-1, 1]); right-half tap flaps. Portrait on a phone shows a rotate overlay and pauses play. Fullscreen is opt-in. Visibility hidden auto-pauses.

## Bends (BENDS mode)

Discrete yaw turns between gates, each ≤ 25°. The bird's heading follows the
conduit: strafe tops out at 7 u/s against 12–23 u/s forward, so a turn you had
to strafe round would be impossible past about 18°. Gameplay stays in straight
path space: collision, gates, orbs, scoring and rewind are unchanged. The
renderer maps path space onto the bent centreline (`render/bend.js`), and
inside an arc the bird slips outward at `SLIP_GAIN·v²·κ`.

Fairness invariants, all tested:

- Slip is capped below strafe.
- A gap holds at most one bend, laid out as lead straight → arc → trail straight.
- The trail is 1.1 s at the fastest speed that gate can be met at.
- No bend in the warm-up gaps.
- Orbs are never placed in an arc.
- A spare's respawn lands before the bend.

## Powerups

Three orb types, pool of 10 (BENDS spawns deeper), recycle at `z > 14`. They sit midway to the next gate at a random X/Y in a disc of radius 2.2. Each type has a generated hero mesh (`public/models/damper.glb` brass gyroscope, `life.glb` med capsule, `shunt.glb` ice reactor) that tumbles in place of the procedural crystal/gimbals once loaded; the colour halo stays at every range so the type reads before the detail does.

- **Damper** (gold chevron): 50% chance per spawned gate that is not the sector's life slot (`ORB_CHANCE = 0.5`). Pickup is permanent for the run: subtract half of `stageDelta(score)` from scroll speed, floored at base 12.
- **Spare life** (green `+`): exactly one per 10-gate sector, at a random gate in that sector. Pickup adds one life. A hit with lives > 1 consumes a spare, rewinds to just inside the last passed gate, and waits for tap-to-resume.
- **Shunt** (ice bolt): 15% chance when an orb is rolled (`SHUNT_CHANCE = 0.15`). Grants five gates of overdrive: each cleared gate scores twice and scroll speed gets `+1.4`; the charge burns down one gate at a time, and burning a spare also dumps it.

## Difficulty

One function `difficulty(score) → { speed, spacing, offset }`. Do not scatter tuning. `stageDelta(score)` is the speed added by that gate.

## Implementation order

1. Vite scaffold, black scene, resize, rAF
2. Hex tunnel pool + scroll + fog + camera
3. Bird + flap/gravity/strafe — empty tunnel
4. Wall collision + death/restart
5. bulkhead spawn, score-on-pass, collision
6. **Playable loop gate.** Tune until 5 is possible and 20 takes attention
7. laser-bar + pylon
8. Theme pass: materials, HUD, crash juice
9. Bloom if fps allows; audio if time
10. Verify: no console errors, restart, best persists, reduced-motion

## Acceptance

- NEW GAME / TUTORIAL hold on jump-to-begin; first flap starts the run
- Idle falls, tap rises, A/D moves, walls and gates kill
- At least two visually distinct hazards in a real run
- Score once per gate; best survives refresh
- Pools recycle; no leak on a 2-minute title idle
- Lit hexagonal conduit, not a default Three.js demo
- ~60 fps at 1920×1080 on this machine

## Non-goals (v2+)

Rotating fan OBB, branching tunnels, shader rain, soundtrack, WebXR, mid-run palette districts.

## Risks

- Strafe without pylons is fake difficulty
- Bloom hides unfair collision — keep `B` debug until deaths feel fair
- Hold-to-flap makes it not Flappy — edge-trigger in `src/platform/input.js`
- Z-fight: inset ribs
- EffectComposer must resize
