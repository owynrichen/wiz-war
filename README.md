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
npm run test:changed  # only the tests affected by your uncommitted changes (fast inner loop)
npm run e2e:all    # every browser test, in parallel, against its own local server (after npm run build)
npm run ci:timings # per-job and per-step timings of the latest CI run for this branch
npm run typecheck
npm run e2e        # browser smoke test: plays a full game vs AI and its replay (server must be running; BASE=http://localhost:3000)
npm run a11y       # accessibility audit (axe-core, WCAG 2.1 AA) at desktop and tablet sizes; same requirements
npx tsx tools/soak.ts 200   # AI-vs-AI soak test with timing stats
```

### Deploying

To run on a VM with Docker and automatic HTTPS, use
`DOMAIN=your.host ./deploy/deploy.sh`. See [docs/deploy.md](docs/deploy.md).

### Versioning

Every commit has its own version, so there's nothing to bump by hand. The
format is `<package.json version>+<commit count>.<short sha>`, for example
`0.1.0+56.ab12cd3`. It's computed by `scripts/version.mjs`.

- The game server logs its version at startup, serves it at `/api/version`, and
  sends it in the WebSocket `welcome` message.
- The game client shows its own build version. If the server's version
  differs, it's shown next to it.
- A **Reload** banner appears only when the server is serving a newer client
  build than the one in your tab, because reloading fixes exactly that case.
  The build writes `dist/version.json`, and `/api/version` reports both
  `version` (server) and `client` (the bundle being served).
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
  a prompt lists your possible responses. If you don't answer within 30 seconds,
  the prompt passes automatically. Discard and choice prompts are resolved for
  you the same way.
- **Turn timer:** each turn has a clock, 2 minutes by default (the host can
  change it or turn it off). When it runs out, your turn ends and you draw as
  many cards as allowed. After 3 timeouts in a row you're treated as away, and
  the match's disconnect policy applies: the AI takes over, or your wizard
  forfeits.
- **Discard & Draw:** click cards to mark them for discard, then choose how many
  cards to draw.
- **3D view:** use the **2D / 3D** switch in the header to show the board in
  3D. Drag to orbit and scroll to zoom. Your choice is remembered, and the 3D
  graphics only download when you pick it. Camera views: **Top**, **Angled**,
  or **Follow** (tracks the active wizard). Keyboard: 1–3 choose a view, Q/E
  rotate, R/F zoom. In 3D your hand fans out like held cards; drag a
  card onto a highlighted target to play it, or click as usual. Items and spells
  in play lie on the table beside each player's home. The board sits on a wooden table under
  a warm lamp, with a life dial per player and thrown dice for die rolls. Without WebGL support, the 3D option
  is disabled. Links can force a view with `?view=2d` or `?view=3d`.
- **Optional rules:** the host can turn on the rulebook's optional rules in the
  waiting room: Uncluttered Minds, Deadly Treasures, Heavy Items, Permanent
  Creations, Treasure Hunters, Giant Book of Spells (all schools), and
  Extended Play (3–4 VP).
- **Library:** the **Library** button in the header (outside a running game)
  opens a catalogue of every card, wizard and transformed form, token and
  object, board sector and layout, table piece, and spell effect. Entries
  show art, 3D previews you can turn, every animation state, the game data
  behind them, and their art status. Links like `/library/cards/elemental-fireball`
  open an entry directly. Artists and reviewers can filter by *Needs art*,
  *In review* or *Approved*.
- **Replays:** when a game ends, choose **Watch replay** or **Download replay**.
  The lobby also lists recent games and can open a downloaded replay file. A
  replay shows every player's hand; use ◀/▶ (or the arrow keys), Play (Space),
  or the slider. Replays are only available after a game has finished, so they
  can't be used to peek at hidden cards.

## Accessibility & devices

- The game is designed for desktop and tablet browsers.
  - Under 1000 px wide (tablet portrait), the layout becomes a single column:
    the board at full width, and your hand pinned to the bottom.
  - On touch screens, tap a card to select it; its text appears in the side
    panel.
- Everything can be done with the keyboard:
  - Arrow keys or WASD move your wizard.
  - Cards, targets, and options are buttons. Every targeted option is also
    listed in the side panel.
  - Prompts take focus, and Escape cancels a selection.
- Player names use high-contrast tints, and the game log is announced to
  screen readers.
- Animations stop when the system's reduced-motion setting is on.
- CI runs an axe-core WCAG 2.1 AA audit of every screen, at desktop and tablet
  sizes.

## Repository layout

| Path | Contents |
|------|----------|
| `packages/engine` | Deterministic rules engine and all card implementations (pure TypeScript, no I/O) |
| `packages/ai` | AI players (`chooseAction`) |
| `packages/server` | HTTP and WebSocket server: lobby, matches, AI seats, reconnect, static files |
| `packages/client` | React + Vite web client |
| `data/cards/schools/*.json` | Card data transcribed from the card images |
| `data/boards/sectors.json` | Digitized sector boards (walls, doors, homes, treasure starts) |
| `data/art/manifest.json` | Art manifest: image, source, and approval status for every card, board, and token |
| `specs/001-wizwar-multiplayer` | Spec, plan, tasks, rules notes, and canonical scenarios |
| `docs/engine.md` | Engine API, data contracts, and network protocol |

Task tracking uses [beads](https://github.com/gastownhall/beads) (`bd ready`,
`bd list`). `specs/001-wizwar-multiplayer/tasks.md` mirrors the bead IDs.
