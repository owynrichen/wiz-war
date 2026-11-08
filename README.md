# Wiz-War Online

A web-based, multiplayer version of the board game **Wiz-War (8th edition)** for
2–4 players, with Casual, Tactical, and Competitive computer opponents.

This first version includes:

- Base-game rules (rulebook v1.12 plus FAQ/errata v1.1).
- The seven base-game schools: White Cantrip, Alchemy, Conjuring, Elemental,
  Mentalism, Mutation, and Thaumaturgy (156 cards).
- Board sides A and B for 2, 3, or 4 players.

> **Art & licensing:** The card and board images in `assets/` are scans of the
> published game and are for private/development use only. They must be
> replaced before any public release (see `specs/001-wizwar-multiplayer/spec.md`).

## Quick start

Requires Node.js 22+.

```bash
npm install
npm run build      # build the web client
npm start          # serve game + API on http://localhost:3000
```

Open http://localhost:3000, enter a name, and create a match:

- **Play against the AI:** choose the number of players and an AI style for the
  empty seats, then click **Start match**.
- **Play with friends:** create a match and share the invite link shown in the
  waiting room (`http://<host>:3000/?join=<id>`). Anyone who opens it takes a
  free seat. Seats you leave open are filled by the AI when the match starts,
  unless you choose "Leave empty".

### Development

```bash
npm run dev        # server with auto-reload (port 3000) + Vite client (port 5173)
npm test           # unit, scenario, AI, and server tests (Vitest)
npm run typecheck
npm run e2e        # browser smoke test: plays a full game vs AI (server must be running; BASE=http://localhost:3000)
npx tsx tools/soak.ts 200   # AI-vs-AI soak test with timing stats
```

### Versioning

Every commit has its own version, so there's nothing to bump by hand. The
format is `<package.json version>+<commit count>.<short sha>`, for example
`0.1.0+56.ab12cd3`. It's computed by `scripts/version.mjs` (and by
`backend/src/version.js` for the asset tools backend).

- The game server logs its version at startup, serves it at `/api/version`, and
  sends it in the WebSocket `welcome` message.
- Both web UIs show their own build version and the server's version. If the
  two differ (a stale browser tab), the game client offers to reload.
- To release a new major or minor version, change `version` in the root
  `package.json`.
- Set `APP_VERSION` to override the version when deploying without a `.git`
  directory.

Environment variables:

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | HTTP/WebSocket port |
| `AI_DELAY` | `600` | Milliseconds before each AI move |
| `DATA_DIR` | `./var` | Where matches and guests are stored. Running matches survive a restart. |
| `PERSIST` | `1` | Set to `0` to run without persistence |
| `RETENTION_DAYS` | `30` | Finished matches and inactive guests older than this are deleted on startup |
| `ALLOWED_ORIGINS` | *(none)* | Extra origins allowed to open WebSockets, comma-separated |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy, so per-IP limits use `X-Forwarded-For` |

See [docs/security.md](docs/security.md) for the threat model and abuse limits.

## How to play (UI)

- **Move:** click a highlighted square next to your wizard, or use the arrow
  keys / WASD.
- **Cast a spell or play an item:** click a card in your hand, then click a
  highlighted target on the board. Spells without a board target (for example
  Dispel, Lightning Bolt directions, or global spells) appear as buttons in the
  side panel. Use the energy chips to boost a spell with an energy card.
- **Carried items and maintained spells** are shown to the right of your hand.
  Click one to use it, or click **End** to end a maintained spell.
- **Counter spells:** when you are attacked, or someone picks up your treasure,
  a prompt lists your possible responses. If you don't answer within 30 seconds
  (configurable), the prompt passes automatically.
- **Discard & Draw:** click cards to mark them for discard, then choose how many
  cards to draw.

## Repository layout

| Path | Contents |
|------|----------|
| `packages/engine` | Deterministic rules engine and all card implementations (pure TypeScript, no I/O) |
| `packages/ai` | AI players (`chooseAction`) |
| `packages/server` | HTTP and WebSocket server: lobby, matches, AI seats, reconnect, static files |
| `packages/client` | React + Vite web client |
| `data/cards/schools/*.json` | Card data transcribed from the card images |
| `data/boards/sectors.json` | Digitized sector boards (walls, doors, homes, treasure starts) |
| `backend/`, `frontend/` | Asset import & review tooling (separate apps, see below) |
| `specs/001-wizwar-multiplayer` | Spec, plan, tasks, rules notes, and canonical scenarios |
| `docs/engine.md` | Engine API, data contracts, and network protocol |

Task tracking uses [beads](https://github.com/gastownhall/beads) (`bd ready`,
`bd list`). `specs/001-wizwar-multiplayer/tasks.md` mirrors the bead IDs.

## Asset import & review tools

A separate web app in `backend/` and `frontend/` is used to review the asset
images, edit their metadata, and produce canonical asset data. Its tasks are in
`specs/001-wizwar-multiplayer/tasks-asset-review.md`.

### Prepare Assets

Generate the canonical manifest before starting the app:

```sh
python3 tools/asset-import/generate_manifest.py \
  --spec-dir specs/001-wizwar-multiplayer/sources \
  --out assets/manifest.json \
  --assets-list assets/assets_list.txt \
  --cards-json assets/cards.json
```

### Backend

```sh
cd backend
npm install
npm test
npm run coverage
npm start
```

### Frontend

```sh
cd frontend
npm install
npm run build
npm run dev
```

### Quality Gate

The repository uses a local backend quality gate script and CI coverage checks.

```sh
sh scripts/check-backend-quality.sh
```

This must pass with at least 80% backend line coverage.

