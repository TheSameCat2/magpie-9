# MAGPIE-9 — module map and conventions

Read this before changing code. `PLAN.md` holds the design rails and feel
numbers; this file says where things live and how they fit together.

## Layers

Dependencies point downward only. A module may import from its own layer or
any layer below it, never above.

```
main.js                bootstrap and the frame loop
game/                  state machine + rules             (imports everything below)
hud/                   DOM overlay                       (config, lib, platform)
world/  audio/         Three.js scene objects, WebAudio  (config, lib, render)
render/                renderer, materials, shaders, postfx, quality
platform/              browser edges: input devices, fullscreen, visibility
config/  lib/          numbers and pure helpers          (import nothing above)
api/                   Vercel functions; may import config/ and lib/ only
desktop/               Electron shell; loads dist/, never imports src/
```

## Where things are

### `src/config/` — every tunable number

| File          | Holds                                                                     |
| ------------- | ------------------------------------------------------------------------- |
| `theme.js`    | `THEME` palette. Mirrored as CSS variables in `styles/base.css`.          |
| `world.js`    | Conduit dimensions, bird hull size, `CAMERA`, `RECYCLE_Z`, fog density.   |
| `bird.js`     | Flight feel: gravity, flap impulse, vy clamp, strafe accel/damping.       |
| `rules.js`    | Gameplay: speeds, spacing, sectors, orb odds, `difficulty()`, run floors. |
| `tutorial.js` | Tutorial-mode overrides for speed, gate order, and orb order.             |
| `fx.js`       | Spark colour ramp per sector, `sparkPhase()`, afterburner score.          |
| `bends.js`    | BENDS: turn angle/length clamps, lead/trail straights, slip, `rollBend`.  |
| `audio.js`    | Soundtrack level, the crash duck, and the volume-channel step.            |

Shared with the API: `rules.js` is imported by `api/scores.js` to reject
impossible times, so keep it free of browser globals.

### `src/lib/` — pure helpers, no DOM, no Three.js

`math.js` (`clamp`, `damp`, disc/sphere sampling), `centreline.js` (the bent
conduit table: layout, `fillIdentity`, `bendPoint`), `rng.js` (seeded Mulberry32 shared
with the server for daily courses), `time.js` (`utcDay`, `formatTime`),
`storage.js` (every `localStorage` key, with safe fallbacks).

### `src/platform/`

`input.js` flattens keyboard + pointer into per-frame edges (`flapEdge`,
`navEdge`, `strafeEdge`, …) plus continuous `strafe`; the game reads them in
`update()` and `main.js` calls `endFrame()`. `screen.js` wraps fullscreen,
orientation, visibility, and PWA detection behind one `onChange`. `shell.js`
folds the native shell's focus bridge into the same hidden/held path.

### `src/render/`

`scene.js` builds renderer, camera, and lit scene. The scene does not walk its
graph each frame: dynamic world roots keep their own `matrixWorld` current and
the camera is refreshed directly. A forced `scene.updateMatrixWorld(true)`
rebuilds from local matrices, so keep those local matrices current too.
`uniforms.js` holds the
`UNIFORMS` object every shader material shares by reference (`uTime`,
`uScroll`, `uKick`, `uBend`); the game loop writes them once per frame.
`bend.js` is the vertex-side conduit bend: `BEND_GLSL` for the custom shaders
and `bendMaterial` for built-in materials. Every world vertex shader goes
through it; a straight table is the identity. World shaders read the model
transform as `BEND_MODEL`, never `modelMatrix`, so they work on instanced
batches too. `instancing.js` draws pooled props that share a geometry and a
material as one `InstancedMesh`: the pool places plain `Object3D` stand-ins
as it would meshes, and the batch packs the visible ones every time the scene
renders. `textures.js`
draws procedural canvases; `materials.js` turns them into Three materials;
`shaders.js` is GLSL; `postfx.js` is the multisampled scene pass, bloom and
the screen grade; `quality.js` is the DPR/bloom/MSAA ladder and the governor
that steps down on slow frames.

### `src/world/`

Each file is a factory that adds pooled meshes to the scene and returns a
small API (`reset`, `scroll`, …). Tunnel parts and the gate parts that share
a unit geometry (rims, clamps, pistons, slabs) are instanced stand-ins; give
a new pooled prop a batch too unless it needs its own geometry, its own
uniforms, or a mirroring negative scale. `magpie-rig.js` normalises and
procedurally skins the generated cyber-magpie (`public/models/cyber-magpie.glb`);
`bird.js` streams it in behind the procedural bird, which stays as fallback.
`wing-flex.js` is the wing stroke as a pure, tested
spring chain (shoulder kick, elbow/wrist lag and air-load bend, upstroke fold);
both birds read its pose. `collision.js` is pure and tested. `bends.js` is the BENDS arcs as pure
data (no meshes): scroll, `curvatureAt`, and `sample` into `UNIFORMS.uBend`.
Gameplay stays in straight path space; only the renderer bends. `gates/`
is split into `kinds.js` (one descriptor per hazard: layout, collision, spark
shapes, colour), `layout.js` (spawn policy: `pickGateType`), `geometry.js`
(shared buffer geometries), `slot.js` (per-slot mesh wiring), `hero.js`
(generated GLB heroes in `public/models/gate-*.glb` that dress each opening;
the procedural parts stay the fallback and own the exact hole/gap/edge), and `index.js`
(the pool: spawn, scroll, hit test, celebrate). The heroes are fetched once
the page is idle, and not at all on the lowest quality rung (`main.js` passes
`wantHeroes`). One that lands mid-run dresses the live gates where they stand:
`installGateHero` changes what is drawn, never `scored`, the pass effects, the
collider or a sled's swing. `docs/models/manifest-3d.md` describes the files
and how they are repacked. Add a hazard by adding one
entry to `GATE_KINDS` and one mesh builder to `slot.js`; the completeness
test fails until both exist.

### `src/audio/`

`graph.js` owns the lazily created `AudioContext`, master gain, the effects
bus, and the wet bus; `oneshots.js` makes tones and noise bursts; `music.js`
streams the soundtrack into the master bus; `hum.js` is the proximity hazard
hum. `index.js` composes them into the game-facing API (`flap`, `gate`,
`crash`, `setVolume`, …).

### `src/hud/`

`index.js` composes one panel per file and shares a tiny state record
`{ scene, inputMode, gameMode, held }` that `chrome.js` reads in `refresh()`
to decide what chrome is visible. `copy.js` is pure text (menu items, pause
copy, end-of-run titles) and is tested. `dom.js` has the helpers (`byId`,
`onPress`, `retrigger`). Panels: `readouts` (score, best, lives, speed,
toast), `screens` (menu, end card, entry, credits, scores, settings, lessons),
`overlays` (pause card, respawn, rotate), `help` (field manual modal),
`touch` (stick + tap ring).

### `src/game/`

| File            | Role                                                                                    |
| --------------- | --------------------------------------------------------------------------------------- |
| `index.js`      | `createGame`: scene state machine, in-run events, frame `update()`.                     |
| `run.js`        | Per-session numbers and scoring rules (`clearGate`, `engageShunt`, `spendLife`).        |
| `hold.js`       | Every way a run freezes: jump-to-begin, pause menu + countdown, lesson, rotate, hidden. |
| `spawner.js`    | Fills the horizon with gates and drops orbs per mode; lays out BENDS gaps.              |
| `sparks.js`     | Per-frame gate-edge sparks in the sector colour and the afterburner ramp.               |
| `scoreboard.js` | Board cache, SCORES screen painting, initials entry, submit.                            |
| `camera.js`     | Follow/bank/shake/FOV rig.                                                              |
| `clock.js`      | Wall-clock run timer that excludes holds.                                               |
| `challenge.js`  | Deterministic daily course from a seed.                                                 |
| `board.js`      | Pure ranking + initials entry state machine.                                            |
| `api.js`        | fetch wrappers for `/api/run` and `/api/scores`.                                        |

Scene names: `menu | credits | scores | settings | playing | respawn | dead | entry`.
Modes: `run | bends | tutorial | challenge`; `run` and `bends` each have a board and a best.
Help is a modal, not a scene. Pause is a hold inside `playing`, not a scene.

### `src/styles/`

`main.css` imports the rest in order. `base.css` has the tokens, resets, and
the shared `#hud button` rule; add per-button styling in the file for that
area rather than repeating cursor/font/focus rules. `media.css` is last so its
breakpoints win.

### `desktop/`

Electron shell. It is not an npm workspace and it is not part of the Vercel
deploy. `npm install` at the repo root must not install Electron; only
`npm install` inside `desktop/` does.

The shell serves the Vite build from `desktop/renderer` (a copy of `dist/`)
on `magpie://app`. It does not import game code. Game code must not import
`desktop/`. The only bridge is `window.magpieDesktop`, injected by
`desktop/src/preload.cjs`:

```js
{ desktop: true, apiOrigin: string, onFocus(callback) }
```

`onFocus` is the only function. It calls back with a boolean when the native
window blurs or focuses (Cmd-Tab does not hide the document). `src/platform`
folds that into `screen.hidden`, so the existing hold and `audio.suspend()`
run. Do not expose `ipcRenderer`.

`apiOrigin` is the origin the shell proxies `/api/*` to. A packaged build
uses `https://magpie.nradavies.com` when `MAGPIE_API_ORIGIN` is unset. An
unpackaged shell leaves it empty in that case and answers
`503 { error: 'BOARD OFFLINE' }`. The variable, when set, is an https origin,
or http on loopback. Relative `/api/*` fetches stay relative. Do not prefix
API URLs in the game to "help" the shell — that skips the proxy and hits CORS.

A desktop change may touch `desktop/` and, when the seam needs a new field,
`src/platform/`. It may not touch `src/render/`, `src/world/`, or the numbers
in `src/config/`.

### `api/`

`run.js` issues HMAC tokens (run, bends, challenge); `scores.js` reads and writes boards. `_lib/`:
`http.js` (responses), `redis.js` (client + rate limits + nonce claim),
`token.js` (sign/verify), `board.js` (zset encoding, `writeScore`),
`initials.js` (normalise + blocklist).

## Conventions

- Factories, not classes: `createX(deps) → { methods, getters }`. Pass
  collaborators in; do not reach for globals except `UNIFORMS`.
- Numbers live in `config/`. If you type a literal that means something
  (a speed, a distance, a chance), name it there or as a module constant.
- Hot path: no per-frame allocation. Pools reuse `out` arrays (`passedGates`,
  `collectedOrbs`) and scratch objects (`burst`).
- Comments explain intent or a trap, never what the next line does.
- `npm run bench` drives the real game, world, and post chain headless for a
  few thousand frames and prints CPU time for `game.update()` and three's
  render work, plus draw calls and WebGL calls per frame. The WebGL context
  is a no-op stub, so it measures the CPU side only; compare before and after
  on one machine. GPU cost (fill rate, bloom, shader work) still needs the
  browser profiler.
- Tests: `node:test`, placed beside the source as `name.test.js`. Pure
  modules get direct tests; `game.test.js` drives `createGame` with stubs.
  `architecture.test.js` enforces the layer rules above and
  `hud/markup.test.js` keeps the HUD's ids honest. Run `npm test`,
  `npm run lint`, `npm run typecheck`, `npm run build`, `npm run size`, and `npm run format:check`
  before you call a change done. CI runs all six. `npm run size` holds each built chunk to a gzip budget in
  `scripts/check-bundle-size.js`; raise one only in the change that needs it.
- `three` builds into its own `three-<hash>.js` chunk (`vite.config.js`) so a
  game deploy does not invalidate a returning player's cached copy of three. `npm install` installs a pre-push hook that runs format check, lint, and tests.
- Types: `npm run typecheck` runs `tsc` over `src/` (tests excluded) in
  plain-JS mode against `@types/three` (pinned to the `three` version) and
  the DOM library. Nothing is emitted. Where inference falls short, add a
  JSDoc `@param`/`@returns`/`@type`, not a rewrite. Browser APIs the game
  feature-detects but the DOM library lacks (WebKit fullscreen,
  `navigator.standalone`) are declared in `types/browser.d.ts`. Upgrade
  `three` and `@types/three` together. A JSDoc cast at the start of a
  statement needs a `const`: with no semicolons, a line that opens with `(`
  continues the previous one.
- Formatting is Prettier (`npm run format`); config in `.prettierrc`. Oxlint (`.oxlintrc.json`) is the linter.
- Renaming a `localStorage` key, an API field, or a scene name is a
  cross-layer change: grep for it, and update `README.md` if a player sees it.
