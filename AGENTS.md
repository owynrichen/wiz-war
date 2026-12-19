Use beads for task tracking
Use spec kit for spec writing and ensure spec tasks stay synchronized with beads

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds (`npm run -s typecheck`, `npm run -s lint`, `npm test`, `npm run build`)
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - Use `gh` to confirm the latest push has passing CI checks before handoff
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->

## Formatting

Run `npm run format` (Prettier, config in `.prettierrc` / `.prettierignore`) before committing; CI runs
`npm run format:check` in the typecheck/lint job and fails on unformatted files.

## Parallel agents

When more than one agent works at once, every agent that edits code works in its own git worktree, never in the
shared main checkout:

- **Create it** with OpenCode's worktree tool (or `git worktree add ../wiz-war-<task> -b <task> origin/main`), run
  `npm ci` there, and work, build and test only inside it. Its `dist`, test servers and ports are its own (pick ports
  away from 3000/5173 and from other agents).
- **Land it through a pull request** (docs/architecture/ci.md#landing-changes): commit on the worktree's branch,
  `git fetch && git rebase origin/main`, re-run the gates the rebase could affect, then
  `git push -u origin HEAD`, `gh pr create --fill --base main` and `gh pr merge --auto --squash --delete-branch`.
  It lands when the `ci-ok` check is green (docs-only PRs skip e2e, so they land in minutes). Watch it with
  `gh pr checks --watch`; if it fails, fix on the branch and push again. Don't push to `main` directly (still possible
  until the ruleset is on, but it skips review of the PR lane). Resolve conflicts at rebase; never `git stash` or reset
  files in another agent's checkout. Remove the worktree when the PR has merged.
- **Flaky tests**: never just re-run. A test that needed a re-run twice goes into `tools/quarantine.json` with an open
  bead and an expiry at most 14 days out (docs/architecture/ci.md#quarantine).
- **Shared resources stay one at a time**: the art PC's GPU (Blender, ComfyUI, MusicGen, Stable Audio: check
  the ComfyUI queue is idle first with `npm run art:check-pc`; addresses are in `tools/artpc.mjs`, see
  `docs/architecture/remote-access.md`) and the art share are outside git.
- **Exceptions**: docs-only or art-only work that doesn't build or run tests may use the main checkout, committing only
  its own files by path.

## Choosing a model for subagents

Pick the cheapest model that can do the task well; CI, review pages and Owyn's approvals are the safety net.
Look up exact IDs with OpenCode's `models` tool (prices in USD per million tokens, input / output, as of 2026-12):

| Tier | Models | Use for |
| --- | --- | --- |
| Top ($4–8 / $20–40) | Claude Opus 5.5, GPT-6.3 Astra | The coordinating session; long-running helpers that carry a lot of history (the art pipeline); hard debugging (races, flaky root causes, engine rules bugs); rules and spec design; reviewing big changes from cheaper models |
| Mid ($1–3 / $5–15) | **Claude Sonnet 5.5 (default)**, GPT-6.2 Sol, Gemini 4 Neon, GPT-5.3 Codex, Grok 4.7 | Most build work: features that follow existing patterns, VFX and UI, e2e/unit tests, docs, CI tweaks, refactors |
| Low-mid ($1 / $5) | GPT-6.1 Terra, MAI Code 2 | Mechanical, well-specified changes: renames, string/locale moves, small fixes with a clear repro |
| Cheap ($0.10 / $0.50) | Claude Haiku 5.5, GPT-6 Luna, MAI Code 2 Flash | Read-only exploration and searches, log/CI triage, summarising, bead bookkeeping, recording approvals |

- Default subagents to **Sonnet**; escalate to Opus when a task has failed twice on a cheaper model, touches security
  or secrets in a non-obvious way, or needs judgement across many systems.
- Have an Opus pass review large Sonnet-built changes (big VFX or engine work) before they go to Owyn.
- Don't use the cheap tier for anything that writes engine rules, security-sensitive config, or public docs about the
  deployment (what not to publish matters).

## Publisher reference material

The published card/board scans and the official rules/FAQ PDFs are copyrighted and must never be committed: they
live on the art share in `wiz-war-art/reference/` (cards/, boards/, rules/). `npm run art:fetch-reference` copies
them into the git-ignored `assets-private/` and `reference-private/` for private comparison (`?cards=scans`). Commit
with your personal git email, never a work address.

## Architecture docs

Any change that adds or changes a system, protocol, data format, pipeline, security boundary or CI job must update
the relevant `docs/architecture/` page in the same change: add new pages to the table in
`docs/architecture/README.md`, and bump the page's `Last reviewed:` line and its date there. Validate every new or
changed Mermaid diagram with `npx -y -p @mermaid-js/mermaid-cli mmdc -i <file> -o <tmp>`; `npm test` runs
`packages/server/test/docs.test.ts` (links, repo paths, dates, diagram lint). This is part of "done".

## Localization (required for every feature)

Every player-visible string is localizable from the start (constitution III, docs/localization.md):
- Client UI: `t('area.key', { name })` from `packages/client/src/i18n.ts`, English in `data/locales/en.ui.json`
  (Library text: `en.library.json`). Never put English directly in JSX, `title`, `aria-label`, `alt` or `placeholder`
  (`packages/client/test/rawStrings.test.ts` fails on it).
- Engine and server: return/log/throw messages, `m('area.key', params)` with `card(defId)`, `list([...])`,
  `objectMsg(kind)`; English in `data/locales/engine/en.*.json`. Never paste a message into a template string.
- Names and numbers are placeholders; plurals use `{n, plural, one {...} other {...}}`; lists, dates and numbers
  use the `format*` helpers; CSS uses start/end, not left/right.
- Before calling a feature done: `npm test` (includes the message soak) and `npm run soak:i18n` (browser, pseudo and
  pseudo-rtl, needs `npm run build`).

## Active Technologies
- TypeScript 7 (native `tsc`), Node 26, ES modules, npm workspaces: `engine` (pure rules), `ai`, `host` (the match host shared by the server and the in-browser offline host), `server` (Node `node:http` + `ws`, run with `tsx`), `client` (React 19, Vite 6, react-three-fiber and drei, `vite-plugin-pwa`)
- Vitest 5 (with fast-check property tests and a nightly Stryker mutation pass), Playwright e2e, Oxlint (replaced ESLint) and Prettier
- Storage: JSON file stores for guests, matches, packs and problem reports under `DATA_DIR` (`packages/server/src/store.ts`); IndexedDB offline in the browser
- Deploy: Docker, or Kubernetes with Argo CD (`deploy/k8s`)

## Recent Changes
- Workshop redesign (specs/020, WR-1 to WR-7); Classic Grimoire and the 9th edition deck (specs/019); Bestial Forces complete (specs/014); offline play (specs/017)
- Protocol 6, `RULES_VERSION` 3; TypeScript 7 + Oxlint (wiz-war-9q0z); Vite 8 was reverted (#346), redo tracked in `wiz-war-019d`
