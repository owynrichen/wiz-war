# Wiz-War Online

![Wiz-War: the main menu with the painted, vine-wrapped title](docs/images/menu.webp)

Duel up to three other wizards in a shifting stone maze: sling spells, steal treasure and get home before you're
zapped. A web-based, multiplayer version of the board game **Wiz-War (8th edition)** for 2–4 players, with the Malefic Curses and Bestial Forces expansions, on a painted
2D board or a 3D tabletop, against friends or Casual, Tactical and Competitive computer opponents.

## Screenshots

| | |
|---|---|
| ![The 3D table from the Angled view: a stone maze on a wooden table with wizards in their home sectors and a Grendel creature (Bestial Forces) summoned beside the yellow wizard](docs/images/game-3d.webp) | ![The 2D board: a painted maze with glowing sector cracks, a selected Zot! card asking for a target](docs/images/board-2d.webp) |
| **3D table** (Angled view, with a summoned creature) | **2D board** |
| ![The basic tutorial: the Star sage guide explains moving and doors while the reachable squares and the door are highlighted](docs/images/tutorial.webp) | ![The illustrated rules: the Movement section with a board diagram of reachable squares and the Speedstone and Golem Form cards](docs/images/rules.webp) |
| **Tutorial** with a voiced guide and highlights | **Illustrated rules** |
| ![The Library showing the Fireball card drawn from its data with its painted illustration](docs/images/library-card.webp) | ![The Library showing the Werewolf Form 3D model with its animation states and look options](docs/images/library-model.webp) |
| **Library**: a card | **Library**: a 3D model and its animations |
| ![The Library's Tutorial voice page: every guide line by lesson, with its length](docs/images/library-voice.webp) | ![The Library on a phone: the Fireball card at full width](docs/images/phone-library.webp) |
| **Library**: the tutorial voice lines | **Phone** layout |
| ![The Card Workshop editor: a Fireball variant named Firebolt, with Basics, Rules text and Painting sections beside a live preview of the card](docs/images/workshop.webp) | ![The Card Workshop on a phone: the Firebolt variant's editor with a card strip and a Preview button](docs/images/phone-workshop.webp) |
| **Card Workshop**: the editor with the live card | **Card Workshop** on a phone |

Regenerate them with `npm run build && node tools/readme-shots.mjs` (Playwright and `cwebp`; our own art only).

## Features

- **2D and 3D boards:** a painted top-down board, or a 3D tabletop with modelled wizards, transformed forms,
  treasures and board objects, animation, spell effects, thrown dice and life dials. Camera views: Top, Angled,
  Follow, First person and per-player views, plus slow-motion replays of key moments.
- **Computer opponents** in three styles: Casual (loose, often random), Tactical (weighs every option, values
  survival and treasure) and Competitive (hunts weak wizards, always counters).
- **Tutorials** (basic and advanced) taught by a voiced, lip-synced 3D guide you choose (the Star sage or the Moon
  aunt), with highlighted squares and cards, Why? explanations and Skip.
- **Library** of every card, wizard and form, token, board, table piece, spell effect, sound, music track and tutorial
  voice line, with 3D previews and art status; it works on phones too.
- **Rules reference** with board diagrams and the real cards, searchable and opened in context from a match.
- **Painted UI:** parchment panels, gem buttons, a vine-wrapped title, painterly 3D looks (Hybrid by default) and
  motion that respects reduced-motion.
- **Audio:** music, sound effects, ambience and voice, each with its own volume, plus captions.
- **Settings and accessibility:** graphics, audio, gameplay, accessibility (reduced motion, high contrast, text size,
  colour-blind team colours), rebindable keys, and privacy controls; keyboard play and a WCAG 2.1 AA audit in CI.
- **Expansions and options of our own:** Malefic Curses, Bestial Forces (creatures, relics, Totem spirits, the
  Drake), the Black Cantrip and Custom Spellbook, the Classic Grimoire (a 16-card school in the spirit of the 9th
  edition), a 9th edition deck mode, and the rulebook's optional rules.
- **Card Workshop:** build your own cards from validated building blocks, preview them (card, 2D or 3D), try them in a
  sandbox against the AI, and share them with a code; a host can add them to a match.
- **Offline play:** an installable app with an in-browser host: play against the AI or pass-and-play without a connection.
- **Localization:** every string is translatable and every screen lays out right to left.

This first version includes:

- Base-game rules (rulebook v1.12 plus FAQ/errata v1.1).
- The seven base-game schools: White Cantrip, Alchemy, Conjuring, Elemental,
  Mentalism, Mutation, and Thaumaturgy (156 cards; 91 unique illustrations).
- 2D and 3D boards (a painted tabletop with modelled pieces, animation and effects), a Library of
  every card and piece, a rules reference, replays, and the whole game in any language.
- Board sides A and B for 2, 3, or 4 players.

> **Art & licensing:** Cards are drawn by the game from their data, with original painted
> illustrations, icons and frames (specs/004-card-system); the board floors, 3D models and
> effects are original art (data/art/manifest.json tracks every asset's source and approval).
> The publisher's card and board scans and the official rules/FAQ PDFs are **not** in this
> repository: they live on the private art share (`wiz-war-art/reference/`) and
> `npm run art:fetch-reference` copies them into git-ignored folders for private comparison
> (`?cards=scans`). `npm run art:check` lists anything that blocks a public release. See [docs/release/licensing-review.md](docs/release/licensing-review.md).

## Quick start

Requires Node.js 26 or newer.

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
npm run dev           # server with auto-reload (port 3000) + Vite client (port 5173)
npm test              # unit, scenario, AI, server, localization and message-soak tests (Vitest)
npm run test:changed  # only the tests affected by your uncommitted changes (fast inner loop)
npm run typecheck     # TypeScript across all workspaces
npm run lint          # Oxlint (correctness, TypeScript, React hooks; not type-aware); style is Prettier's job
npm run format        # Prettier (format:check to verify)
npm run build         # build the web client (needed before the browser tests)
npm run coverage      # tests with coverage (90% project target)
```

Quality gates before pushing: `npm run format`, `npm run -s typecheck`, `npm run -s lint`, `npm run -s format:check`, `npm test`, `npm run build`
(and `node tools/check-models.mjs` when art changed).

The repo-wide Prettier commit is listed in `.git-blame-ignore-revs`; run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame` skips it.

**Browser tests** (Playwright; each starts its own server on a spare port):

```bash
npm run e2e:all              # every suite, a few at a time (play, play3d, a11y, view, camera, clicks, library, settings, motion, rules, tutorial, pseudo, cards, perf3d...; list in tools/e2e-all.mjs)
node tools/e2e-all.mjs cards rules   # just some suites
npm run soak:i18n            # pseudo-locale soak: every screen in pseudo and pseudo-rtl (no English left, nothing clipped, RTL mirrored)
npm run e2e                  # smoke test against a running server (BASE=http://localhost:3000): a full game vs AI and its replay
npm run a11y                 # axe-core WCAG 2.1 AA audit, desktop and tablet, 2D and 3D; fails on error toasts
BASE=... node packages/client/e2e/perf3d.mjs   # 3D frame time and draw calls on phone/tablet/desktop profiles
npx tsx tools/soak.ts 200    # AI-vs-AI soak test with timing stats
npm run ci:timings           # per-job and per-step timings of the latest CI run for this branch
node tools/readme-shots.mjs  # regenerate the README screenshots in docs/images/ (needs a build and cwebp)
gh pr edit <n> --add-label full-e2e   # run the slow CI suites (counterPrompt, i18n soak) on a PR; or: gh workflow run ci --ref <branch>
```

**Art pipeline** (Blender and ComfyUI on the art PC, files through a shared folder; see
[docs/art-pipeline.md](docs/art-pipeline.md)):

```bash
npm run art:paths     # the shared folder's paths on both machines
npm run art:sync      # copy finished exports from the share into the repo (models, fx, boards...)
npm run art:manifest  # regenerate data/art/manifest.json (keeps sources and approvals)
npm run art:check     # what still blocks a public release (scans, stand-ins, unapproved art)
npm run art:check-pc  # is the art PC reachable and its ComfyUI queue idle (tools/artpc.mjs)
npm run art:fetch-reference  # copy the publisher scans and rules PDFs from the share into git-ignored folders
npm run art:comfy     # ComfyUI driver (check / run a workflow)
npm run art:pick      # local picker page for card illustrations (http://localhost:5197)
node tools/paint-cards.mjs | tools/paint-icons.mjs | tools/import-illustrations.mjs | tools/import-icons.mjs
node tools/check-models.mjs   # model budgets, clips and manifest consistency
npm run locale:extract        # regenerate data/locales/en.json (card text) from the card data
```

The tutorial guides' voices are made with the ComfyUI-ChatterboxTTS node and `tools/voice-gen.mjs`; see the
[voice acting pipeline](docs/architecture/audio-voice.md#voice-acting-pipeline).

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
| `AI_WORKERS` | one per spare core, at most 4 | Worker threads that run AI decisions off the event loop; `0` runs them inline |
| `DATA_DIR` | `./var` | Where matches and guests are stored. Running matches survive a restart. |
| `PERSIST` | `1` | Set to `0` to run without persistence |
| `RETENTION_DAYS` | `30` | Finished matches and inactive guests older than this are deleted on startup |
| `ALLOWED_ORIGINS` | *(none)* | Extra origins allowed to open WebSockets, comma-separated |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy, so per-IP limits use `X-Forwarded-For` |
| `TRUSTED_PROXY_CIDRS`, `CF_EDGE_SECRET` | *(none)* | Who may vouch for Cloudflare's `Cf-Connecting-Ip`; see [docs/self-hosting.md](docs/self-hosting.md) |

The full list (limits, reports, analytics, packs, metrics) is in [docs/self-hosting.md](docs/self-hosting.md).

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
  **Follow** (tracks the active wizard), or **First person** (through your
  wizard's eyes, or the watched wizard's when spectating; drag to look around,
  Q/E to turn, your own figure hidden and nearby walls faded); Top and Angled fit the board, every
  player's cards in play and life dial, and the card piles to the window. Each player
  has a view too (camera bar, **View** by their name, or keys 5–9) framing their
  wizard and play area. Pan with right-drag, Shift-drag, two-finger drag or
  Shift+arrows/WASD, within the table; **Reset view** (0) returns to the chosen view.
  **Replay** (P) re-plays the last key battle moment (damage, deaths, counters,
  attacks) in slow motion from a cinematic angle; **Auto-replay** does it for big
  moments (off with reduced motion); Skip or Escape ends it. Works in the match
  replay viewer too. Keyboard: 1–4 choose a view, Q/E rotate, R/F zoom. In 3D your hand fans out like held cards; drag a
  card onto a highlighted target to play it, or click as usual. Items and spells
  in play lie on the table beside each player's home. The board sits on a wooden table under
  a warm lamp, with a life dial per player and thrown dice for die rolls. Without WebGL support, the 3D option
  is disabled. Links can force a view with `?view=2d` or `?view=3d`.
- **Tutorial:** **Tutorial** in the main menu teaches the game in short lessons (basic, then advanced) against a
  scripted opponent. Pick your guide (the Star sage or the Moon aunt); they speak each line (captions in Settings →
  Audio), highlight what to click, and explain **Why?**; **Skip** goes on without doing a lesson. Links like
  `/tutorial/basic` start one directly.
- **Optional rules:** the host can turn on the rulebook's optional rules in the
  waiting room: Uncluttered Minds, Deadly Treasures, Heavy Items, Permanent
  Creations, Treasure Hunters, Refill to 7 (a 7-card start and a refill to 7), Treasures on the Lair, Attack again after a counter, a "9th edition feel" preset that turns on the 9th edition's rules at once, Giant Book of Spells (all schools), and
  Extended Play (3–4 VP).
- **Classic Grimoire:** an optional expansion of our own, one 16-card school in the spirit of the 9th edition
  (moving sectors and home bases, seam portals, new walls, Dagger, Drag, Reflection and more), turned on in the
  waiting room like the other expansions. A "9th edition deck" school mode plays with one shared 87-card deck of the
  9th edition's cards (ours where they match, plus the Grimoire).
- **Cards:** every card is drawn by the game from its data in your language: painted
  illustration, school seal, range and type icons, traits and the energy value it's worth.
- **Counterspells:** when you're attacked you respond in steps: pick the counter card, then its
  target, then energy, then confirm (or Pass).
- **Rules reference:** the **Rules** button in the header opens a searchable reference (turn
  structure, movement, walls and doors, attacks, spells, energy, durations, treasures, optional
  rules, reading a card); the **?** next to the phase opens the relevant section during a match.
  Links like `/rules/movement` open a section directly.
- **Language:** choose it in the lobby; it's saved on your profile. `?lang=pseudo` and
  `?lang=pseudo-rtl` are test languages (accented and longer; right to left).
- **Library:** the **Library** button in the header (outside a running game)
  opens a catalogue of every card, wizard and transformed form, token and
  object, board sector and layout, table piece, and spell effect. Entries
  show art, 3D previews you can turn, every animation state, the game data
  behind them, and their art status. Links like `/library/cards/elemental-fireball`
  open an entry directly. Artists and reviewers can filter by *Needs art*,
  *In review* or *Approved*.
- **Settings** (the **Settings** button or the O key) keep your choices on this device:
  - *Graphics*: quality, Look, table focus, table wood, card art, the 3D board on or off, shadows, effects detail,
    particle density, table props, a frame-rate cap (30, 60 or unlimited) and resolution scale; for the camera, the
    view a match starts in, auto-replay, camera shake, and first-person look sensitivity and invert.
  - *Audio*: a volume, mute and test button for master, music, sound effects, voice and ambience; ambience on or off,
    mute when the tab is hidden, the tutorial guide's voice, and voice captions (always, or only for unvoiced lines).
  - *Gameplay*: ask before ending Move and Cast with moves or plays left, or before casting; show legal moves; hints;
    animation speed; turn timer warning sounds.
  - *Accessibility*: reduced motion, high contrast, text size, colour-blind friendly team colours, and brief screen
    reader detail (the log and camera changes aren't read out).
  - *Controls*: every key below can be rebound (conflicts are flagged; **Reset keys** restores them), plus tap
    tolerance, 3D drag speed, and whether a left drag rotates or pans.
  - *Privacy*: performance reports on or off, reset your guest name and sign-in, and clear this site's data.
- **Keys** (defaults; change them in Settings → Controls): arrows or WASD move (Shift+them pans), Q/E rotate, R/F
  or +/- zoom, 1–4 camera views, 5–9 player views, 0 resets the view, P replays, O opens Settings; Enter confirms a
  path and Escape cancels (these and 5–9 are fixed).
- **Replays:** when a game ends, choose **Watch replay** or **Download replay**.
  The lobby also lists recent games and can open a downloaded replay file. A
  replay shows every player's hand; use ◀/▶ (or the arrow keys), Play (Space),
  or the slider. Replays are only available after a game has finished, so they
  can't be used to peek at hidden cards.

## Accessibility & devices

- The game is designed for desktop and tablet browsers; the menus, Library and rules also fit phones (the game's
  phone layout is part of the UI redesign, specs/007).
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
  screen readers (Settings → Accessibility can make that brief).
- Animations stop when the system's reduced-motion setting is on, or with Settings → Accessibility → Reduce motion.
- Settings → Accessibility also has high contrast, larger text and colour-blind friendly team colours; keys can be
  rebound in Settings → Controls.
- Every screen is translatable and lays out right to left; `npm run soak:i18n` checks it.
- CI runs an axe-core WCAG 2.1 AA audit of every screen, at desktop and tablet
  sizes.

## Repository layout

| Path | Contents |
|------|----------|
| `packages/engine` | Deterministic rules engine and all card implementations (pure TypeScript, no I/O) |
| `packages/ai` | AI players (`chooseAction`) |
| `packages/host` | The match host (clock, AI runner, store), shared by the server and the in-browser offline host |
| `packages/server` | HTTP and WebSocket server: lobby, matches, AI seats, reconnect, static files |
| `packages/client` | React 19 + Vite 6 web client (installable PWA) |
| `data/cards/schools/*.json` | Card data transcribed from the card images |
| `data/boards/sectors.json` | Digitized sector boards (walls, doors, homes, treasure starts) |
| `data/art/manifest.json` | Art manifest: image, source, and approval status for every card, board, token, model and effect |
| `data/art/*.json` | Art specs: card illustrations (prompts, staging, picks), icons and tokens, wizard and treasure kits, clips |
| `data/locales/` | Translatable text: interface (`en.ui.json`), Library, rules, engine messages (`engine/`), cards (`en.json`) |
| `assets/` | Shipped art: models, effects, board floors, card illustrations and icons, tokens |
| `art-source/` | Blender sources (Git LFS) |
| `tools/` | Art pipeline, Blender scripts (`tools/blender/`), ComfyUI driver, checks, soak and e2e runner |
| `specs/` | Feature specs (spec kit): see Documentation below |
| `docs/` | Architecture, protocol, security, deploy, art and localization guides |
| `.opencode/skills/` | Agent skills for the art workflow (Blender conventions, modelling, texturing, rigging, export, review) |

## Documentation

| Topic | Where |
|-------|-------|
| Engine, data contracts and network protocol | [docs/engine.md](docs/engine.md) |
| Security and threat model, abuse limits | [docs/security.md](docs/security.md) |
| Self-hosting (Docker, Compose, Kubernetes, config) | [docs/self-hosting.md](docs/self-hosting.md) |
| Deploying (Docker, HTTPS) | [docs/deploy.md](docs/deploy.md) |
| Runbooks: alerts, backup and restore, rollback | [docs/runbooks/](docs/runbooks/alerts.md) |
| Real-user performance findings | [docs/perf/](docs/perf/README.md) |
| Localization: how text is keyed, checks, adding a language | [docs/localization.md](docs/localization.md) |
| Art pipeline: Blender, ComfyUI, the shared folder, illustrations, icons | [docs/art-pipeline.md](docs/art-pipeline.md) |
| 3D style guide: models, sizes, budgets, animation, effects | [docs/3d-style-guide.md](docs/3d-style-guide.md) |
| Spell effects audit and proposals | [docs/fx-audit.md](docs/fx-audit.md) |
| Release: art replacement brief, licensing review | [docs/release/](docs/release/) |
| Technical architecture: overview, components, sequences, auth, threat model, observability | [docs/architecture/](docs/architecture/README.md) |

Feature specs:

| Spec | Feature |
|------|---------|
| [001](specs/001-wizwar-multiplayer/spec.md) | The multiplayer game: rules, lobby, matches, AI, replays (plus rules notes and scenarios) |
| [002](specs/002-wizard-appearance-picker/spec.md) | Wizard appearance picker |
| [003](specs/003-special-effects/spec.md) | Special effects |
| [004](specs/004-card-system/spec.md) | Data-driven, drawn cards |
| [005](specs/005-localization/spec.md) | Localization of the whole game |
| [006](specs/006-rules-reference/spec.md) | Rules reference and tutorial ([lesson plan](specs/006-rules-reference/tutorial-plan.md)) |
| [007](specs/007-ui-redesign/spec.md) | Painterly UI redesign (in progress) |
| [008](specs/008-treasure-style/spec.md) | Treasure style |
| [009](specs/009-problem-reports/spec.md) | Player problem reports |
| [010](specs/010-table-ready-catch-up/spec.md) | Hold play for the table, catch up on missed moves |
| [011](specs/011-menu-tour/spec.md) | Main menu tour |
| [012](specs/012-card-creator/spec.md) | Card creator (the Card Workshop) |
| [013](specs/013-malefic-curses/spec.md) | Malefic Curses expansion |
| [014](specs/014-bestial-forces/spec.md) | Bestial Forces expansion |
| [015](specs/015-black-cantrip-custom-spellbook/spec.md) | Black Cantrip and Custom Spellbook |
| [016](specs/016-workshop-improvements/spec.md) | Workshop improvements |
| [017](specs/017-offline-play/spec.md) | Offline play |
| [018](specs/018-ninth-edition-review/spec.md) | 8th vs 9th edition review |
| [019](specs/019-classic-grimoire/spec.md) | Classic Grimoire |
| [020](specs/020-workshop-redesign/spec.md) | Workshop redesign |

Contributor and agent conventions (beads, spec kit, localization rules, quality gates, session
completion) are in [AGENTS.md](AGENTS.md); the project principles are in
[.specify/memory/constitution.md](.specify/memory/constitution.md).

Task tracking uses [beads](https://github.com/gastownhall/beads) (`bd ready`,
`bd list`). `specs/001-wizwar-multiplayer/tasks.md` mirrors the bead IDs.

## Licence

The source code is under the [Apache License 2.0](LICENSE) (© 2026 Owyn Richen). The art, audio and generated media
are all rights reserved, and the "Wiz-War" name and the game belong to their rights holders. See
[LICENSING.md](LICENSING.md).

## Credits

- **Original game:** Wiz-War was designed by **Tom Jolly**. This app follows the Fantasy Flight Games edition
  (2012) and its expansions Malefic Curses (2013) and Bestial Forces (2014); earlier editions of Wiz-War came before
  it.
- **Fan project:** this is a free, non-commercial fan project. Wiz-War is a trademark of its owner. This project is
  not affiliated with, endorsed by or sponsored by the designer or any publisher of Wiz-War.
- **This project's assets:** the art, models, boards and cards were made for this project. Sound effects, music and
  the tutorial voices are credited per asset, with their licences (Kenney CC0 packs, Stable Audio Open, MusicGen
  CC-BY-NC 4.0, Chatterbox voices cloned from public-domain LibriVox readings) in
  [data/credits.json](data/credits.json), built from [data/art/manifest.json](data/art/manifest.json) by
  `node tools/credits.mjs`. Fonts: Cinzel and Cinzel Decorative (Natanael Gama) and Alegreya SC (The Alegreya
  Project Authors), SIL Open Font License 1.1. Runtime packages and their licences are listed there too.
- In the app: **About & Credits** on the main menu and in Settings (`/credits`).
