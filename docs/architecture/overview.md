# Architecture overview

Last reviewed: 2026-12-18

## System context

```mermaid
flowchart LR
  player([Player<br/>phone, tablet, desktop browser])
  host([Operator])
  artist([Art lead])
  subgraph prod[Production VM]
    caddy[Caddy<br/>TLS, reverse proxy]
    game[Wiz-War server<br/>Node 26]
    vol[(/data volume<br/>JSON files)]
  end
  subgraph art[Art PC, offline]
    blender[Blender + blendermcp]
    comfy[ComfyUI]
    nas[(NAS shared folder)]
  end
  repo[(Git repo<br/>assets/, data/)]
  player -- HTTPS + WSS --> caddy --> game
  game --> vol
  host -- deploy.sh --> prod
  artist --> blender & comfy --> nas
  nas -- npm run art:sync --> repo
  repo -- docker build --> game
```

The art toolchain is build-time only: models, images and effects end up as files in `assets/` and entries in
`data/art/manifest.json`, which the server serves as static files. Nothing at runtime talks to the art PC.

## Containers

```mermaid
flowchart TB
  subgraph browser[Browser]
    client["Web client<br/>React 19 SPA<br/>packages/client"]
    b2d[2D SVG board]
    b3d["3D board<br/>react-three-fiber, lazy chunk"]
    settings["settings store<br/>localStorage"]
    audioc["audio engine<br/>Web Audio, lazy after first gesture"]
    tel["telemetry facade<br/>OTel SDK lazy chunk"]
    client --> b2d & b3d
    client --> settings & audioc & tel
  end
  subgraph node["Node server process<br/>packages/server"]
    http["HTTP: static files, /api/*"]
    ws[WebSocket /ws]
    relay["telemetry relay<br/>/api/telemetry/v1/*"]
    mgr[MatchManager]
    engine["@wizwar/engine"]
    pool["AI worker pool<br/>worker_threads, AI_WORKERS"]
    ai["@wizwar/ai"]
    store[FileStore]
    otel["OTel SDK<br/>logs, traces, metrics"]
    ws --> mgr --> engine
    mgr --> pool --> ai --> engine
    mgr --> store
  end
  files[("DATA_DIR<br/>matches/*.json, guests.json")]
  col["OTel Collector, Tempo,<br/>Prometheus, Grafana<br/>optional, --profile otel"]
  client -- "JSON messages + traceparent" --> ws
  client -- "GET assets, client bundle, replay" --> http
  tel -- "OTLP/JSON" --> relay
  relay --> col
  otel --> col
  store --> files
```

- **Engine** (`packages/engine`): pure, deterministic rules. Shared by server, AI and client (the client uses its
  types, data and message formatting, and `replayMatch` for replays).
- **AI** (`packages/ai`): picks actions by simulating legal actions with the engine and scoring the result.
- **Server** (`packages/server`): one Node process, HTTP and WebSocket on the same port (`PORT`, default 3000).
  It is the only authority on game state. AI decisions run in a pool of worker threads (`aiPool.ts`, `AI_WORKERS`,
  default one per spare core up to 4) so a search never blocks the event loop ([ai.md](ai.md#performance)).
- **Client** (`packages/client`): Vite-built React app served from `packages/client/dist`, split into lazy chunks
  (see [Bundles and lazy chunks](#bundles-and-lazy-chunks)). Player settings live in the browser
  ([settings.md](settings.md)); sound in [audio.md](audio.md); the painted UI in
  [ui-design-system.md](ui-design-system.md); the 3D board in [rendering-3d.md](rendering-3d.md).
- **Telemetry**: the server and the browser emit OpenTelemetry logs, traces and metrics; browser data goes through
  the server's relay to an optional collector stack ([observability.md](observability.md)).
- **Store**: JSON files, written atomically (`packages/server/src/store.ts`). There is no database.

## Tech stack

| Area | Choice |
|---|---|
| Language | TypeScript 7 (native `tsc`), ES modules, npm workspaces (`engine`, `ai`, `host`, `server`, `client`) |
| Server | Node 26, `node:http`, `ws`, run with `tsx` (no compile step, see `Dockerfile` CMD) |
| Client | React 19, Vite 8 (Rolldown bundler), three.js via react-three-fiber and drei |
| Tests | Vitest (unit, coverage gate on engine/AI/server), Playwright scripts in `packages/client/e2e` |
| Lint and format | Oxlint, Prettier |
| Hosting | Docker image; docker-compose with Caddy 2 for automatic HTTPS, or Kubernetes (`deploy/k8s`: a generic base, a `components/home` component and an `examples/generic` overlay) |

## Deployment

```mermaid
flowchart LR
  internet((Internet)) -->|80, 443 tcp/udp| caddy
  subgraph compose[docker-compose: deploy/docker-compose.yml]
    caddy[caddy:2<br/>Caddyfile: encode, reverse_proxy game:3000]
    game[wizwar image<br/>USER node, port 3000<br/>TRUST_PROXY=1]
    caddy --> game
    game --- data[(volume wizwar-data → /data)]
    caddy --- cdata[(caddy-data, caddy-config)]
  end
```

Server settings come from environment variables: `PORT`, `DATA_DIR`, `PERSIST=0` (no store), `RETENTION_DAYS`,
`AI_DELAY`, `AI_WORKERS`, `ALLOWED_ORIGINS`, `TRUST_PROXY`, `NEW_GUESTS_PER_MINUTE`, `CONNECTIONS_PER_IP`,
`MATCH_CREATES_PER_MINUTE`, `AI_MATCHES_PER_GUEST`, `AI_MATCHES_PER_IP` ([auth.md](auth.md)), `APP_VERSION`, and the
telemetry ones (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_SAMPLER`, `PROMETHEUS_METRICS`, `CLIENT_TELEMETRY`, see
[observability.md](observability.md#pointing-it-at-a-collector)), `ANALYTICS`, `ANALYTICS_ID_SECRET`, `ANALYTICS_TOKEN`
and `PROMETHEUS_METRICS_TOKEN`. `E2E_SCENARIO` is for tests only
([ci.md](ci.md#no-win-servers-and-e2e_scenario)). With `NODE_ENV=production` (the image default) or
`WIZWAR_ENV=production` the server refuses to start on `E2E_SCENARIO` or missing secrets and warns on risky settings
([deploy-selfhosted.md](deploy-selfhosted.md#production-startup-guards)). The collector stack is an optional compose profile
(`--profile otel`). See [../deploy.md](../deploy.md).

## Build and release

- `npm run build` builds the client. The server runs from TypeScript sources with `tsx`.
- **Version stamping**: `scripts/version.mjs` derives the version from git (or `APP_VERSION`). The server reports it
  at `/api/version` with the version of the client bundle on disk (`dist/version.json`), so clients can tell when a
  newer build is being served.
- **HTTP caching**: content-addressed URLs are immutable for a year: the build's hashed `/static/` files (scripts,
  styles, fonts, the bundled UI kit) and art tagged `?v=<rev>` from the art manifest. `index.html`, `version.json` and
  untagged `/assets/` files are `no-cache` with an `ETag`, so a deploy shows at once
  ([asset-pipeline.md](asset-pipeline.md#cache-busting)). There is no service worker.
- **Docker**: a two-stage `Dockerfile`; the build stage copies only `assets/ui` and `assets/cards/icons` (bundled by
  the client build); the runtime stage copies all of `assets/` in an early layer so it stays cached; the version is
  set last.
- **CI** (`.github/workflows/ci.yml`): typecheck, build and budgets; unit tests in two shards with a coverage
  gate; a Docker build and smoke test; 2D e2e (including telemetry) and two 3D e2e runners. Details in
  [ci.md](ci.md).

Deploying is manual: `DOMAIN=… ./deploy/deploy.sh` on the VM.

## Bundles and lazy chunks

The first screen (lobby) downloads as little as possible; everything else is a lazy chunk (`React.lazy` or a
dynamic `import()`), and `vite.config.ts` `build.rolldownOptions.output.codeSplitting.groups` (Vite 8 uses Rolldown; the old `manualChunks` gave different chunks because groups pull dependencies in, so each group sets `includeDependenciesRecursively: false`) splits the engine in two:

| Chunk | Loaded when | Source |
|---|---|---|
| entry + `engine-core` (school names, look data, the menu's art index, the protocol, the server's messages) | first screen | `main.tsx`, `App.tsx`, `Lobby.tsx` |
| `engine-text` (card, board data and the engine's messages: `ensureEngineText`, `engineText.ts`) | after the page's load event, when idle; awaited by every screen with cards (game, waiting room, replay, Library, rules, Workshop, tutorial) | `i18n.ts`, `App.tsx` |
| `engine-hexcraft` ... `engine-draconic`, `engine-grimoire` (one per expansion school) with `engine-malefic` or `engine-bestial` (its expansion's shared code) | a match, replay, pack or sandbox using that school; the Library and rules (all) | `expansions.ts` ([expansions.md](expansions.md)) |
| `art-index` (the game's art index: cards, illustrations, boards, tokens, models, fx, voice lines) | the game, board, 3D view or voice lines load | `gameArt.ts` |
| `art-library` (every art manifest entry, for art status and approvals) | the Library or rules open | `artLibrary.ts` |
| `engine-rules` (rules engine and the base cards' behaviour) | a match, replay or Library opens; prefetched in the waiting room | `packages/engine/src/*` |
| `Game`, `WaitingRoom`, `Replay`, `Library`, `Rules`, `LookPicker`, `SettingsMenu`, `ui/Gallery` | the screen or dialog is opened | `App.tsx`, `Lobby.tsx`, `SettingsButton.tsx`, `main.tsx` |
| `Board3D` (three.js, react-three-fiber, drei) | the 3D view is used and WebGL works | `Game.tsx` |
| `Gltf`, `GltfInstances` | a real model exists (else stand-ins) | `Model3D.tsx` |
| `topDown` | a top-down render is missing from the cache | `topDownCache.ts` |
| audio `engine` | the first pointer, key or touch gesture | `audio/index.ts` |
| `libraryText` (`data/locales/en.library.json`), `rulesData` (with `en.rules.json`) | with the Library, rules, game or tutorial (registered with `registerMessages`) | `libraryData.ts`, `LibraryVoice.tsx`, `SoundPreview.tsx`, `rulesData.ts` |
| `SoundPreview` visualisers | with the Library or gallery (shared chunk) | `audio/viz/` |
| `telemetrySdk` | after `load`, when idle, only if not opted out | `telemetry.ts` |
| `Credits` (with `data/credits.json`, `data/locales/en.credits.json`, `credits.css`) | About & Credits opens (`/credits`, main menu or settings menu) | `App.tsx`, `Credits.tsx` |
| `host.worker` (`@wizwar/host`, engine, AI, every expansion school; a Web Worker) | offline play starts (`/?offline`) | `offline/localHost.ts` ([offline.md](offline.md)) |
| `Workshop` (with `data/locales/en.workshop.json`, `workshop.css`), `Sandbox`, `BlockEditor` (a card built from blocks); the sandbox's AI `sandbox.worker` (engine + AI, a Web Worker) | the Card Workshop opens (`/workshop`, main menu); Try it | `App.tsx`, `workshop/` ([card-creator.md](card-creator.md)) |
| `ReportDialog` (with `capture`, `data/locales/en.report.json`), `ReportsAdmin` | Report a problem is pressed; `/?reports` | `diagnostics.ts`, `App.tsx` ([problem-reports.md](problem-reports.md)) |

`tools/check-bundle.mjs` (CI, after `npm run build`) reads `dist/index.html` to find what the first screen really
downloads (the entry script, every `modulepreload`ed chunk and linked stylesheets) and checks gzipped budgets (the
painted UI images are files on disk, not gzipped). Each expansion school's code loads on demand in its own chunk, and the card data and engine messages after the first screen (wiz-war-pjh.7); the first-screen CSS is the
painted main menu, and the board, game, Library, rules, settings and picker styles load with their chunks.
`tools/docs-drift.mjs` checks this table against the script:

| Budget (`check-bundle.mjs`) | Gzipped |
|---|---|
| `2D app (entry + preloaded chunks)` | 128 KB |
| `engine on the first screen (engine-core-*.js)` | 8 KB |
| `cards and engine text (engine-text-*.js, after the first screen)` | 24 KB |
| `rules engine (engine-rules-*.js, with the game)` | 66 KB |
| `3D board (Board3D-*.js)` | 110 KB |
| `glTF loader (Gltf-*.js, loaded only when a model exists)` | 30 KB |
| `tutorial (TutorialGame-*.js, lazy)` | 12 KB |
| `Card Workshop (Workshop-*.js + Sandbox-*.js, lazy)` | 15 KB |
| `sandbox result panel and set-ups (SandboxResult-*.js + SandboxSetup-*.js, lazy)` | 4 KB |
| `look-in-play picker (FxPicker-*.js, lazy)` | 6 KB |
| `look-in-play 3D vignette (FxStage3D-*.js, lazy; the 3D effect code is shared chunks)` | 3 KB |
| `block editor (BlockEditor-*.js, lazy: cards built from blocks)` | 6 KB |
| `Workshop editor, controls and preview (Editor, workshopControls, Preview, en.fx; lazy)` | 10 KB |
| `Malefic Curses shared code (engine-malefic-*.js, the hexes)` | 2 KB |
| `Hexcraft (engine-hexcraft-*.js, on demand)` | 5 KB |
| `Chaos (engine-chaos-*.js, on demand)` | 6 KB |
| `Necromancy (engine-necromancy-*.js, on demand)` | 5 KB |
| `Bestial Forces creature system (engine-bestial-*.js, with any of its schools)` | 12 KB |
| `Mythology (engine-mythology-*.js, on demand)` | 10 KB |
| `Totem (engine-totem-*.js, on demand)` | 5 KB |
| `Draconic (engine-draconic-*.js, on demand)` | 8 KB |
| `Grimoire (engine-grimoire-*.js, on demand)` | 12 KB |
| `sandbox AI worker (sandbox.worker-*.js, lazy)` | 84 KB |
| `offline match host (host.worker-*.js, lazy)` | 105 KB |
| `game art index (art-index-*.js, lazy)` | 12 KB |
| `Library art manifest (art-library-*.js, lazy)` | 16 KB |
| `Library (Library-*.js + LibraryPreview3D-*.js + SoundPreview-*.js)` | 20 KB |
| `rules illustrations (RulesFigures-*.js, lazy)` | 6 KB |
| `telemetry SDK (telemetrySdk-*.js, lazy)` | 50 KB |
| `first-screen styles (linked from index.html)` | 10 KB |
| `UI fonts, Latin (cinzel-*.woff2)` | 50 KB |
| `UI fonts, all scripts (*.woff2)` | 72 KB |
| `UI kit at 2x (assets/ui/*@2x.webp)` | 400 KB |
| `UI portrait backgrounds (assets/ui/*-portrait.webp)` | 100 KB |

Sizes come from a pure-JS gzip (`fflate`, level 9, fixed
header), so every machine and Node version measures the same bytes; it runs about 3% above `node:zlib`. The first
screen measured 148.3 KB (node:zlib) before wiz-war-e5f and 137.2 KB (fflate; 133.0 KB node:zlib) after: the Library
and rules text left the entry chunk, and the client build drops the art manifest's unused approval checklists and
notes. wiz-war-czh.29 took it from 150.5 KB to 133.1 KB (and the sandbox worker from 79.9 KB to 68.5 KB): the client
never bundles the whole art manifest (`artManifestView.ts`, applied by `wizwar-art-manifest-index` in
`vite.config.ts`): the first screen has only the menu's art (ui and non-voice audio), the game's index loads with the
game, board and voice lines (`gameArt.ts`, the `art-index` chunk), the Library's view with the Library and rules
(`artLibrary.ts`, `art-library`), and the worker gets none; English card text is made from the card data
(`englishLocale`) rather than bundling `en.json`; and the locale files' `_doc` notes are dropped (`wizwar-locale-docs`).
wiz-war-pjh.7 took it from 134.0 KB to 113.4 KB: the card data and engine messages (`engine-text`) left the first
screen. wiz-war-czh.30 (119.5 KB, React DOM about half of it) re-sized the budgets to what is shipped: the first
screen, engine core, Workshop, sandbox worker and offline host got room for the Classic Grimoire's core hooks (its
cards load on demand in `engine-grimoire`), and the 3D board, glTF loader, tutorial and Latin font budgets were
tightened to about 10-25% over their size. Keep the first screen under 128 KB so features have headroom.
