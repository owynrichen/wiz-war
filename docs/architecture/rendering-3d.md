# 3D rendering pipeline

Last reviewed: 2026-12-02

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

`Camera3D.tsx` (`useCamera`) returns the camera bar (in the game's Camera floating panel) and the rig. The maths is
pure and unit tested in `cameraFraming.ts` (`test/camera.test.ts`).

- **Presets** (`top`, `angle`, `follow`, `first`, keys 1 to 4, remembered in `localStorage`): `tablePoints` collects
  the board and every play area (cards, life dial), and `fitPose` fits them to the viewport with an inset for the
  hand. `playerPoints` and `cameraBus.focusPlayer` (used by the side panel, which doesn't load three.js) frame one
  player. Panning is bounded (`panBounds`, `clampTarget`); motion is `smoothDamp` with a capped speed.
- **First person**: eyes at `EYE_H` over the wizard (yours, or the active one when spectating or out), facing
  `facingYaw` (last step or the nearest opponent), pitch clamped to `PITCH_MIN..PITCH_MAX`; Q and E turn, dragging
  looks. The wizard being looked through is hidden (`firstPerson.hide`) and `NearFade` dissolves walls, doors and
  columns near the camera. A self-target button appears when casting on yourself (`selfTarget.ts`).
- **Click versus drag** (`pointerGesture.ts`, wiz-war-8ew.45): a press that moves less than `dragThreshold` (6 px
  mouse, 9 pen, 12 touch) is a click: it reaches the board and any tiny orbit or pan it caused is undone. Past it,
  or with two fingers, it is a drag (orbit, pan or first-person look) and the click that follows is dropped
  (`Board3D.tsx` checks `gesture.dragged`). Sequence: [sequences.md](sequences.md#first-person-click-versus-drag).
  Tested by `e2e/clicks.mjs`.
- **Instant replay** (`keyMoments.ts`): key battle events (hits, deaths, big spells) give a `KeyMoment`. With
  `graphics.autoReplay` on, or on request, the camera glides to a `cinematicPose` from caster to target, scales the
  scene clock by `REPLAY_SLOW` (0.35) through `timeScale` (every clip and effect reads the patched `clock.getDelta`),
  calls the audio facade's `setTimeScale` so sound slows too, re-sends the moment's events via `onReplayFx`, then
  returns. The camera itself runs on real time. Sequence: [sequences.md](sequences.md#instant-replay-with-slow-motion-and-audio-time-scale).
- **Audio listener**: the camera's world matrix is passed to `setListener` whenever it moves, for positional sound.
- `?debug3d` exposes the camera for `e2e/camera.mjs` (smoothness, framing at three sizes, first person, replay).

## Focus and the table

- **Focus** (`FocusLight.tsx`, `focusShader.ts`, wiz-war-8ew.50): beyond the board, play areas and piles the table
  falls off. Modes: `spotlight` (a warm pool, darkness beyond), `vignette` (fade to the scene colour), and the
  default `vignette-layer` (the table fades to transparent over the page's painted background, which needs an alpha
  canvas fixed when the canvas is created, so it is only offered when it is the starting mode; low quality falls
  back to `vignette`), or `off`. No extra lights: every built-in material gets a world-position rounded-rectangle
  falloff injected with `onBeforeCompile`, sharing one set of uniforms, so switching is free. Tuning
  `focusStart`, `focusWidth`, `focusCurve` (defaults 0, 10, 1.8). Set from `graphics.focus*` or the URL
  ([settings.md](settings.md)).
- **Table** (`Tabletop3D.tsx`): the wooden table (`graphics.table`: oak, walnut, inlay), lamp lighting, thrown dice,
  life dials.
- **Card piles** (`TablePiles.tsx`, `pileLayout.ts`): the deck and discard grow and shrink with the game, beyond the
  board corner farthest from every home; cards slide to the drawing player or the discard.
- **Table dressing** (`TableDressing.tsx`, `dressingLayout.ts`, wiz-war-8ew.40): a candle, coins, spellbook,
  teacup, dice tray, scroll and gems at real-world size round the board edge, plus a marker in each player's colour,
  kept clear of the board, play areas, dials and piles.
- **Artifact piles** (`artifactKit.ts`, `dressingLayout.ts`, wiz-war-8ew.43): one model, `assets/models/artifacts.glb`,
  holds every magical artifact as a node `artifact-<name>` on one atlas (`data/art/artifact-kit.json`). Piles are
  placed outside a clear ring (`ARTIFACT_CLEAR` 1.5 squares) at `PILE_SPACING` 0.5 with up to `PILE_BUDGET` 90
  pieces, small ones stacked on tomes and maps, and drawn instanced (`GltfInstances`). `?piles=ring:1.5,spacing:0.5,budget:90`
  tunes it.

## Performance and fallbacks

- **Adaptive quality**: the `graphics.quality` setting (auto, low, high; `?quality=` overrides it for the page) pins the quality. Otherwise touch devices and devices with 4 cores or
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

## Exploration: painterly rendering (wiz-war-8ew.48)

A prototype, off by default, to bring the 3D board closer to the painted cards, the fx flipbooks (a Kuwahara look) and
the parchment UI. Owyn picks a direction before any production work. `?paint=<mode>` loads `PaintPass.tsx` lazily
(its own 5 KB chunk; `paintFlag.ts` is the only eager part); `?paint=off` mounts it doing nothing, and Ctrl+Shift+P
cycles the modes (temporary dev toggle; `window.__wizwarPaint.set(mode)` for scripts). Low quality never mounts it.

```mermaid
flowchart LR
  S["scene minus crisp layer"] --> RT["multisampled half-float target + depth texture"]
  RT --> T["structure tensor (kuwahara, hybrid)"] --> K["anisotropic Kuwahara, 8 sectors"]
  RT --> F["final uber shader: uMode, tone map, sRGB"]
  K --> F
  F --> C["canvas: premultiplied colour + scene depth"]
  C --> L["crisp layer (labels) drawn on top, depth-tested"]
```

- **How it fits**: a `useFrame` at priority 1 takes over rendering. Each pass is one shader with the mode as a uniform,
  so switching modes never compiles anything; the three programs compile on mount. Materials are untouched, so the
  focus patch, `LightBudget` and `ShaderWarmup` behave as before. No post-processing library: three's own render
  targets and full-screen quads (nothing added to the 3D board chunk).
- **Crisp things**: the HUD, cards and prompts are DOM and never filtered. In-scene `Label3D` sprites go on
  `PAINT_CRISP_LAYER` (2) when `?paint` is on and are drawn after the filter, depth-tested against the scene depth the
  final pass writes (`gl_FragDepth`). The raycaster also sees layer 2.
- **Alpha**: the scene target holds the same premultiplied colour the vignette-layer canvas gets; the final pass
  unpremultiplies, paints, and writes premultiplied colour, so transparency outside the play area survives.
- **Modes**: `kuwahara` (structure tensor, then the polynomial-weighted anisotropic filter, radius 4, or 6 at half
  resolution when the canvas is over 1.25 device pixels per CSS pixel; `?paintHalf=0|1` overrides), `paper`
  (brushstroke smear along a slowly turning direction, paper grain and canvas weave, weaker on edges), `toon` (four
  soft luminance steps tinted by a painted ramp, ink edges from depth and luminance), `watercolour` (edge darkening,
  granulation in the darks, bleed toward a blur and paper colour, a UV wobble that holds still under reduced motion),
  `hybrid` (Kuwahara, light paper grain, soft depth ink).
- **Tools**: `e2e/paint-shots.mjs` (every mode in Top, Angled, Follow, a wizard close-up, an effect replay, GIF and
  strip of two modes, contact sheet; on the share at `review/paint/`), `e2e/paint-gpu.mjs` (GPU time of the scene
  and of the paint passes from `EXT_disjoint_timer_query_webgl2`), and `PAINT=<mode> QUALITY=high` for `perf3d.mjs`.

GPU time of the paint passes on the dev Mac (real GPU, Angled view, high quality):

| Mode | phone 561x1002 | desktop 1304x722 | desktop 2x 1956x1083 (half-res Kuwahara) |
| --- | --- | --- | --- |
| off (scene alone) | 6.4 ms | 8.4 ms | 10.7 ms |
| kuwahara | 5.5 ms | 14.1 ms | 11.6 ms |
| paper | 0.7 ms | 1.1 ms | 1.7 ms |
| toon | 0.6 ms | 0.9 ms | 1.4 ms |
| watercolour | 1.4 ms | 2.1 ms | 2.8 ms |
| hybrid | 5.9 ms | 14.3 ms | 12.1 ms |

Draw calls rise by the three pass quads and the label pass (perf3d phone 251 off, 257 to 293 painted); no shader
compiles while switching. Frame medians stay at 16.7 ms at vsync for every mode, but Kuwahara and hybrid double the
GPU frame on desktop, so frames over 33 ms show up while the AIs play.

Recommendation: **hybrid**, with the Kuwahara cut to radius 3 at half resolution (estimated 3 to 5 ms) on high
quality, and **paper** (about 1 ms) as the cheaper tier for weaker high-quality devices; low stays off. Kuwahara is
what makes the board read like the flipbooks and cards; paper and toon alone look like filters over a 3D render.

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
