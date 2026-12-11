# Hero models — 3D asset manifest

The models ship from `public/models/`; this manifest lives outside `public/`
so the build does not serve it.

Generated with the 3D generation tool (Pro, GLB) from session concept renders.
Procedural geometry stays as the fallback and owns every exact opening
(hole, laser band, pylon edge); a hero dresses that opening and never
covers it. Collision, layout and sparks are unchanged (`gates/kinds.js`).

| File                | Gate types           | What it is                                                                                                                                                            | Placed at                                                                                                                                                                 |
| ------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gate-bulkhead.glb` | bulkhead, sled       | Hex blast-door hatch frame: chamfered rectangular hatch surround, corner lock dogs, hydraulic housings, conduit pipes, ice emissive trim. Centre opening stays empty. | Hatch centre (`hole.x/y`); sled copy rides the hatch in X                                                                                                                 |
| `gate-laser.glb`    | laser-bar, laser-col | Laser emitter rail: long industrial bar, emitter nozzle row, magenta glowing cores, cable conduits, end caps.                                                         | Gap edges (`gapY`/`gapX`); column copy rolled 90°                                                                                                                         |
| `gate-pylon.glb`    | pylon                | Conduit pylon monolith: tapered slab, sodium emissive edge bus, hazard chevrons, wall brackets, pipe runs.                                                            | Gap-side edge on the collider edge (`edge`), quarter-turned so a broad face shows and the edge bus faces the gap; a right-hand pylon is the same mesh half-turned about Y |

## Shipped files

The tool exports about 12 MB per model: two lossless 2048x2048 PNG textures
plus a third 2048x2048 PNG that no texture references. The shipped files match
the orb heroes (`damper.glb`, `life.glb`, `shunt.glb`) instead: the unreferenced
image is dropped and the base colour and normal maps are 1024x1024 JPEG
(quality 90), embedded in the GLB. No extensions, so the plain `GLTFLoader`
reads them. Geometry is the export's, byte for byte: one node with no
transform, one primitive, one double-sided material, positions, normals,
tangents, UVs and indices untouched. `hero.js` hardcodes facts about these
shapes (sizes, `BULKHEAD_OPENING`), so a re-export must be repacked the same
way and re-measured.

| File                | Vertices | Indices | Textures (base colour, normal) | Size    | Export size |
| ------------------- | -------- | ------- | ------------------------------ | ------- | ----------- |
| `gate-bulkhead.glb` | 19,374   | 96,096  | 2 x 1024x1024 JPEG             | 1.71 MB | 12.36 MB    |
| `gate-laser.glb`    | 21,401   | 108,840 | 2 x 1024x1024 JPEG             | 1.84 MB | 11.78 MB    |
| `gate-pylon.glb`    | 24,862   | 128,226 | 2 x 1024x1024 JPEG             | 1.97 MB | 11.67 MB    |

Theme: cyberpunk service conduit — graphite gunmetal, sodium `#e8a030`,
magenta `#ff2a6d`, ice `#3de0ff` (see `src/config/theme.js`).
Loader: `src/world/gates/hero.js`; slots: `src/world/gates/slot.js`.
The fetch waits for the page to be idle and is skipped on the lowest quality
rung. A failed, skipped or pending load keeps the procedural gate; a model that
lands mid-run dresses the live gates in place without touching gameplay state.

## Tunnel heroes

Generated the same way and repacked as above (unreferenced image dropped,
base colour and normal maps at 1024x1024 JPEG quality 90). They dress only
the conduit's detail props; the bend-sliced plates, ribs, and strips stay
procedural, and scroll, recycle rolls, and collision are unchanged.
Loader: `src/world/tunnel-hero.js`; placement: `src/world/tunnel.js`.

| File                  | Prop   | What it is                                                                                             | Placed at                                                          |
| --------------------- | ------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `tunnel-panel.glb`    | panel  | Wall service panel: vent grille, bolted hatch, ice LED strip, sodium indicators, cable socket.         | The panel stand-in's spot on a wall face; rides its recycle reroll |
| `tunnel-gantry.glb`   | gantry | Gantry crossbar: top cable conduits, two ice light housings underneath, sodium end stripes, end caps.  | Merged into a six-face ring at the gantry ring's radius and depth  |
| `tunnel-junction.glb` | cable  | Cable junction housing: ribbed glands on the through cables, side pipe, ice status ring, sodium light. | On the segment's cable run, cables turned onto the conduit axis    |

| File                  | Vertices | Indices | Textures (base colour, normal) | Size    |
| --------------------- | -------- | ------- | ------------------------------ | ------- |
| `tunnel-panel.glb`    | 29,460   | 152,556 | 2 x 1024x1024 JPEG             | 2.14 MB |
| `tunnel-gantry.glb`   | 9,000    | 43,440  | 2 x 1024x1024 JPEG             | 0.91 MB |
| `tunnel-junction.glb` | 10,958   | 61,596  | 2 x 1024x1024 JPEG             | 0.99 MB |
