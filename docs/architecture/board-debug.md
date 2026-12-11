# Board debug overlay

Last reviewed: 2026-12-10

A developer and tester tool (wiz-war-3e3.6) that draws what the engine knows over the board, to check digitized
walls and doors against the art, sight lines, and what the AI just did. Players never see it.

## Turning it on

- `?debug` in the URL turns it on for that page (`?debug=0` keeps it off). `?debug` also prints telemetry exports
  to the console ([observability.md](observability.md)).
- Settings › Gameplay › Board debug overlay (`gameplay.debugBoard`, [settings.md](settings.md)) keeps it on. The row
  is listed only while the overlay is on, so a normal player's Settings never shows it.

## What it shows

- Every square's coordinates (`x,y`), and each sector outlined with its index, sector id and rotation.
- Every edge coloured by its state (`edgeState`): wall, indestructible wall, created wall, closed, held-open or
  sealed door, Wall of Fire, destroyed; walls and doors are labelled with their cracks (`n/max`).
- Line of sight from the chosen wizard (your own by default), using the engine's own `canSee`, so limits such as
  Fog and dust clouds apply. The panel's buttons pick another wizard.
- Objects and effects (hexes, mists, transformations) labelled by kind or card id at their square.
- The AI's last move: the newest log line from an AI seat, or a human seat the AI took over.

## How it is built

```mermaid
flowchart LR
  game["Game.tsx<br/>useSetting('gameplay.debugBoard')"] -->|on| chunk["BoardDebug chunk<br/>(lazy)"]
  chunk --> layer["DebugLayer<br/>(svg group)"]
  chunk --> panel["BoardDebug panel"]
  layer -->|2D| board["Board.tsx svg<br/>overlay prop"]
  layer -->|3D| map["panel's top-down map"]
```

- `packages/client/src/BoardDebug.tsx` and `boardDebug.css` are their own chunk, imported only when the overlay is
  on: the first screen only carries the setting and two `lazy()` calls.
- In 2D the layer is drawn inside the board's svg (the `overlay` prop of `Board`), in board units, so it pans and
  zooms with the board and never takes clicks. In 3D the perspective view isn't overlaid; the panel shows a
  top-down map with the same layer and the wizards.
- Its text is in `data/locales/en.settings.json` (`debug.*`); the panel uses logical CSS properties, so it sits on
  the start side in right-to-left languages, and has no animation.

Tests: `packages/client/test/boardDebug.test.ts` (edge states, sight matches `canSee`, the AI's last move) and
`packages/client/e2e/boardDebug.mjs` (no chunk and nothing shown without `?debug`; the 2D layer with walls, doors,
coordinates and sight, choosing a wizard; the 3D map).
