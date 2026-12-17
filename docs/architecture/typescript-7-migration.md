# TypeScript 7 migration plan

Last reviewed: 2026-12-17

Plan for bead `wiz-war-9q0z`. Written from an investigation on 2026-12-17 (throwaway worktree on `origin/main`,
TypeScript 5.9.3 baseline, 7.0.2 trial). Nothing here is applied yet.

## Summary

- The December failure on Dependabot #95 was **not** a compiler problem. Every red job (typecheck/lint, both test
  shards, the AI slow lane) died at `npm ci` with `ERESOLVE`: `typescript-eslint` declares the peer range
  `typescript >=4.8.4 <6.1.0`, and #95 put `typescript@7.0.2` at the root. The "accepts at most 1 arg(s), received 2"
  message in the bead did not reproduce anywhere (see "tsc CLI" below); do not chase it.
- With TypeScript 7.0.2 installed, **`npm run typecheck` passes with zero errors and zero config changes**, the
  build passes, and the engine suite (934 tests), the AI slow lane and `locale:extract` behave exactly as on 5.9.
- The one real blocker is `typescript-eslint`. It still needs the TS 6 compiler API (TS 7.0 ships none; a new API
  arrives in 7.1, now at `7.1.1-rc`), and its tracking issue
  ([#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940)) is open. Running ESLint on TS 7
  crashes with `typescript-eslint does not support TS 7.0`.
- Official path (TypeScript 7.0 announcement): keep **`typescript` as an npm alias of `@typescript/typescript6`**
  for ESLint and any other API consumer, and add **`@typescript/native`** as an alias of `typescript@^7` for the
  `tsc` binary. Verified working here: `npm ci --dry-run` is clean, `npx tsc` is 7.0.2, ESLint runs.
- Typecheck time on this Mac: **28.3 s (5.9.3) vs 3.6 to 5.3 s (7.0.2)**, about 5 to 8 times faster.

Recommendation: do it now, as the side-by-side setup. Effort about 3 to 4 hours, low risk, one-line rollback.

## Findings

### 1. Typecheck

`npm run typecheck` is `tsc -p packages/engine && tsc -p packages/ai && tsc -p packages/host && tsc -p packages/server
&& npm run typecheck -w @wizwar/client` (client: `tsc -p . && tsc -p tsconfig.sw.json`).

| Check | Result on 7.0.2 |
|---|---|
| Type errors | 0 (exit 0 across all packages and `tsconfig.sw.json`) |
| New type errors by category | none to categorise |
| `tsc` CLI changes | Only one affects us in principle: 7.0 refuses file paths on the command line when the cwd holds a `tsconfig.json` (needs `--ignoreConfig`). All our calls are `tsc -p <dir>` with no files, so unaffected. The "at most 1 arg" text is not a `tsc` message we could reproduce |
| `tsconfig.base.json` | `target ES2022`, `module ESNext`, `moduleResolution Bundler`, `strict`, `esModuleInterop`, `isolatedModules`, `noEmit`, `types: ["node"]`. None is a removed option (7.0 removes `target es5`, `downlevelIteration`, `moduleResolution node/classic`, `baseUrl`, amd/umd/system modules, `esModuleInterop: false`, `alwaysStrict: false`) |
| New defaults | `rootDir` now defaults to `./` and `types` to `[]`. We set `types` explicitly and use `noEmit`, so neither matters |
| Project references / `-b` / `composite` | Not used |

Run the audit again in step 1 of the plan, in case `main` has gained options since.

### 2. typescript-eslint

- Latest is 8.76.0 (the lockfile has 8.75.0); the peer range is still `typescript >=4.8.4 <6.1.0`. There is no v9.
- With `typescript@7` as the root `typescript`: `npm ci` fails `ERESOLVE`; with `--legacy-peer-deps` ESLint fails
  with `typescript-eslint does not support TS 7.0` (older versions crashed on `ts.Extension.Cjs`).
- typescript-eslint merged an experimental `projectService.EXPERIMENTAL_backend` (PR 12803, for TS 7.1 over IPC), but
  it still needs TS 6 installed alongside ([#13181](https://github.com/typescript-eslint/typescript-eslint/issues/13181)
  closed as blocked). Do not adopt the experimental backend.
- Supported path today is the side-by-side install above. With it, `npm run lint` finishes with 0 errors and 26
  warnings (same warnings as before; the unused-variable ones are pre-existing).

### 3. Tests, AI slow lane, tools

- **Vitest 5.1.2, tsx 4 and Vite/esbuild** transpile TypeScript themselves (esbuild strips types); none loads the
  `typescript` package. Engine suite (76 files, 934 tests) passed on 7.0.2 unchanged.
- `AI_SLOW=1 vitest run ai-styles ai-expansions` passes (2 files, 3 tests, 40 s) with the alias install.
- Nothing in `tools/`, `packages/*/src`, `packages/*/test`, `vitest*.config.ts`, `stryker.config.json`, the
  Dockerfile or `.github/` imports `typescript` or runs `tsc` apart from the two `typecheck` scripts. `locale:extract`
  (tsx) ran fine and docs-drift tests do not touch the compiler.
- The December test and slow-lane failures were the `npm ci` resolution error only.

### 4. Everything else

- **Build**: `npm run build` (Vite) passes, including the service worker bundle.
- **Dockerfile**: `npm ci --ignore-scripts` then `npm run build`; it needs only the lockfile to resolve. Two package
  aliases are plain registry packages, so no change. `tsconfig.base.json` is copied already.
- **Stryker 10**: config uses the Vitest runner plugin only (no TypeScript checker plugin), so it does not need the
  compiler API. Run one mutation shard to confirm (step 4).
- **Playwright and `@types/*`**: no compiler dependency; `@types/node` and friends are unchanged.
- **Dependabot**: the `typescript` name is shared by the alias. Leave the major ignore in place until typescript-eslint
  supports 7.x, and add `@typescript/native` to the ESLint/TypeScript group so it moves with `typescript`.
- **Editors**: VS Code can use the TS 7 language server extension; no repo change.

### 5. Timing (this Mac, cold-ish, full `npm run typecheck`)

| Compiler | Wall time |
|---|---|
| 5.9.3 | 28.3 s (48 s CPU) |
| 7.0.2 | 3.6 s and 5.3 s on two runs (10 to 13 s CPU) |

CI should drop the typecheck step from about 30 s to a few seconds; the job is dominated by `npm ci`, lint and build,
so expect a small wall-clock win there.

## Recommended approach

Side-by-side install, then keep it until typescript-eslint ships TS 7.1 API support:

```json
"devDependencies": {
  "@typescript/native": "npm:typescript@^7.0.2",
  "typescript": "npm:@typescript/typescript6@^6.0.2"
}
```

- `tsc` (from `@typescript/native`) runs typecheck; `tsc6` is also present and unused.
- `typescript` (really TS 6.0.x) satisfies the typescript-eslint peer range and `ts-api-utils`.
- Note TS 5.9 to 6.0 for the API consumer is a minor-looking but real major: ESLint only parses with it, so the
  risk is limited to lint behaviour, which the trial showed unchanged.

Rejected options: bare `typescript@7` (breaks `npm ci` and lint); `--legacy-peer-deps` or `overrides` to silence the
peer error (ESLint still crashes); staying on 5.9 (works, but no gain and TS 5.x is no longer where fixes land);
`@typescript/native-preview` (superseded by `typescript@next`).

Later, when typescript-eslint supports 7.1 (tracking #10940): drop the `typescript` alias, set `typescript` to
`^7.1`, remove `@typescript/native`, and lift the Dependabot ignore.

## Step-by-step plan

1. **Branch** from `origin/main` in a worktree (`npm ci`). Re-audit the tsconfigs against the removed options above.
2. **Swap dependencies**: `npm i -D "typescript@npm:@typescript/typescript6@^6.0.2" "@typescript/native@npm:typescript@^7.0.2"`.
   Confirm `npx tsc -v` prints 7.x, `npm ci --dry-run` is clean and `npm ls typescript` shows the TS 6 alias.
3. **Run the gates**: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm test`,
   `npm run test:ai-slow`, `npm run locale:extract` (no diff in `data/locales/en.json`).
4. **Stryker**: run one shard locally (`npx stryker run --concurrency 2 --mutate packages/engine/src/<one file>`).
5. **CI**: let PR CI run all jobs including e2e and the Docker build; no workflow change expected. In
   `.github/dependabot.yml` add `@typescript/native` to the eslint/typescript group and keep the major ignore for
   `typescript`; reword the comment to point at this page.
6. **Docs**: replace the "Held majors" line in `docs/architecture/ci.md`; mention the pinned side-by-side setup in
   `overview.md` (tech stack) if it names the compiler; bump `Last reviewed:` lines.
7. **Land** through a normal PR (`gh pr merge --auto --squash --delete-branch`), then close `wiz-war-9q0z` and open a
   follow-up bead "drop the TS 6 alias when typescript-eslint supports TS 7.1" (watch #10940 and its releases).
8. Optional: try `7.1.1-rc` for `@typescript/native` in a separate draft PR to see the 7.1 behaviour early.

## Effort

| Step | Hours |
|---|---|
| 1 to 3 (swap, gates, fix surprises) | 1.5 |
| 4 (Stryker) | 0.5 |
| 5 to 6 (Dependabot and docs) | 0.5 |
| 7 (PR, CI wait, follow-up bead) | 0.5 to 1 |
| **Total** | **about 3 to 4 hours** (most of it waiting on CI), plus a half hour if the lockfile churns |

Follow-up when typescript-eslint supports TS 7.1: about 1 hour.

## Risks and rollback

- **Lint drift from TS 5.9 to the 6.0 API package**: low. Trial showed the same 0 errors; warnings unchanged.
- **Two compilers**: editors may pick `typescript` (6.0) for IntelliSense while CI uses 7.0. Differences are expected
  to be nil (7.0 matches 6.0 type-checking) but a rare disagreement is possible; CI's `tsc` 7.0 is authoritative.
- **Dependabot and aliases**: group updates for `typescript` and `@typescript/native` could split across PRs; the
  `typescript` alias will move on 6.x patch releases only.
- **Checker parallelism**: TS 7 defaults to 4 checker workers and can differ in order-dependent edge cases; if a CI
  runner is small, pass `--checkers 1`, or pin a fixed number.
- **Peer override warning**: `npm i` prints `ERESOLVE overriding peer dependency` once; `npm ci` is clean.
- **Rollback**: revert the one PR (restore `"typescript": "^5.7.2"`, drop `@typescript/native`, regenerate the lockfile).
  No source or config changes are involved.
