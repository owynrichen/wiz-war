# ADR 001: 3D game view stack

- **Status:** accepted (spike wiz-war-7cc.1, 2026-11-09)
- **Context:** epic wiz-war-7cc adds an optional 3D view alongside the 2D SVG
  board. Both views must be driven by the same server legal-action list.

## Decision

Use **three.js 0.187 with @react-three/fiber 9 and @react-three/drei 10**,
lazy-loaded as a separate chunk.

- **Shared interface:** the 3D board takes the **same props as the 2D
  `<Board>`**: `view`, `highlights`, `moveSquares`, `onTarget`, and `me`.
  Selection, targeting, and prompts stay in shared code (wiz-war-7cc.2), so a
  rules change never needs 3D-specific work.
- **Coordinates:** board x maps to world x, board y maps to world z, and walls
  rise along +y. One board square is one world unit.
- **Interaction:** clicks use react-three-fiber pointer events (raycasting) on
  invisible square planes, wizard meshes, and objects. They call the same
  `onTarget` as the 2D board.

### Alternatives considered

| Option | Verdict |
|--------|---------|
| Plain imperative three.js, the style of the old branch's `CardSceneRenderer` | Works, but we would hand-write scene diffing for every state update. react-three-fiber gives declarative React components that re-render with game state, which suits our server-driven model. |
| Babylon.js | Larger, and nothing it adds is needed here. Less idiomatic with React. |
| CSS 3D transforms (`perspective`/`rotateX`) on the existing SVG | Cheap tilt, but no real geometry, lighting, or depth-correct picking. Not a "3D interface". |

## Reuse of the earlier 3D work (`origin/001-wizwar-multiplayer`, `frontend/`)

That branch has a single-card renderer in plain three.js: a thin card mesh
with front and back materials, WebGL detection with a 2D canvas fallback, and
a scene catalog that maps assets to mesh and texture slots.

- **Reused as patterns:**
  - WebGL detection with an automatic 2D fallback (wiz-war-7cc.10)
  - cards as thin boxes with separate front and back materials (wiz-war-7cc.8).
    A procedural `BoxGeometry` replaces `card.obj`, so no model file needs
    loading.
  - Texture slots come from our art manifest (`data/art/manifest.json`), which
    supersedes the branch's scene catalog.
- **Not reused as code:** the branch's components target React 18 and the
  removed asset-review app.

## Spike results (prototype `Board3D.tsx`, enabled with `?view=3d`)

- **Rendering:** sector art textures with correct rotations. Walls, doors,
  held doors, and Walls of Fire are extruded from the digitized edges; they
  line up exactly with the walls printed in the art. Wizards render as tokens
  with shadows. Orbit, zoom, and pan controls work.
- **Interaction:** clicking a highlighted square in 3D moved the wizard
  through the shared `onTarget`. Verified with Playwright and software WebGL.
- **Bundle:** the 2D bundle is unchanged (lazy split). The 3D chunk is
  **953 KB raw, 255 KB gzipped**, almost all of it three.js.
- **Performance:** 19.5 fps in headless Chromium with *software* rendering
  (SwiftShader), with shadows on. Hardware GPUs will be far faster; the real
  target is measured in wiz-war-7cc.10.

## Budgets (enforced since wiz-war-7cc.10)

`node tools/check-bundle.mjs` runs in CI after every build and fails over
budget:

- 2D app: 150 KB gzipped (currently about 122 KB)
- 3D board chunk: 300 KB gzipped (currently about 256 KB)
- CSS: 8 KB gzipped

At runtime:

- Draw calls: at most 350 per frame on the 4-player board, checked by
  `e2e/camera.mjs`. Printed walls and columns are instanced (wiz-war-8ew.9);
  it was about 385 before instancing and about 240 after.
- Phones (coarse pointer) and devices with 4 or fewer cores start in low
  quality.

- Pixel density is capped at 1.5.
- drei's `PerformanceMonitor` drops to a pixel density of 1 and turns off
  shadows when the frame rate declines.
- A failure to create the WebGL context, or a context lost mid-game, falls
  back to the 2D board with a notice.

The original targets:

- The 3D chunk stays at or below **300 KB gzipped**.
- The 2D bundle must not grow from 3D work.
- **60 fps** on a mid-range laptop's integrated GPU at 1440×900. If the frame
  rate drops, lower the shadow map size and cap the device pixel ratio at 1.5.
- If WebGL is unavailable or context creation fails, fall back to the 2D board
  automatically, with a notice.

## Plan for the remaining tasks

1. **wiz-war-7cc.2:** extract `useGameInteraction` from `Game.tsx`, covering
   selection, energy and origin filters, target matching, move squares,
   square choices, and keyboard input.
2. **wiz-war-7cc.3:** a view toggle, persisted per user, that replaces
   `?view=3d`.
3. **wiz-war-7cc.4, 7cc.6, 7cc.7:** the board polish (objects, cracks, destroyed walls,
   portals, sealed doors), pieces (transformed forms, treasures, stun), and
   picking/highlights for edges, objects, and treasures, which the prototype
   only does for squares and wizards.
4. **wiz-war-7cc.5:** camera presets (top-down, isometric, follow the active
   wizard) and keyboard camera control.
5. **wiz-war-7cc.8, 7cc.9:** 3D hand and cards, then animations (respecting
   reduced motion).
6. **wiz-war-7cc.10, 7cc.11:** budgets and fallback, then accessibility and E2E
   in 3D mode.
