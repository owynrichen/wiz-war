# Frontend Architecture

This document describes the current frontend shape and how it should evolve for both the manifest editor and the game UI.

## Current State

- `frontend/src/App.tsx` is the single shell component.
- `frontend/src/components/MetadataEditor.tsx` owns the first real editor interaction.
- `frontend/vite.config.ts` configures the dev server, API proxy, and allowed host for manual testing.
- The app currently uses local component state only; there is no router, API client layer, or shared store yet.

## Goals

- Keep the asset editor and game UI aligned without forcing them into one component tree.
- Make data flow explicit so the editor can read and write canonical metadata cleanly.
- Allow the game UI to share common loading/error/layout primitives without sharing unrelated state.
- Keep the architecture simple enough that each feature can land incrementally.

## Proposed Shape

```mermaid
flowchart TB
  subgraph Shell[Frontend Shell]
    App[App Shell]
    Layout[Shared Layout]
    Nav[Navigation / Mode Switch]
  end

  subgraph Editor[Manifest Editor]
    List[Asset List]
    Inspector[Asset Inspector]
    MetaEditor[MetadataEditor]
    Compare[OCR Compare View]
  end

  subgraph Game[Game UI]
    Lobby[Lobby / Match Setup]
    Board[Game Board]
    Render[3D Rendering Layer]
    HUD[Turn / Actions / Log]
  end

  subgraph Data[Shared Data Layer]
    Client[API Client]
    Cache[Query / Cache State]
    Types[Shared Domain Types]
  end

  App --> Layout
  Layout --> Nav
  Layout --> Editor
  Layout --> Game
  Editor --> Data
  Game --> Data
  Data --> Client
  Data --> Cache
  Data --> Types
  List --> Inspector --> MetaEditor
  Inspector --> Compare
  Lobby --> Board --> Render --> HUD
```

## Component Boundaries

### App Shell

- Chooses between editor and game modes.
- Owns top-level layout and navigation state.
- Should not own asset or match data directly.

### Manifest Editor

- Loads asset lists from the backend.
- Presents a list/detail workflow for review and edits.
- Hosts OCR comparison, metadata editing, and verification actions.
- Treats backend responses as canonical source data, not temporary UI state.

### Game UI

- Presents lobby, match, and board interactions.
- Consumes runtime match state from the game service.
- Sends actions back through the API layer.
- Should not depend on the asset editor’s form state.

### 3D Rendering Layer

- Renders the game board, pieces, cards, asset props, and effects.
- Translates game state into scene objects and camera-friendly views.
- Owns visual composition, animation timing, and interaction affordances for the board scene.
- Should be isolated from the rules engine so rendering can evolve independently of game logic.
- Can also render editor-selected assets so the manifest editor can preview the same visual layer used in-game.
- Treats card and prop visuals as scene descriptors backed by reusable mesh assets.
- Loads mesh metadata from `assets/models/**/card.scene.json`-style catalogs so card geometry, textures, and transforms stay decoupled from component code.

### Shared Data Layer

- Provides typed API calls.
- Centralizes request/error/loading behavior.
- Owns shared domain types for `AssetMetadata`, `Match`, `Board`, and `ReplayLog`.
- Keeps backend contract drift localized.

## Data Flow

### Asset Editor Flow

1. App shell loads the asset list.
2. Asset list selects an item.
3. Inspector loads the asset detail.
4. MetadataEditor mutates the local draft.
5. Save action posts the draft to the backend.
6. UI refreshes from the canonical response.

### Game Flow

1. App shell switches to game mode.
2. Game UI requests lobby or match state.
3. API client fetches authoritative state.
4. Game UI hands board state to the 3D rendering layer.
5. The renderer draws board, pieces, cards, and scene effects.
6. HUD renders actions and logs alongside the scene.
7. Player action posts to backend.
8. Updated state is reloaded or streamed back into the UI.

## State Ownership

- App shell: mode selection and high-level route state.
- List/inspector: selected asset and local draft state.
- Editor form: field-level controlled inputs.
- Game UI: match view state and local interaction state.
- Shared layer: request state, retry, and cache invalidation.

## Recommended Evolution

### Phase 1: Editor MVP

- Keep the current single-page shell.
- Add asset list and asset detail panes.
- Introduce a shared API client and typed responses.
- Move metadata editing behind a save/reload loop.

### Phase 2: Game Shell

- Add a mode switch or route boundary for the game UI.
- Split editor-only and game-only panels into separate views.
- Add match/lobby components that reuse shared layout and API primitives.
- Introduce a dedicated 3D scene layer for the board, pieces, cards, and asset props.
- Reuse the 3D scene layer in the manifest editor to preview assets while they are being edited.

### Phase 3: Shared System

- Extract reusable form, table, and loading components.
- Move shared types into one frontend domain module.
- Keep editor and game feature code isolated but consistent.

## Integration Notes

- The frontend should treat backend responses as the canonical source of truth.
- The editor should keep a local draft only while a change is being edited.
- The game UI should stay stateless where possible and depend on backend state refresh.
- Both experiences should share the same API client and error handling conventions.
- The 3D layer should consume normalized scene data from the game UI rather than querying the backend directly.
- Asset art used in 3D scenes should come from the same canonical asset metadata and manifest pipeline as the editor.
- The editor can feed selected asset data into the 3D layer for preview without duplicating scene logic.
- Canonical asset metadata should carry model and texture references so the scene layer can render the same card mesh in-editor and in-game.

## Open Questions

- Should editor and game live behind a route path or a mode toggle?
- Should the shared data layer use fetch wrappers only, or a query/cache library?
- Should preview assets and OCR text load from the same detail endpoint or separate endpoints?
