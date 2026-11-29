# Technical architecture

First version of the architecture docs (beads `wiz-war-etf`). Each doc is written from the code; file paths are
given so you can check them. When the code changes, update the doc in the same change.

| Doc | What it covers |
|---|---|
| [overview.md](overview.md) | System context, containers, tech stack, deployment, build and release |
| [components.md](components.md) | Components inside each package and the data contracts between them |
| [sequences.md](sequences.md) | Use cases and sequence diagrams for the main flows |
| [auth.md](auth.md) | Identity, authentication and authorization |
| [threat-model.md](threat-model.md) | STRIDE per trust boundary, mitigations and open risks |
| [observability.md](observability.md) | What is logged and measured today, and a proposal |

## Subsystem deep dives

| Subsystem | Doc |
|---|---|
| Engine rules, state machine, protocol | [../engine.md](../engine.md) |
| Engine targeting, legal actions, card registry | [components.md#engine-wizwarengine](components.md#engine-wizwarengine) |
| AI | [components.md#ai-wizwarai](components.md#ai-wizwarai) |
| Replay and persistence | [sequences.md#reconnect-and-restore](sequences.md#reconnect-and-restore), [sequences.md#replay](sequences.md#replay) |
| Localization | [../localization.md](../localization.md) |
| Card system | [../../specs/004-card-system/](../../specs/004-card-system/) |
| Art pipeline | [../art-pipeline.md](../art-pipeline.md) |
| 3D rendering and effects | [../3d-style-guide.md](../3d-style-guide.md), [../fx-audit.md](../fx-audit.md), [../../specs/003-special-effects/](../../specs/003-special-effects/) |
| 2D top-down renders and caching | [components.md#client-wizwarclient](components.md#client-wizwarclient) |
| Security | [../security.md](../security.md) |
| Deploy | [../deploy.md](../deploy.md) |

`packages/server/test/docs.test.ts` checks that relative links in `docs/architecture/` resolve and that each
Mermaid block starts with a known diagram type.
