# TypeScript 7 migration

Last reviewed: 2026-12-17

**Status: done** (bead `wiz-war-9q0z`, 2026-12-17). `tsc` is TypeScript 7 and ESLint is replaced by Oxlint.
Decision: Owyn, 2026-12-17, chose Oxlint over keeping a TypeScript 6 alias for typescript-eslint.

## What happened

Dependabot #95 (TypeScript 5.9.3 to 7.0.2) failed on 2026-12-08, but every red job died at `npm ci` with
`ERESOLVE`: `typescript-eslint` caps its peer at `typescript <6.1`. The compiler itself was fine. TypeScript 7.0 ships
no compiler API (7.1, now `7.1.1-rc`, adds one), so typescript-eslint cannot run on it
([typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940) is still open).

Two ways out were investigated: (a) the official side-by-side install (`typescript` aliased to
`@typescript/typescript6` for ESLint, plus `@typescript/native` aliased to `typescript@^7` for `tsc`), which worked;
(b) drop ESLint. Our ESLint setup was small (`@eslint/js` recommended, typescript-eslint recommended without type
information, `react-hooks`), so (b) was chosen to end the dependency on a second compiler.

## Results

| | Before | After |
|---|---|---|
| `tsc` | TypeScript 5.9.3 | TypeScript 7.0.2 |
| `npm run typecheck` (this Mac) | 25.8 to 28.3 s | 3.6 to 5.3 s |
| `npm run lint` (whole repo) | ESLint 10, 14 s | Oxlint 1.98, 0.7 s |
| Lint errors / warnings | 0 / 26 | 0 / 24 |

Typecheck had 0 errors under 7.0.2 with no tsconfig changes: `tsconfig.base.json` uses none of the options TS 7
removed (`target es5`, `downlevelIteration`, `moduleResolution node/classic`, `baseUrl`, amd/umd/system, and so on),
all calls are `tsc -p <dir>`, and nothing imports the `typescript` package. vitest, tsx and Vite (esbuild) strip types
themselves and are unaffected. Stryker uses only the Vitest runner plugin.

### ESLint to Oxlint comparison (same commit)

`.oxlintrc.json` was generated with `npx @oxlint/migrate eslint.config.js` (run in a scratch directory with the old
toolchain, since the migrator loads the ESLint config) and checked by hand.

| ESLint config | Oxlint |
|---|---|
| `@eslint/js` recommended | the same rules, `eslint/*` plugin (built in); `no-undef`, `no-useless-assignment` skipped (nursery; TypeScript covers `no-undef`); `no-dupe-args`, `no-octal` skipped (strict mode) |
| `tseslint.configs.recommended` (not type-checked) | `typescript` plugin rules, same list, `typescript/no-require-imports` off for `**/*.cjs` |
| `no-unused-vars` with `_` patterns, `caughtErrors: none`, `ignoreRestSiblings` | `no-unused-vars` with identical options (warn) |
| `no-explicit-any`, `no-non-null-assertion` off; `no-control-regex` off | not enabled (correctness category is off, only listed rules run) |
| `no-empty` with `allowEmptyCatch` | same |
| `react-hooks/rules-of-hooks` error, `exhaustive-deps` warn for `packages/client/**/*.{ts,tsx}` | `react/rules-of-hooks`, `react/exhaustive-deps`, same override, same globs |
| Globals `node` + `browser` | `env: builtin, browser, node` |

Findings: all 17 `no-unused-vars` and all 7 `exhaustive-deps` warnings are reported by both, on the same declarations
(Oxlint points at the hook call, ESLint at the dependency array, so the line numbers differ). Differences:

- Oxlint's `no-unused-private-class-members` (in the ESLint recommended set from v9, mapped by the migrator) found a
  dead field, `busy` in `packages/host/src/matchHost.ts`, which was deleted: the only change to source.
- ESLint also reported two "unused eslint-disable directive" warnings; Oxlint does not report those. The 61
  `// eslint-disable-next-line react-hooks/exhaustive-deps` comments are honoured by Oxlint as written and were left
  in place.

### Not turned on: type-aware linting

Current rules are not type-aware, so Oxlint needs no compiler. To add type-aware rules later install
`oxlint-tsgolint` (it runs on the native TypeScript compiler) and run `npx oxlint --type-aware`, then enable rules such
as `typescript/no-floating-promises` in `.oxlintrc.json`. It is off for now to keep lint fast and the rule set
equivalent to the old one.

## Changes made

- `package.json`: `typescript ^7.0.2`; added `oxlint`; removed `eslint`, `typescript-eslint`, `@eslint/js`,
  `eslint-plugin-react-hooks` and `globals` (only the ESLint config used it); `lint` is `oxlint .`.
- `eslint.config.js` deleted, `.oxlintrc.json` added.
- `.github/dependabot.yml`: the TypeScript major ignore is lifted; the lint group is `oxlint`, `prettier`, `typescript`.
- Docs: `ci.md` (held-majors note), `overview.md`, `README.md`.
- CI is unchanged: the typecheck/lint job runs `npm run typecheck` and `npm run -s lint`; Oxlint exits non-zero on
  errors only, like ESLint did.

## Risks and rollback

- Oxlint has fewer rules than ESLint plus plugins, and no custom-rule ecosystem of the same size; for this config the
  rule set is a one-to-one match, but new rules we may want later must exist in Oxlint.
- TypeScript 7 defaults to 4 type-checker workers; if a small runner behaves oddly pass `--checkers 1`.
- Rollback: revert the migration PR (restores ESLint, typescript-eslint and TypeScript `^5.7.2`).
