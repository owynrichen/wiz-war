# Technical architecture

Last reviewed: 2026-12-18

The architecture docs (beads `wiz-war-etf`). Each doc is written from the code; file paths are given so you can
check them.

| Doc | What it covers | Last reviewed |
|---|---|---|
| [typescript-7-migration.md](typescript-7-migration.md) | Migration of `tsc` to TypeScript 7 and of ESLint to Oxlint (done, wiz-war-9q0z) | 2026-12-17 |
| [overview.md](overview.md) | System context, containers, tech stack, deployment, build, bundles and lazy chunks | 2026-12-18 |
| [components.md](components.md) | Components inside each package and the data contracts between them | 2026-12-14 |
| [sequences.md](sequences.md) | Use cases and sequence diagrams for the main flows | 2026-12-07 |
| [auth.md](auth.md) | Identity, authentication (token expiry and rotation), authorization, abuse limits | 2026-12-20 |
| [threat-model.md](threat-model.md) | STRIDE per trust boundary, mitigations and open risks | 2026-12-17 |
| [observability.md](observability.md) | Server and browser logs, traces and metrics, the relay, the collector stack and log store, gameplay analytics and its metrics | 2026-12-13 |
| [problem-reports.md](problem-reports.md) | Player problem reports: the form and what it captures, the endpoint, storage and retention, the admin viewer, reproduce, `npm run reports` | 2026-12-20 |
| [ci.md](ci.md) | CI lanes (PR, main, nightly), jobs, shards, caches, e2e suites, visual regression, no-win servers and `E2E_SCENARIO` | 2026-12-20 |
| [protocol-fuzz.md](protocol-fuzz.md) | The local server and protocol fuzzer (spec 021 WS3): scenarios, gates, the `protocol-fuzz` workflow | 2026-12-20 |
| [client-chaos.md](client-chaos.md) | Client chaos and monkey testing (spec 021 WS4): the seeded monkey, detectors, sizes and browsers, the `client-chaos` workflow | 2026-12-20 |
| [offline-adversity.md](offline-adversity.md) | Offline and PWA adversity harness (spec 021 WS5): flaps, deploy mid-session, full disk, old saves, two tabs, lifecycle; the `offline-adversity` workflow | 2026-12-20 |
| [change-safety.md](change-safety.md) | How a change is proven safe: local gates, CI, promote, production signals, data safety, process; promote checklist, rollback, the gap review | 2026-12-16 |
| [secrets.md](secrets.md) | Secrets inventory: where each lives, what uses it, scope, expiry, rotation steps, leak impact, the monthly expiry check | 2026-12-12 |
| [settings.md](settings.md) | Player settings store, URL overrides, migrations, the settings menu | 2026-12-10 |
| [ui-design-system.md](ui-design-system.md) | Design tokens, the painted 9-slice kit, components, the game stage (redesign in progress) | 2026-12-14 |
| [tutorial.md](tutorial.md) | Scenarios, lessons, scripted opponents, snapshots and restart, the client run and guide overlay, the main menu tour | 2026-12-12 |
| [asset-pipeline.md](asset-pipeline.md) | Models, effects, boards, card art, UI kit and audio from the art PC into the repo, their checks, and the README screenshots | 2026-12-13 |
| [remote-access.md](remote-access.md) | Reaching the art PC and NAS share over Cloudflare WARP, `tools/artpc.mjs`, `art:check-pc`, travel checklist | 2026-12-04 |
| [audio.md](audio.md) | Audio engine, buses, sound effects, music and tension, ambience beds, tutorial voice, visualisers | 2026-12-20 |
| [audio-music-nodes.md](audio-music-nodes.md) | ComfyUI MusicGen node survey and the `wizwar_musicgen` decision | 2026-12-04 |
| [audio-voice.md](audio-voice.md) | Tutorial voice: the voice acting pipeline (ComfyUI-ChatterboxTTS nodes, models, workflows, `voice-gen.mjs`, approval), TTS research, the removed `wizwar_tts` node, lip sync and the Library's Tutorial voice section | 2026-12-13 |
| [board-debug.md](board-debug.md) | The developer board debug overlay (`?debug`): coordinates, walls and doors, sight, objects and effects, the AI's last move | 2026-12-10 |
| [rendering-3d.md](rendering-3d.md) | 3D board, models, effects, cameras, focus, table, performance, 2D top-down renders | 2026-12-17 |
| [replay-persistence.md](replay-persistence.md) | Stored matches, restore, replays, tutorial replays | 2026-12-20 |
| [ai.md](ai.md) | The AI player | 2026-12-13 |
| [card-creator.md](card-creator.md) | Card Workshop (phases 0-3 built): custom card schema, building-block interpreter, pack store and share codes, host option, replays, limits | 2026-12-20 |
| [card-creator-fuzz.md](card-creator-fuzz.md) | Card creator fuzzing (spec 021 WS2): grammar generator and hostile mutators through the validator, estimator, engine, AI and `POST /api/packs`; nightly workflow | 2026-12-20 |
| [dice.md](dice.md) | Dice rolls: the one roll helper and its `die` event, and how clients show every roll | 2026-12-15 |
| [expansions.md](expansions.md) | Malefic Curses and Bestial Forces: expansion data and loading, the match option, protocols 2 and 4, hexes, teleportation, flash energy, creatures; the Classic Grimoire; the Library's Left out section | 2026-12-18 |
| [offline.md](offline.md) | Offline play (design): the shared MatchHost, the in-browser host and transport, service worker and packs, IndexedDB, vs AI and pass-and-play, mobile, stale-tab updates | 2026-12-19 |
| [../self-hosting.md](../self-hosting.md) | Generic self-hosting guide: Docker, Compose with Caddy, Kubernetes base, every env var, backups, upgrades, PWA (no personal infrastructure) | 2026-12-18 |
| [deploy-selfhosted.md](deploy-selfhosted.md) | Self-hosted deploy plan: k3s + Argo CD vs Proxmox LXC, the recommended k3s design, implementation beads | 2026-12-14 |

## Keeping these docs current

- Any change that adds or changes a system, protocol, data format, pipeline, security boundary or CI job updates the
  relevant page here in the same change, adds new pages to the table above, and bumps the page's `Last reviewed:`
  line and its date in the table. It is part of "done" (AGENTS.md, and the spec kit's tasks template).
- Validate every new or changed Mermaid diagram with `npx -y -p @mermaid-js/mermaid-cli mmdc -i <file> -o <tmp>`.
- `packages/server/test/docs.test.ts` checks that every page has a `Last reviewed:` line, that relative links and
  backticked repo paths resolve, that each Mermaid block starts with a known diagram type, and runs a structural lint
  over it: balanced quotes and brackets, `@` or `;` in unquoted flowchart labels, and semicolons in sequence notes. No
  lightweight parser covers flowcharts and sequence diagrams (mermaid itself needs a DOM), so `mmdc` is the real check.

## Subsystem deep dives

| Subsystem | Doc |
|---|---|
| Engine rules, state machine, protocol | [../engine.md](../engine.md) |
| Engine targeting, legal actions, card registry | [components.md#engine-wizwarengine](components.md#engine-wizwarengine) |
| AI | [ai.md](ai.md) |
| Replay and persistence | [replay-persistence.md](replay-persistence.md), [sequences.md#reconnect-and-restore](sequences.md#reconnect-and-restore) |
| Tutorials | [tutorial.md](tutorial.md) |
| Settings | [settings.md](settings.md) |
| UI redesign | [ui-design-system.md](ui-design-system.md), [../../specs/007-ui-redesign/](../../specs/007-ui-redesign/) |
| Localization | [../localization.md](../localization.md) |
| Card system | [../../specs/004-card-system/](../../specs/004-card-system/) |
| Art and audio pipeline | [asset-pipeline.md](asset-pipeline.md), [../art-pipeline.md](../art-pipeline.md), [audio.md](audio.md), [audio-voice.md](audio-voice.md) |
| 3D rendering and effects | [rendering-3d.md](rendering-3d.md), [../3d-style-guide.md](../3d-style-guide.md), [../fx-audit.md](../fx-audit.md), [../../specs/003-special-effects/](../../specs/003-special-effects/) |
| 2D top-down renders and caching | [rendering-3d.md#2d-board-top-down-renders](rendering-3d.md#2d-board-top-down-renders) |
| Telemetry | [observability.md](observability.md) |
| Security | [auth.md](auth.md), [threat-model.md](threat-model.md), [../security.md](../security.md) |
| CI and tests | [ci.md](ci.md) |
| Deploy | [../deploy.md](../deploy.md), [deploy-selfhosted.md](deploy-selfhosted.md) |
