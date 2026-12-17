# 3D rendering pipeline

Last reviewed: 2026-12-17

How the client draws the board in 3D, and how the 2D board gets the same models. The code is in `packages/client/src`.
For how pieces should look, see [../3d-style-guide.md](../3d-style-guide.md). Effects are covered in
[../fx-audit.md](../fx-audit.md) and [../../specs/003-special-effects/](../../specs/003-special-effects/). The asset
side is in [../art-pipeline.md](../art-pipeline.md).

## Choosing the view

- `viewMode.ts`: `useViewMode()` remembers `2d` or `3d` in `localStorage` (`wizwar.view`) once the player
  chooses, and `?view=2d|3d` sets it. With no choice saved the view is **3D** (wiz-war-egf). Without WebGL
  (`webglAvailable()`) or with Settings → Graphics → 3D board off, the view is always 2D.
- `viewHint.ts` + `ViewHintDialog.tsx` (lazy, with its own `viewHint.css` and the strings in `en.settings.json`):
  when a match or tutorial first opens and no view was ever chosen, `lowPerfReasons()` checks the device (a
  software or weak GPU from the unmasked WebGL renderer, `deviceMemory` ≤ 2 GB (4 on phones), ≤ 2 cores (4 on
  phones), Save-Data / `prefers-reduced-data`). On a weak device a one-time dialog offers 2D and shows where to switch
  later (the in-game Menu panel's Board view, Settings → Graphics); the board under it stays 2D until the answer.
  `wizwar.viewHint=shown` makes it once per device; any explicit choice (including `?view=`) skips it. Tests force
  the check with `?deviceTier=low|high`. It only opens on entering play, never on the main menu, so it cannot stack
  with a main-menu tour (wiz-war-hmf). Shown and answered are counted (`wizwar.client.view_hint`,
  `wizwar.ux.viewHint`, see [observability.md](observability.md)).
- If the dialog was never shown and the 3D board struggles in play (a freeze, or 30 frames of 66 ms+ within 10 s,
  `onSlow` in `diagnostics.ts`), a toast offers it (`SlowOffer.tsx`, its own chunk; wiz-war-iyf): "Try 2D?" opens the same dialog over the 3D board
  rather than interrupting a turn. Once a page, and not for 3 days after the toast is dismissed
  (`wizwar.viewHintOffer`); never under browser automation (e2e raises it with `window.__wizwarSlow`).
- `Game.tsx` loads `Board3D` lazily (`lazy(() => import('./Board3D'))`), so three.js and react-three-fiber only
  download for 3D players. The replay viewer uses the same component.

## Component tree

```mermaid
flowchart TB
  B3["Board3D (default export)"] --> WB["WebGLBoundary: on error, 2D Board plus a notice"]
  B3 --> SU["useSettingUp: modelPlan, preload essentials, 5 s cover"]
  WB --> SC["Board3DScene"]
  SC --> CV["Canvas: shadows unless low, dpr 1 or 1 to 1.5"]
  CV --> PM["PerformanceMonitor: a sag lowers dpr and effects, one way"]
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
  MB --> G["Gltf (lazy chunk): useGLTF, extendGltf"]
  G -. "meshopt buffers" .-> W["meshopt.worker (2 module workers)"]
  G --> PREP["modelPrep: preparePiece, applyLook, metal environment"]
  G --> ANIM["useAnimations: resolveClip, LOOPING, walk timeScale"]
  G --> DRV["driven nodes: hinge, seal, pointer, flame, portal spin, wall energy"]
  G --> FADE["Fader: crossfade from the stand-in in 0.4 s"]
  MB -- "load error" --> SI
  URL -- "many static copies" --> GI["GltfInstances: one instanced draw per part"]
```

- **Decoding off the main thread** (`gltfDecode.ts`, wiz-war-cio): every `useGLTF` (and the 2D top-down loader)
  passes `extendGltf`, which gives `GLTFLoader` a meshopt decoder that hands each compressed buffer to a pool of two
  bundled module workers (`meshopt.worker.ts`, same origin, so the CSP's `script-src 'self'` covers them; three's own
  worker option uses `blob:` URLs, which it refuses). Without workers it decodes on the main thread. Textures already
  decode off the thread (`ImageBitmapLoader`); the glTF JSON and building the three.js objects stay on the main
  thread (a few ms per model; moving them would mean rebuilding the scene from transferred buffers).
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
  board) and `later` (what this match is likely to show: traps, damage, the forms and items for cards in hand). Every
  other model loads the first time a piece needs it (wiz-war-5aux); there is no "load everything when idle" tail.
  `useSettingUp` covers the board with "setting up the table" until the essentials are fetched or 5 s pass.
  One request per file: `Gltf.tsx` turns on `THREE.Cache`, `matchModels.warm` fetches through three's `FileLoader`
  (`fetchModelFile`) and the glTF loader finds the bytes (or the in-flight request) there. The 2D view prefetches
  nothing: its top-down renders (`topDown.ts`, one promise per URL) load only the models of pieces on the board.
  `App.tsx` starts the prefetch from the waiting room in 3D only, in idle time and not on Save-Data or a 2g link
  (wiz-war-kj58); the waiting room also imports the `Board3D` chunk then. `FileLoader` takes no `fetchpriority`, so
  low priority here means idle scheduling, not a priority hint.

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

### Rotate Sector: the sector turns (wiz-war-txh.10)

The engine logs a `rotate` event with `{ sector, rot }` when Rotate Sector resolves, and the state is already the
new layout. `sectorSpin.ts` (no three.js) turns that event into one shared spin: the boards draw the new layout
turned back to the old one and ease it round (lift, quarter or half turn about the sector's centre, settle) over
`SPIN_SECS`. Three clockwise quarters play as one back.

- **3D** (`SectorSpin3D.tsx`): `SpinDriver` advances the spin on the scene clock, so replay slow motion and the
  animation speed setting apply, and an instant replay that includes the turn plays it again. The sector's tile,
  doors, created walls, homes, objects, treasures, wizards, creatures, hexes and Prismatic Mist squares
  (`MistMarkers3D.tsx`) each sit in a `Spun` group posed about the centre. The
  sector's inner printed walls and columns move into their own instanced mesh inside a `Spun` group while it turns.
  Only transforms change: no lights, no new materials, so nothing recompiles. Wizards snap to their new square,
  without walking or footsteps, and keep their facing relative to the sector. The camera doesn't move.
- **2D** (`Board.tsx`, `Mist2D` in `MistMarkers.tsx`): the same pieces, creatures, hexes and mist squares included
  (wiz-war-g57v), get a CSS turn (`.sector-spin` in `play.css`, timed from the same numbers)
  about the sector's centre.
- **Reduced motion**: a quick crossfade (`FADE_SECS`). In 3D a dark veil over the sector clears, using the square
  highlights' material. In 2D the pieces fade in.
- **Input**: board clicks on either board are ignored while a spin plays, so nothing acts on a square that is still
  moving.
- **Effects**: the sector's own effect (rune outline, dust, the `rotate` stone-grind sound) plays on the `rotate`
  event, in step with the turn. The cast shows only its circle.
- **Library**: the Library's preview turns a small tile.
- **Test**: `e2e/rotate-sector.mjs` (`rotateSector` suite) covers this.

## Camera

`Camera3D.tsx` (`useCamera`) returns the camera bar (in the game's Camera floating panel) and the rig. The maths is
pure and unit tested in `cameraFraming.ts` (`test/camera.test.ts`).

- **Presets** (`top`, `angle`, `follow`, `first`, keys 1 to 4, remembered in `localStorage`): `tablePoints` collects
  the board and every play area (cards, life dial), and `fitPose` fits them to the viewport with an inset for the
  hand. `cameraBus.setTutorialFocus` (the tutorial's per-step focus: glide to frame it, back after, let go when the player moves the camera; see [tutorial.md](tutorial.md#focus-what-the-guide-talks-about-wiz-war-y5k)) and `cameraBus.projectPoints` (world to screen for the tutorial's rings) are the tutorial hooks. `playerPoints` and `cameraBus.focusPlayer` (used by the side panel, which doesn't load three.js) frame one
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
- **Creature death ghosts** (`creatureGhosts.ts`, wiz-war-fgsk): the engine drops a creature on `creatureDeath`, so
  the client keeps a ghost (last square, kind, controller) for the `death` clip (`clipSeconds('death')`, or a 400 ms
  fade under reduced motion), in 3D (`CreatureGhost3D`, no pick handlers) and 2D (`.creature-ghost`, no pointer
  events). Ghosts expire, are capped at 8 and clear when the log goes backwards (replay seek, reconnect). Tested by
  `packages/client/test/creatureGhosts.test.ts`.
- **Instant replay** (`keyMoments.ts`): key battle events (hits, deaths, big spells) give a `KeyMoment`. With
  `graphics.autoReplay` on, or on request, the camera glides to a `cinematicPose` from caster to target, scales the
  scene clock by `REPLAY_SLOW` (0.35) through `timeScale` (every clip and effect reads the patched `clock.getDelta`),
  calls the audio facade's `setTimeScale` so sound slows too, re-sends the moment's events via `onReplayFx`, then
  returns. The camera itself runs on real time. Sequence: [sequences.md](sequences.md#instant-replay-with-slow-motion-and-audio-time-scale).
- **Audio listener**: the camera's world matrix is passed to `setListener` whenever it moves, for positional sound.
- **Direction cues** (`Cues3D.tsx`, wiz-war-3e3.15): a choice made by direction is drawn on the table as a ghosted
  path from the piece, an arrowhead and the end square to click (the same click-versus-drag rule). `YawTracker`
  writes the camera's yaw on the table into `dirCues.boardView` every frame, so the arrow keys pick the way they point
  on screen (`screenToDir`, to the nearest quarter turn); it resets to 0 when the 3D board goes (the 2D board is
  always seen top up). See [ui-design-system.md](ui-design-system.md#direction-choices-on-the-board).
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
- **Table** (`Tabletop3D.tsx`): the wooden table (`graphics.table`: oak, walnut, inlay), lamp lighting, thrown dice
  (one per engine `die` event, beside the roller), life dials. The big die over the board for every roll is its own
  small canvas, `DiceRoll3D.tsx` ([dice.md](dice.md)).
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
  fewer start low (no shadows, dpr 1). When the frame rate sags mid-match, `PerformanceMonitor` drops the resolution
  to 1x and the effects to their low set, one way, but keeps shadows, the Look and the focus: changing those
  recompiles every shader on the board (a 2 to 3 s hang that made the sag worse). A second sag, or the monitor
  giving up, takes that one recompile and goes fully low, so weak devices still get the cheap tier.
- **Shadows toggle without a hitch** (wiz-war-ce5): on high quality the Canvas always has shadow maps and the lamp
  always casts, so every shader is built with its shadow code once; Settings → Graphics → Shadows only sets the
  lamp's `shadow.intensity` (a uniform) and stops `ShadowCache` redrawing the map. Measured with
  `SHADOW_TOGGLE=1 GPU=1 node e2e/perf3d.mjs` (the worst frame after each flip): before, the first flip took 1684 ms
  (desktop) and 301 ms (phone) building 22 to 23 programs; after, 26 to 28 ms and no new programs, the same as an
  untouched frame. Team pattern rings (`TeamRing3D.tsx`) all use one basic, mapped material, so turning patterns on
  builds nothing new either.
- **Classic Grimoire effects** (wiz-war-420k.18): twelve bespoke spell effects in `SpellFx.tsx` (`sector-slide` … `foe-tint`), built from the shared layers plus a few small pieces (`SlideFrame`, `Veil`, `Hasp`, `Mirror`, `Face`); the seam band takes a `dir` on the cue, which `fxFor` turns into an edge position and yaw.
- **Graphics settings** (Settings → Graphics, [settings.md](settings.md)): `graphics.shadows` and
  `graphics.resolution` (the Canvas `dpr` cap) on top of the tier; `graphics.fpsCap` (30 or 60 caps `FramePacer`,
  below; the frame-rate watch only runs uncapped); `graphics.effects` and
  `graphics.particles` thin the spell effects; `graphics.tableProps` (`TableDressing.tsx`) thins the table dressing;
  `graphics.cameraShake` turns `CameraShake` off; `graphics.board3d` off disables the 3D option (`viewMode.ts`);
  `graphics.cameraView` picks the view a match starts in.
- **Render on demand** (`FramePacer.tsx`, wiz-war-gg6): the Canvas always runs `frameloop="never"` and `FramePacer`
  drives it. Input (pointer, wheel, keys, touch) keeps it at the full rate (or the `graphics.fpsCap`) for 2.5 s, a game
  update (`view.seq`, a sector turn, cues, legal squares, highlights) for 4 s and a moving camera for 0.5 s; anything
  else can call `wake(ms)`. A quiet board keeps its ambient motion going at `IDLE_FPS` (30). Idle frames are left out
  of the frame-time telemetry (`FrameStats`) and the frame-rate watch is unmounted while idle, since both would read
  the idle rate as a sag. `window.__wizwarPace` shows the state. `makeTicker` calls `advance()` with no timestamp, so
  r3f steps the scene by its own clock in seconds (with the animation speed and slow motion from `Camera3D`): every
  clip and effect takes the same wall time at 30, 60 or 120 Hz and across skipped idle frames. Passing rAF's
  millisecond time had set the clock in milliseconds, so animations ran far too fast (`wiz-war-klv`,
  `test/framePacing.test.ts`). r3f stops its clock for `frameloop="never"`, so the ticker starts it (`wiz-war-1a8`:
  without that every `dt` was 0 and model fade-ins, walks and effects froze).
- **Resizing the window** (wiz-war-fzqp): a resize rebuilds the canvas's drawing buffer, the Look's and shadow
  targets and the layout, so frames run long for a moment on any device. Counting them used to raise the stall check
  (8 frames of 250 ms+), which offered the 2D board and "Report a problem" mid-resize, and the frame-rate watch then
  dropped quality, a full shader recompile that froze the board for seconds. Now: the Canvas resizes 150 ms after the
  last resize event (`resize.debounce`), not on every event of a drag; `diagnostics.ts` `noteResize`/`resizing` leave
  frames, freezes and slow reports out until 1.5 s after the last resize (`FrameStats` skips its telemetry too);
  `useResizing` unmounts the frame-rate watch for the same window (it restarts with fresh samples) and wakes the
  board when it ends; `Game.tsx`'s action-bar observer queues one frame at a time and only writes changed CSS
  variables. A frame that throws is caught in `FramePacer` (reported to the diagnostics ring, the loop goes on), so the
  board recovers on the next frame. The slow offer is a toast and the dialog opens only from its button; neither
  stops the render loop. `e2e/resize.mjs` (CI `3d-game`) resizes 20 times mid-match and checks the board draws, a move
  works and no slow report fires while resizing.
- **ShadowCache**: `shadowMap.autoUpdate` is off. Every 45 ms (not every frame: the walk itself cost main-thread time
  on each high-tier frame) it hashes the world matrices of the visible shadow casters at two precisions, and the
  shadow map is redrawn only when they change (coarse after 3 frames and 45 ms, fine after 6 frames and 95 ms: time
  alone redrew shadows every frame on a slow device, counted frames alone too often at the idle rate). A still board skips the shadow pass. It counts its redraws on the renderer (`shadowUpdates`), so
  `e2e/perf3d.mjs` budgets a plain frame's draw calls apart from a shadow frame's (about twice as many).
- **Sector tiles** draw in two calls (the five dark edges, the printed top) instead of a box's six (`sectorTile`).
- **Wizard LODs** (`WizardLod.tsx`, wiz-war-8ew.52): a figure under 110 drawing-buffer pixels tall (checked 4 times a
  second) draws a simplified copy of each mesh: meshoptimizer's simplifier (shipped with three) halves the triangles
  with UV seams locked and at most 1 % error; the copy shares the original's vertex buffers (skinning, UVs, team
  material) and only adds an index list. Close up the full meshes draw. The copies are never disposed (they share
  buffers with the original).
- **Lit squares**: legal and highlighted squares are drawn by two instanced meshes (two draw calls however many are
  lit); each square keeps an undrawn mesh as its pick target.
- **Steady light count** (`LightBudget.tsx`): three.js builds the point-light count into every lit shader, so an
  effect's light arriving or leaving recompiled the whole board. Dark stand-in lights keep the count fixed: it is set
  by the start-up prep (below), once every piece has run a frame, 4 above the board's own but never past 14 lights of
  any kind (`LIGHT_CAP`, the perf budget), and never changes. Past it, the lights furthest from the camera go
  dark. `LightBudget` is the canvas's first child and registers its tracked light class there, because `<Canvas>`
  re-registers every three.js class as it mounts (wiz-war-5d9; see the hang report below).
- **Start-up prep** (`StartupPrep` in `ShaderWarmup.tsx`, wiz-war-av3): the board stays veiled ("Preparing the
  table…") and the canvas draws nothing until the essentials are on the GPU: frames run as usual (camera framing,
  pieces, clicks; `gl.render` only updates world matrices), so the camera has framed the board when it shows. Once the
  table dressing has mounted and the scene's object count holds still, `LightBudget` fixes its count, `compileAsync` builds every shader on the board, the textures upload one per idle
  slice (`initTexture`), and one hidden frame builds what `compileAsync` can't reach (shadow-map depth materials).
  If the pieces haven't settled after 12 s it builds what is there; the veil then holds until that build and upload
  finish (at most 45 s). It used to lift at 12 s mid-build, so a slow GPU linked the rest in its first visible frame:
  the 0.6 s and 9.4 s `Board3D` frames on `+665` when a hand card was tapped early (wiz-war-tk7o). The tutorial
  lights nothing on the 3D board while it is veiled.
- **Late arrivals** (`showWhenCompiled` in `compileFor.ts`, wiz-war-tk7o): after the prep, a model that loads
  mid-match (`Gltf.tsx`, with its fade-in's see-through copies, whose `OPAQUE` define is another program) and each
  instanced part (`GltfInstances.tsx`: the artifact piles, which can arrive after the prep) is hidden until
  `compileAsync` has built its shaders for the board's lights and the Look's target, instead of linking them in the
  frame that first draws it; a fading model holds its stand-in until then. Selecting a hand card builds nothing: the
  program count held at 98-100 across 13 card types (attacks, walls, summons, forms, items) in Chromium (Metal) and
  WebKit (`e2e/card-select-frames.mjs`, a local diagnostic). The first gesture's `AudioContext` (270 ms of the first
  tap's handler on a Mac) is now made in idle time and only resumed by the gesture.
- **The veil** (`SetupVeil` in `Board3D.tsx`): the game background with a UI-kit `Panel`, the stage ("Setting up the
  table… n of m pieces", then "Preparing the table…") as a live status, a native progress bar (pieces 60%, then
  compile and texture uploads), and one of five localized tips (`board.tip.*`). Nothing in it animates, so reduced
  motion needs nothing. It's kept because the wait from Start to a playable board is still 5 to 7 s on a real GPU.
  It has no guide: there is no 2D guide portrait, and drawing the 3D guide would compete with the board's own
  preparation for the GPU.
- **Built for where it draws** (`compileFor`): the Look draws the scene into a render target (linear, no tone
  mapping), a different shader from the canvas's, and the focus falloff patches materials; every warm-up compiles
  for the render target when a Look is on and patches the focus first, so the shaders it builds are the ones drawn.
  `FocusLight` patches new pieces every frame (it was every 10th, so a new piece was drawn unpatched once and built
  two shaders).
- **Programs kept** (`ProgramPin`, wiz-war-eer): three.js deletes a program once no material uses it, so an effect
  that disposed its materials threw its shaders away and the next one linked them again. Every program the board
  builds is kept for the canvas's life.
- **Shader warm-up** (`ShaderWarmup.tsx`): once the start-up prep is done and the browser is idle, `compileAsync` builds the
  shaders of the whole board (in view or not), the likely arrivals (`modelPlan(...).later`, prepared as the board
  prepares them), the effects' models and the plain material shapes effects use, against the board's lights and fog.
- **Texture cap** (`textureBudget.ts`): low quality shrinks textures over 1024 px (sector boards, table wood, artifact
  atlas) once, on load. Resizing rather than block compression keeps the painted look.
- **Card faces** are PNG-encoded with `toBlob` (off the main thread) into object URLs, not `toDataURL`.
- **Instancing** for printed walls and columns: one `ModelInstances` group per model, each wall stage and the
  column in three looks picked deterministically per position (`lookAt`, `lookModel` in `pieceModels.ts`; the 2D
  board's top-down renders use the same pick), so a board costs a few extra draw calls, not one per piece. Models painted from the shared trim sheet (material
  `stone-trim`) share the first loaded copy of its texture (`capTextures` in `textureBudget.ts`). `NearFade` dissolves walls, doors and columns near the
  first-person camera, rechecking once a second.
- **Failures**: `WebGLBoundary` swaps in the 2D board when WebGL throws. A lost GPU context hides the canvas, which
  stays mounted, and shows the 2D board; `webglcontextrestored` (the loss is `preventDefault`ed so the browser may
  restore it) shows the 3D board again, three re-uploading textures and targets as they're drawn (wiz-war-c16). The
  loss is logged with the device class, quality tier, pixel ratio, drawing buffer, live textures and geometries.
- **Phones (wiz-war-c16):** a small touch screen never renders above 2x pixels (`PHONE_MAX_DPR`) and caps textures at
  1024 px even on high quality (high in the tutorial at 440×796: about 188 → 92 MB of textures). The top-down
  renderer's own context is disposed after 5 s with nothing queued.
- `?debug3d` exposes the last click target and the clickable squares for e2e tests (`packages/client/e2e/camera.mjs`).

## Painterly Look (wiz-war-8ew.48)

A post-process that brings the 3D board closer to the painted cards, the fx flipbooks (a Kuwahara look) and the
parchment UI. **Settings > Graphics > Look** (`graphics.paint`, see [settings.md](settings.md)) picks it: Off,
Kuwahara, Paper, Toon, Watercolour or Hybrid, **Hybrid by default**. Low quality always draws Off (there is no medium
tier), and software GL (SwiftShader, llvmpipe) draws the Kuwahara looks as Paper. `?paint=<mode>` overrides it for
the page. `PaintPass.tsx` is its own lazy 5 KB chunk, loaded once a look is on and then kept mounted (Off just draws
the scene), so switching never reloads or recompiles; `paintFlag.ts` is the only eager part. Ctrl+Shift+P cycles the
looks for the page (dev toggle; `window.__wizwarPaint.set(mode)`, `.painted()` frame count, `.gpu()` timings).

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
  so switching modes never compiles anything; the three programs compile with `compileAsync` in idle time after the
  first frame. Materials are untouched, so the
  focus patch, `LightBudget` and `ShaderWarmup` behave as before. No post-processing library: three's own render
  targets and full-screen quads (nothing added to the 3D board chunk).
- **Crisp things**: the HUD, cards and prompts are DOM and never filtered. In-scene `Label3D` sprites register in
  `crispObjects` (`paintFlag.ts`); a mounted pass moves them onto `PAINT_CRISP_LAYER` (2) and draws them after the filter, depth-tested against the scene depth the
  final pass writes (`gl_FragDepth`). The raycaster also sees layer 2.
- **Alpha**: the scene target holds the same premultiplied colour the vignette-layer canvas gets; the final pass
  unpremultiplies, paints, and writes premultiplied colour, so transparency outside the play area survives.
- **Modes**: `kuwahara` (structure tensor, then the polynomial-weighted anisotropic filter; by default at half
  resolution, radius 3 in taps two pixels apart; `?paintHalf=0` gives full resolution, radius 4), `paper`
  (brushstroke smear along a slowly turning direction, paper grain and canvas weave, weaker on edges), `toon` (four
  soft luminance steps tinted by a painted ramp, ink edges from depth and luminance), `watercolour` (edge darkening,
  granulation in the darks, bleed toward a blur and paper colour, a UV wobble that holds still under reduced motion),
  `hybrid` (Kuwahara, light paper grain, soft depth ink).
- **Detail-adaptive Kuwahara** (Owyn: Hybrid blurred the board from afar): the Kuwahara pass reads the scene depth
  and shrinks its radius past 8 world units from the camera as (8/z)^0.8, down to 35% (under 0.75 px it copies the
  scene). Zoomed out (camera over 14 units from the table along its view) it runs at full resolution with radius 2.5
  instead of half resolution with radius 3. The final pass then puts the unfiltered scene back on strong contrast and
  depth edges (55%, more so far away) and adds a light unsharp mask (0.35) on the filtered image. All are uniforms
  (`SHARP` in `PaintPass.tsx`; `?paintSharp=current|depth|hold|full` compares them, `full` is the default). Grid:
  `e2e/sharp-shots.mjs` → `review/paint/sharp-grid.png` (Top zoomed out, Angled, far zoom; Off, the old Hybrid,
  depth only, depth + hold + sharpen, and that plus full resolution when zoomed out). Hybrid GPU time, desktop 1x:
  old 3.3 to 3.5 ms; depth 1.7 to 2.2; hold 2.0 to 2.3; full (default for Kuwahara) 3.8 to 5.1 ms.
- **Crisp Hybrid** (wiz-war-4zxb, Owyn: Hybrid still too blurry; pending his OK on `review/fx/hybrid/`): Hybrid uses
  the `crisp` tuning unless `?paintSharp=` picks another (`?paintSharp=full` is the old Hybrid). Its brush radius is
  2 CSS pixels (`?paintCss=` to compare) times the canvas DPR, so DPR-capped phones are no blurrier than desktops. It
  runs at native resolution on canvases up to 1.1 M drawing-buffer pixels below 1.75 DPR (phones, the Library stage),
  else at half resolution with that radius, whatever the zoom. The edge hold rises to 70% and the unsharp mask to 0.5.
  Labels and other crisp-layer pieces stay unfiltered as before. `e2e/hybrid-shots.mjs` takes before/after shots of the
  board and a Library wizard at desktop and phone for each quality tier, with each one's GPU time and a contact sheet.
  perf3d with `GPU=1`: frame medians stay 16.7 ms and p95 about 18 ms at phone, tablet and desktop, the same as before.
- **Library**: the 3D preview (`LibraryPreview3D.tsx`, the only Library canvas: pieces, forms, props, artifacts and
  effect panels) has a Look chooser under the stage (`preview.paintLook`, `preview.paint.*`; chips with
  `aria-pressed`) that reads and writes the same `graphics.paint` setting, hidden on low quality. It mounts
  `<PaintPass mode half />` lazily. One canvas per page, so the cost is small (below). The canvas has alpha but keeps
  an opaque backdrop: additive effect sprites leave dark boxes on a see-through canvas. Shots:
  `e2e/library-paint-shots.mjs` (`review/paint/library-*.png`, `library-contact-sheet.png`).
- **Staying on** (the bug Owyn saw: the look switched off once the board loaded, and the canvas turned opaque): the
  load itself (model parsing, texture uploads, the warm-up) read as a sagging frame rate, `PerformanceMonitor`
  dropped the match to low quality a few seconds in, and low turns the Look off and falls back from vignette-layer
  to the colour vignette. The frame-rate watch now starts 4 s after `ShaderWarmup` reports `onSettled` (40 s after
  setup at the latest). `e2e/paint-alive.mjs` (suite `paintAlive`) checks after the board settles that the pass is
  still drawing, the canvas has alpha and the edges of the canvas are see-through.
- **Tools**: `e2e/load-profile.mjs` (load timeline below), `e2e/paint-shots.mjs` (every mode in Top, Angled, Follow, a wizard close-up, an effect replay, GIF and
  strip of two modes, contact sheet; on the share at `review/paint/`), `e2e/paint-gpu.mjs` (GPU time of the scene
  and of the paint passes from `EXT_disjoint_timer_query_webgl2`), and `PAINT=<mode> QUALITY=high` for `perf3d.mjs`.

GPU time of the paint passes on the dev Mac (real GPU, Angled view, high quality), first tuning (Kuwahara radius 4
full resolution, or 6 at half):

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

With the shipped tuning (half resolution, radius 3): Kuwahara and Hybrid cost 4.0 ms (phone), 4.2 ms (desktop 1x)
and 6.2 ms (desktop 2x); Paper stays at about 1 ms. In the Library preview (625x340) Hybrid costs 1.7 ms and Paper
0.4 ms.

### Load timeline (wiz-war-8ew.48)

`e2e/load-profile.mjs`, GPU=1 on the dev Mac, 4-player match, desktop 1440x900, auto quality. Times from pressing
Start; long frames are LoAF entries over 100 ms. Runs vary by about a second.

| | before, Off | before, Hybrid | after, Off | after, Hybrid |
| --- | --- | --- | --- | --- |
| Canvas / first frame | 2.3 to 3.2 s / 3.7 to 5.5 s | 1.0 s / 2.3 s | 1.1 to 2.1 s / 2.2 to 3.5 s | 0.8 to 1.7 s / 1.8 to 2.7 s |
| Interactive (setup done) | 3.8 to 6.1 s | 3.8 to 5.8 s | 3.8 to 3.9 s | 3.6 to 4.1 s |
| Long frames over 100 ms (total) | 12 to 25 (5 to 10 s) | 20 to 28 (20 to 21 s) | 10 to 20 (5 to 8 s) | 13 to 17 (6 to 7 s) |
| Dropped to low quality | every run | every run | never | never |
| Steady frame afterwards (median / p95) | 16.7 / 18 to 33 ms (low) | 17 to 180 / 34 to 3400 ms | 16.6 / 18.5 ms | 16.7 / 18.6 to 31 ms |

What changed: the frame-rate watch waits for the warm-up (no mid-load drop to low and the recompile of every shader
it caused), `ShaderWarmup` takes one model at a time and uploads each one's textures one per idle slice
(`renderer.initTexture`), the paint programs compile in idle time after the first frame, and the artifact piles and
table dressing mount once the board is interactive. Still long: the first frames that build the board's programs (1.2
to 1.7 s), glTF parsing on the main thread, and the card-face renders (`cardRender`, 100 to 750 ms, also used by the
HUD). Those are follow-ups, as is a painted loading veil over the first frames.

### Hang report (wiz-war-5d9)

`e2e/play.mjs` plays whole 4-player AI matches in 3D (default Hybrid look, AI delay 100 ms) with `LONG=file.json`
(every long-animation-frame and longtask over 100 ms, tagged lobby, startup, game or replay), `GLWRAP=1` (time in each
WebGL call and the shaders linked in every frame over 100 ms; it slows frames, so counts come from runs without it),
`TRACE=file.json` (a Chrome trace) and `GPU=1` (headed, real GPU). The dev Mac was shared with other agents (load
average 30 to 45), so absolute times are high; the ranking held across 8 real-GPU runs.

Ranked main-thread hangs, before:

| # | When | Worst | Cause |
| --- | --- | --- | --- |
| 1 | in game, on an effect | 2 to 36 s | Every lit shader relinked (170+ programs): the point-light count changed. `LightBudget` never saw a light, because `<Canvas>` re-registers three's classes on mount and replaced its tracked `PointLight`, so its 4 stand-ins never hid and every effect, glowing item or candle changed the count. A shader's link time grows steeply with its light count (a fixed 16 lights made each relink 30 s). |
| 2 | replay start and steps | 3 to 15 s | The replay mounts a new canvas: every program and texture is built again on its first frames, then light changes as in 1. |
| 3 | in game, after a sag | 2 to 3 s | `PerformanceMonitor` dropped to low quality: shadows off relinks every shader. |
| 4 | startup | 1.5 to 4.5 s frames | The first frames link the board's programs (sync `getProgramInfoLog`) and upload textures (`texSubImage2D`, up to 1.9 s in a frame). |
| 5 | in game | 0.2 to 0.4 s | First use of an effect's or a newly arrived model's material: one or two programs each. |
| 6 | in game | 0.1 to 0.25 s | Card-face renders (`cardRender` image onload) for new hand cards; 100 to 250 ms frames in the render loop on a loaded machine. |

Not seen over 100 ms: audio decode, JSON and i18n catalogues, telemetry batching, React HUD renders (the
`MessagePort` task that applies a game state takes 5 to 30 ms), the 2D board. The tutorial runs no AI in the client.

After the `LightBudget` and sag fixes, real GPU, frames over 100 ms in the game phase (2 runs each):

| | before | after |
| --- | --- | --- |
| Over 1 s | 7, 3 | 1, 0 |
| Over 500 ms | 9, 9 | 1, 1 |
| Over 300 ms | 18, 26 | 8, 14 |
| Worst | 2.0 s, 1.3 s (up to 36 s in earlier runs) | 1.3 s, 0.53 s |
| Interactive after Start | 12.5 s, 16.7 s | 21 s, 11.8 s |

Point lights now stay at 7 to 9 (4 above the board's own) for the whole match. Left (follow-ups): the replay's rebuild (2), startup links and
uploads (4), first-use compiles (5), card faces in a worker (6), glTF parsing in a worker, a loading veil, and
long-frame budgets in `perf3d`.

**Start-up prep and kept programs (wiz-war-av3, wiz-war-eer)**, real GPU, 3 turns (`GPU=1 TURNS=3 LONG=`), dev Mac
load 4 to 11; before is the warm-cache run (a cold first run took 40 s to interactive):

| | before | after (3 runs) |
| --- | --- | --- |
| Interactive after Start (veil gone, first visible frame) | 9.4 s | 5.9 s, 6.8 s, 6.8 s |
| Worst start-up frame | 1.5 s (render loop: links, uploads) | 0.6 to 1.2 s, all under the veil (React mounting the board, the hidden frame) |
| Shader links after interactive (`GLWRAP=1`, 2 to 3 turns) | 52 to 93 | 18 |
| Game-phase frames over 100 ms | 39 | 6, 13, 21 |
| Worst game-phase frame | 0.4 s | 0.29 to 0.37 s |

The replay mounts its own canvas, so it goes through the same prep: a full match's replay (start, play, a seek to
the middle, last step) had 9 frames over 100 ms, worst 0.56 s (React applying a 44-step seek), down from 3 to 15 s.
Card faces now decode their images with `decode()` off the main thread (wiz-war-bsx, the worker is still to come).

**After the worker decode, veil and kept programs** (wiz-war-cio, wiz-war-7cs; full 4-player matches, real GPU,
`GPU=1 LONG=`): interactive 5.7 s (11.9 s on a cold cache); game-phase frames over 100 ms 11 and 16 per match, most
100 to 190 ms, two of 650 ms in one run. What they are:

| Kind | Share | Size | Status |
| --- | --- | --- | --- |
| Render loop while a new model, form or item first draws: its texture uploads (`texSubImage2D` 40 to 100 ms) and now and then one shader link | about half | 100 to 650 ms | open: the warm-up uploads a model's textures, but the board's prepared copy clones them, so they upload again |
| A click on a hand card (`onclick`/`onfocusin`: React selects the card and opens its panel) plus that frame | about a third | 105 to 190 ms | open: React work on the HUD |
| Applying a game state (`MessagePort`, React) | a few | 100 to 150 ms | open |
| Card faces | none since `decode()` | | done (wiz-war-bsx) |

The 250 ms frame about 1.3 s after the veil lifts in `play.mjs` runs is the test's own canvas screenshot. Shader
links after interactive are down to about 20 a match, almost all built in parallel without a long frame. The replay
start (behind its own veil) and a mid-replay seek (React, 0.3 to 0.5 s) are the replay's long frames.

**Shared texture uploads** (wiz-war-5d9 follow-up): three's `Texture.clone()` marks the shared image as changed, so
every effect sprite, rune circle and ribbon (each a clone of its sheet, for its own frame offset) and every portal or
rune material uploaded the whole 1024 px sheet again: about 300 uploads of 14 to 26 ms in five turns, several in a
frame. `shareTexture` (`textureBudget.ts`) clones without that; effect sheets are put on the GPU once and kept
(`keepSheet`, warmed with the models in `ShaderWarmup`), and the warm-up applies the board's texture cap and sharing
first, so it uploads the very objects the board draws. Uploads over 4 ms in five turns: 298 to 35 (the rest are
9 ms table card faces). Full matches, real GPU: frames over 100 ms after interactive 11 and 16 to 2 and 1 (110 to
130 ms, the render loop); interactive 5.5 to 6.6 s. (`play.mjs` reports its own canvas screenshot, about 1.3 s after
interactive, as a 200 to 280 ms game frame.)

**Hover and focus off the game screen** (wiz-war-5d9 follow-up): the zoomed copy of a hovered or focused hand card
was state on the whole `Game` component, so focusing a card before a click re-rendered the game screen and the
board's React tree (30 to 45 ms). It is now a small external store read only by `HoverZoom`. A hand-card click's frame
(`LONG_MS=40`): 56 to 82 ms to 51 to 74 ms, with the focus work gone; selecting the card (about 17 ms of React) is left.
Applying a game state no longer shows up over 100 ms.

**Result:** two full 4-player matches on the real GPU after these changes: no frame over 100 ms after interactive
(the only one reported is `play.mjs`'s own screenshot about 1.3 s in), interactive 7.4 and 8.8 s on a loaded dev
machine (5.5 to 6.8 s earlier with less load). The target of wiz-war-5d9 is met; `perf3d` keeps it (wiz-war-7cs).

What the links were: the warm-up built every shader for the canvas while the Look draws into a render target (a
second build of each), the light count was fixed before the table's candles had lit (a third), new pieces were drawn
once before the focus patch (a fourth), and effects deleted and relinked their programs every time.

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

A fresh browser can queue a couple of hundred renders, which under software GL take a minute or more. The queue
keeps the page responsive (wiz-war-6jd): besides waiting for idle time before each render (wiz-war-35n), it renders
every size into the bottom-left corner of one drawing buffer that only grows (resizing it reallocates it, seconds each
under software GL), and frees each piece's materials only after the next piece has rendered, so shared shader
programs are not deleted and compiled again.

## Measurements and budgets (wiz-war-8ew.47)

`packages/client/e2e/perf3d.mjs` plays a 4-player AI match in 3D at phone (390x844 @3x, low), tablet (820x1180 @2x,
low) and desktop (1440x900, high) sizes and reports frame times (median, p95, max, frames over 50 ms), draw calls,
triangles, lights, shader programs and frames that built new ones, renderer memory plus a texture-MB estimate, and
load time and bytes. With `BUDGET=1` (CI's main lane, phone and desktop, fixed seed) it also fails on long animation frames after
the board has settled: for 15 s of AI play with the CPU unthrottled, at most 6 over 100 ms and 2 over 250 ms per
profile (wiz-war-7cs; software GL locally 0 to 1 and 0). `GPU=1` runs it headed on the real GPU; `PROGRAMS=1` names the new shaders, `LOAF=1` lists long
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
calls, 130k triangles, 130 texture MB, 14 lights; desktop 360 calls, 130k triangles, 360 MB, 14 lights. Frame times
under software GL swing with machine load, so they are reported, not budgeted.

Texture memory is measured on the settled board, before anyone plays: `perf3d.mjs` waits until the scene's texture
set and its estimate have not changed for 3 s (models stream in after the canvas shows), on a server with a fixed
seed (`E2E_SCENARIO={"seed":"perf"}`, set by `tools/e2e-all.mjs perf3d`). It used to be read after the AIs had played,
on a random layout, and swung between 114 and 168 MB on the phone: what is on the board changes it (a slime base's
two 1024 px team textures, effect sprites, items dropped mid-game). On the fixed seed it reads 128.7 MB every run
(phone), under the unchanged 140 MB budget by about 9 %; the value after play is still reported (`afterPlayMB`).

Shared textures (wiz-war-5d5): pieces of different teams never copied a texture (a team material's clone keeps the
model's maps; only its colour changes, checked by `test/teamTexture.test.ts`), but separately exported models each
embed their own copy of a shared image: the stone trim sheet was in the walls, the door, the column, the portal and
more. `shareTextures` (`textureBudget.ts`, run on each loaded model next to `capTextures`) swaps every texture for the
first loaded one with the same pixels (a 64 px fingerprint plus size, colour space and sampling), and `capTexture`
caches its resized canvas by source image. On the fixed seed: phone 128.7 to 118.0 MB, desktop 256.3 to 245.7 MB
(47 to 45 scene textures), with no visible change (shots on the share at `review/perf/team-tex/`). The phone and
tablet budget came down from 140 to 130 MB, about 10 % over the measured value.

### Frame pacing (wiz-war-gg6, wiz-war-8ew.52)

Render on demand, sector tiles in two calls, wizard LODs and the timed `ShadowCache`. Fixed seed (`{"seed":"perf"}`),
`SECONDS=10`; WebKit (`BROWSER=webkit PROFILES=phone440`: 440x796 @3x, Safari's engine, headless, unthrottled) and
Chromium on the real GPU (`GPU=1`, phone 390x844 @3x low, desktop 1440x900 high). Frame times are
`requestAnimationFrame` deltas in ms (median / p90 / p95 / p99, worst), "idle" is your turn with the AIs still moving,
"active" is the AIs playing; calls and triangles are a plain frame's (a shadow frame's calls in brackets).

| | before | after |
| --- | --- | --- |
| WebKit phone, low, idle | 17 / 18 / 19 / 34, 73 | 17 / 18 / 19 / 23, 62 |
| WebKit phone, low, active | 17 / 20 / 26 / 60, 484; 14 over 50 ms | 17 / 19 / 22 / 45, 70; 4 over 50 ms |
| WebKit phone, high, idle | 18 / 29 / 32 / 57, 698 | 17 / 27 / 28 / 34, 402 |
| WebKit phone, high, active | 18 / 30 / 34 / 69, 535; 17 over 50 ms | 17 / 28 / 30 / 52, 72; 13 over 50 ms |
| GPU phone, low, active | 16.7 / 17.5 / 18 / 18.5, 401 | 16.7 / 17.9 / 18.5 / 18.7, 51 |
| GPU desktop, high, idle | 16.7 / 17.6 / 18 / 31.6, 34 | 16.7 / 17.9 / 18.2 / 18.5, 19 |
| GPU desktop, high, active | 16.7 / 17.6 / 18 / 33.3, 83; 4 over 50 ms | 16.7 / 17.7 / 18.2 / 18.6, 52; 1 over 50 ms |
| Draw calls, phone low (WebKit) | 269 to 280 | 253 to 259 |
| Draw calls, desktop high | 293 to 304 (549 to 597) | 273 to 279 (504 to 518) |
| Triangles, phone / desktop | 106k / 110k | 100k / 107k |
| Texture memory, phone / desktop | 118 / 246 MB | 118 / 246 MB |
| Board ready after Start (GPU phone / desktop) | 4.3 / 6.3 s | 4.0 / 5.8 s |

Renders per display frame while the AIs play fell to 0.68 to 0.86 on low (1 before); a board with nothing happening
draws at 30 fps. "Under 16.7 ms" (the telemetry's line) stays at 40 to 60 % on a 60 Hz display because deltas
straddle the vsync interval (16.6 to 17.0); p95 and p99 are the useful numbers. The Look costs about 9 ms of p90 on
the high tier in WebKit (`PAINT=off`: 21, hybrid: 28); dropping its 4x MSAA saved under 2 ms, so it is unchanged.
Visual parity: before/after shots on the share at `review/perf/3d/` differ no more than two runs of the same build
(flicker, the treasures' random models; mean brightness within 1 %).

Not done yet (follow-ups): KTX2/Basis textures. GPU memory is not the frame-time problem (118 MB on phones, capped), the
export pipeline has no `toktx`/`basisu`, Basis is lossy (banding on painted gradients, so the look would change),
and the transcoder must be self-hosted under the CSP. Also: merging the remaining multi-material props (the table's
dials, pointers and chests, 4 to 7 draws each per player; walls and columns are already instanced) and sector culling.

## Creature attack effects

The Drake's fire breath (`packages/client/src/DrakeBreath.tsx`, wiz-war-pjh.8) plays on a `creatureAttack` by a
Drake and on Flame Breath cast through it (the `cast` event carries `via`, the creature id). `breathOf` decides who
breathes where. In 3D one cone mesh with a flame shader (scrolling noise, a ramp from white-yellow through `SCHOOL_FX.Draconic` and `DRACONIC_CORE` to a smoky tip, a ragged soft edge, curl and widening), rising puffs and embers, a glow at the jaw and a scorch glow and hit flash on the target open with the attack
clip's jaw frames 10-20 at 30 fps; under reduced motion only the flash plays. In 2D layered flame tongues (SVG turbulence displacement) open
from the token over the same frames (`.fx2d-breath` in play.css, hidden under reduced motion). Its geometries and
materials are disposed on unmount; the Library shows it as the `drake-breath` effect.
