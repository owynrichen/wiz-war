# 3D rendering pipeline

How the client draws the board in 3D, and how the 2D board gets the same models. The code is in `packages/client/src`.
For how pieces should look, see [../3d-style-guide.md](../3d-style-guide.md). Effects are covered in
[../fx-audit.md](../fx-audit.md) and [../../specs/003-special-effects/](../../specs/003-special-effects/). The asset
side is in [../art-pipeline.md](../art-pipeline.md).

## Choosing the view

- `viewMode.ts`: `useViewMode()` remembers `2d` or `3d` in `localStorage` (`wizwar.view`), and `?view=2d|3d`
  overrides it. Without WebGL (`webglAvailable()`) the view is always 2D.
- `Game.tsx` loads `Board3D` lazily (`lazy(() => import('./Board3D'))`), so three.js and react-three-fiber only
  download for 3D players. The replay viewer uses the same component.

## Component tree

```mermaid
flowchart TB
  B3["Board3D (default export)"] --> WB["WebGLBoundary: on error, 2D Board plus a notice"]
  B3 --> SU["useSettingUp: modelPlan, preload essentials, 5 s cover"]
  WB --> SC["Board3DScene"]
  SC --> CV["Canvas: shadows unless low, dpr 1 or 1 to 1.5"]
  CV --> PM["PerformanceMonitor: decline sets low, one way"]
  CV --> FXG["CameraShake, FxFlash, Lighting, ShadowCache"]
  CV --> BRD["Sector tiles, Table, Dice, TablePiles, TableDressing, Homes"]
  CV --> NF["NearFade: Columns, PrintedWalls, EdgePiece"]
  CV --> PCS["Portals, Squares, ObjectPieces, Treasures, Wizards"]
  CV --> PA["PlayArea: LifeDial and TableCard per player"]
  CV --> EFF["Effects: fxFor log events to FxView"]
  CV --> AMB["Ambience: Fog, Flood. Auras"]
  CV --> CAM["useCamera rig (Camera3D)"]
```

- **State in, scene out**: `Board3D` gets the same props as the 2D `Board`: the player's `GameView`, `highlights`,
  `moveSquares`, `me` and `onTarget`. Every piece is drawn from the `GameView`. Clicks on squares, edges, wizards,
  treasures and objects call `onTarget`, the same as in 2D (`useGameInteraction.ts`).
- **Units**: 1 unit is one square. Board x maps to x and board y maps to z. Origins sit at the base centre, and +Z
  faces forward.
- **Glide**: `useGlide` moves wizards smoothly between squares, turning first (`TURN_SPEED`, `TURN_FIRST`).
  Jumps longer than `TELEPORT` (4) squares snap. Live positions go in `livePos` for the camera.

## Models

```mermaid
flowchart LR
  MAN["art manifest (engine artFor)"] --> URL["modelUrl(id)"]
  URL -- none --> SI["procedural stand-in"]
  URL -- url --> MB["ModelBoundary + Suspense, stand-in as fallback"]
  MB --> G["Gltf (lazy chunk): useGLTF with meshopt"]
  G --> PREP["modelPrep: preparePiece, applyLook, metal environment"]
  G --> ANIM["useAnimations: resolveClip, LOOPING, walk timeScale"]
  G --> DRV["driven nodes: hinge, seal, pointer, flame, portal spin, wall energy"]
  G --> FADE["Fader: crossfade from the stand-in in 0.4 s"]
  MB -- "load error" --> SI
  URL -- "many static copies" --> GI["GltfInstances: one instanced draw per part"]
```

- `Model3D.tsx`: `Model` shows the stand-in until the model loads, and keeps it if loading fails.
  It's keyed by URL, so a transformation starts a fresh animation player. `ModelInstances` handles printed walls and
  columns. `preloadModels(ids)` warms the loader.
- `modelPrep.ts` holds the conventions shared with the 2D renders:
  - Materials: `team` takes the player colour. `sector-glow`, `-a` and `-b` take the sector's glow (front and back).
    `portal-energy` and `rune-glow` glow, and `wall-energy` is translucent crystal.
  - Nodes: kit parts (`<slot>-<variant>`, `chest-<style>`, `sack`) show only when chosen. `crack-n` and `whole-n` show
    damage stages, and `face-real` is a revealed trap.
- `animation.ts`: the clip list from `data/art/clips.json`. `REQUIRED` and `OPTIONAL` clips, `FALLBACK` chains that end
  at `idle`, and `clipForEvent` (log event to wizard clip). A walk cycle covers one square at `WALK_SPEED` 3.5 squares
  a second.
- `pieceModels.ts` decides which model and look a piece gets. It covers wizard forms and looks, objects and traps
  (real only to their owner), wall damage models, door swing direction, sector glow colours and treasure placement.
  The 2D board uses it too.
- **Loading order** (`matchModels.ts`): `modelPlan(view, me)` splits the models into `essential` (pieces on the
  board) and `later` (likely arrivals, then the rest). `useSettingUp` covers the board with "setting up the table"
  until the essentials are fetched or 5 s pass. After that it hands the cached files to the loader and loads `later`
  when the browser is idle.

## Effects

```mermaid
sequenceDiagram
  participant V as "GameView (new state)"
  participant E as Effects
  participant F as fxFor
  participant X as "FxView / Fx3D / SpellFx"
  V->>E: view changes
  E->>E: events with seq after lastSeq, old events skipped on join
  E->>F: each event
  F-->>E: Fx list, such as bolt, lightning, ring, pillar, number
  E->>X: mount, keeping at most 24
  X->>X: own timeline in useFrame, shake, flash, moment events
  X-->>E: done, then removed
```

- `Fx3D.tsx` is the toolkit: flipbook sprites, `shake`, `flash` and `fxEvents` named moments for sound. It honours
  `fxQuality.low` and `reducedMotion`, and `?fxslow=N` slows effects down.
- `Spells3D.tsx` draws lasting spells from state (Fog, Flood, Dust Cloud, Wall of Fire) and one-shot `Erupt` bursts.
- Camera instant replay (`Camera3D.tsx`) re-sends a key moment's events through `onReplayFx`.

## Camera

`Camera3D.tsx` (`useCamera`) has presets that frame the board with every play area, plus bounded panning and
per-player views (`cameraBus.focusPlayer`). It caps travel speed and can replay key battle moments
(`keyMoments.ts`) in slow motion.

## Performance and fallbacks

- **Adaptive quality**: `?quality=high|low` pins the quality. Otherwise touch devices and devices with 4 cores or
  fewer start low (no shadows, dpr 1). `PerformanceMonitor` switches to low when the frame rate drops and never
  switches back, because toggling shadows recompiles shaders.
- **ShadowCache**: `shadowMap.autoUpdate` is off. Each frame hashes the world matrices of the visible shadow casters
  at two precisions, and the shadow map is redrawn only when they change (coarse every 3 or more frames, fine every 6
  or more). A still board skips the shadow pass.
- **Steady light count** (`LightBudget.tsx`): three.js builds the point-light count into every lit shader, so an
  effect's light arriving or leaving recompiled the whole board. Dark stand-in lights keep the count fixed (it only
  ratchets up, to the busiest moment so far, starting 4 above the board's own).
- **Shader warm-up** (`ShaderWarmup.tsx`): once the table is set up and the browser is idle, `compileAsync` builds the
  shaders of the whole board (in view or not), the likely arrivals (`modelPlan(...).later`, prepared as the board
  prepares them), the effects' models and the plain material shapes effects use, against the board's lights and fog.
- **Texture cap** (`textureBudget.ts`): low quality shrinks textures over 1024 px (sector boards, table wood, artifact
  atlas) once, on load. Resizing rather than block compression keeps the painted look.
- **Card faces** are PNG-encoded with `toBlob` (off the main thread) into object URLs, not `toDataURL`.
- **Instancing** for printed walls and columns. `NearFade` dissolves walls, doors and columns near the
  first-person camera, rechecking once a second.
- **Failures**: `WebGLBoundary` swaps in the 2D board when WebGL throws. A lost GPU context hides the canvas, which
  stays mounted, and shows the 2D board.
- `?debug3d` exposes the last click target and the clickable squares for e2e tests (`packages/client/e2e/camera.mjs`).

## 2D board: top-down renders

```mermaid
flowchart LR
  B2["2D Board piece"] --> UT["useTopDown"]
  UT --> K["topDownKey: url with ?v= revision, look, stage, swing, size"]
  K --> MEM{"in memory?"}
  MEM -- yes --> IMG["object URL"]
  MEM -- no --> IDB{"in IndexedDB wizwar-topdown?"}
  IDB -- yes --> IMG
  IDB -- no --> TD["topDown.ts (lazy): one offscreen renderer, priority queue"]
  TD --> PREP2["same modelPrep as 3D"]
  TD --> PNG["PNG blob, saved, 30-day expiry"] --> IMG
```

The 2D view draws each modelled piece as an image of its model seen from straight above. Doors and portals are seen
at `UPRIGHT_TILT`. The images are rendered in the browser, so the 2D and 3D views always match. three.js loads only
when an image is missing from the cache.

## Measurements and budgets (wiz-war-8ew.47)

`packages/client/e2e/perf3d.mjs` plays a 4-player AI match in 3D at phone (390x844 @3x, low), tablet (820x1180 @2x,
low) and desktop (1440x900, high) sizes and reports frame times (median, p95, max, frames over 50 ms), draw calls,
triangles, lights, shader programs and frames that built new ones, renderer memory plus a texture-MB estimate, and
load time and bytes. `GPU=1` runs it headed on the real GPU; `PROGRAMS=1` names the new shaders, `LOAF=1` lists long
frames with their scripts, `TEXLIST=1` lists every texture. `e2e/perf-shots.mjs` takes the visual-parity shots
(Top and Angled, desktop and phone, fixed start; before/after on the share at `review/perf/`).

Default scene (vignette-layer focus, full artifact piles); software GL numbers are throttled 4x and vary by game:

| | before | after |
| --- | --- | --- |
| Phone texture memory (estimate) | 242 MB | 114 to 124 MB |
| Tablet texture memory | 244 MB | 125 MB |
| Desktop texture memory (high, unchanged) | 250 to 335 MB | 210 to 280 MB |
| Draw calls / triangles (all profiles) | 245 to 265 / 85k to 96k | 255 to 300 / 90k to 98k |
| Real GPU desktop, AI playing: p95 frame | 233 ms | 18 to 66 ms |
| Real GPU desktop, AI playing: worst frame | 2.6 s | 0.2 to 0.85 s |
| Real GPU desktop, AI playing: frames over 50 ms in 20 s | 51 | 14 to 45 |
| Real GPU desktop: idle | 60 fps | 60 fps |

What was left: frames of 60 to 130 ms while the AIs play are the render loop itself (draw-call and uniform cost
plus texture uploads), not compiles; a quality drop to low mid-match still recompiles every shader (shadows off)
once. Load is about 1 s to canvas with models cached (3 to 6 MB of models, under 1 MB of board textures).

Budgets (`BUDGET=1`, run in CI after the 3D play test and in `tools/e2e-all.mjs perf3d`): phone and tablet 330 draw
calls, 130k triangles, 140 texture MB, 14 lights; desktop 360 calls, 130k triangles, 360 MB, 14 lights. Frame times
under software GL swing with machine load, so they are reported, not budgeted.

Not done yet (follow-ups): KTX2/Basis textures (needs `toktx` in the export pipeline and the transcoder shipped with
the client), wizard LODs, merging the remaining per-piece meshes, sector culling and render-on-demand.
