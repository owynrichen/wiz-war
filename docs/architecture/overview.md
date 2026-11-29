# Architecture overview

## System context

```mermaid
flowchart LR
  player([Player<br/>phone, tablet, desktop browser])
  host([Operator])
  artist([Art lead])
  subgraph prod[Production VM]
    caddy[Caddy<br/>TLS, reverse proxy]
    game[Wiz-War server<br/>Node 22]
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
    client[Web client<br/>React 18 SPA<br/>packages/client]
    b2d[2D SVG board]
    b3d[3D board<br/>react-three-fiber, lazy chunk]
    client --> b2d & b3d
  end
  subgraph node[Node server process<br/>packages/server]
    http[HTTP: static files, /api/*]
    ws[WebSocket /ws]
    mgr[MatchManager]
    engine["@wizwar/engine"]
    ai["@wizwar/ai"]
    store[FileStore]
    ws --> mgr --> engine
    mgr --> ai --> engine
    mgr --> store
  end
  files[(DATA_DIR<br/>matches/*.json, guests.json)]
  client -- JSON messages --> ws
  client -- GET assets, client bundle, replay --> http
  store --> files
```

- **Engine** (`packages/engine`): pure, deterministic rules. Shared by server, AI and client (the client uses its
  types, data and message formatting, and `replayMatch` for replays).
- **AI** (`packages/ai`): picks actions by simulating legal actions with the engine and scoring the result.
- **Server** (`packages/server`): one Node process, HTTP and WebSocket on the same port (`PORT`, default 3000).
  It is the only authority on game state.
- **Client** (`packages/client`): Vite-built React app served from `packages/client/dist`.
- **Store**: JSON files, written atomically (`packages/server/src/store.ts`). There is no database.

## Tech stack

| Area | Choice |
|---|---|
| Language | TypeScript 5, ES modules, npm workspaces (`engine`, `ai`, `server`, `client`) |
| Server | Node 22, `node:http`, `ws`, run with `tsx` (no compile step, see `Dockerfile` CMD) |
| Client | React 18, Vite, three.js via react-three-fiber and drei |
| Tests | Vitest (unit, coverage gate on engine/AI/server), Playwright scripts in `packages/client/e2e` |
| Lint and format | ESLint, Prettier |
| Hosting | Docker image, docker-compose with Caddy 2 for automatic HTTPS |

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
`AI_DELAY`, `ALLOWED_ORIGINS`, `TRUST_PROXY`, `NEW_GUESTS_PER_MINUTE`, `CONNECTIONS_PER_IP`, `APP_VERSION`. See
[../deploy.md](../deploy.md).

## Build and release

- `npm run build` builds the client. The server runs from TypeScript sources with `tsx`.
- **Version stamping**: `scripts/version.mjs` derives the version from git (or `APP_VERSION`). The server reports it
  at `/api/version` with the version of the client bundle on disk (`dist/version.json`), so clients can tell when a
  newer build is being served.
- **Docker**: a two-stage `Dockerfile`; `assets/` is copied in an early layer so it stays cached; the version is
  set last.
- **CI** (`.github/workflows/ci.yml`):

```mermaid
flowchart LR
  push[push / PR] --> game[typecheck, build,<br/>bundle and model budgets]
  push --> test[vitest, 2 shards] --> cov[coverage gate ≥ 90% lines<br/>engine, AI, server]
  push --> docker[docker build + smoke test<br/>health, version, assets, compose config]
  push --> e2e[e2e 2D: play, a11y, view toggle,<br/>Library, look]
  push --> e2e3d[e2e 3D: camera, game]
```

Deploying is manual: `DOMAIN=… ./deploy/deploy.sh` on the VM.
