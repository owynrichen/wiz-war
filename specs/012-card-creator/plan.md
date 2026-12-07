# Implementation Plan: Card Creator

**Branch**: `012-card-creator` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md) | **Bead**: `wiz-war-830.7.11`

## Summary

A **Card Workshop** (lazy client chunk) where players clone or create cards whose behaviour is **data**: a target
spec plus steps from a closed set of building blocks, run by a deterministic **interpreter** inside the engine that
implements the normal `CardImpl` interface. Packs are published to a small server **pack store** under immutable
share codes; a host picks a pack for a match, the server **embeds the full pack in the `MatchConfig`**, so replays,
AI and restore need nothing else. A browser **sandbox** runs the engine and AI in a worker. A `script` behaviour kind
is reserved for a later sandboxed language.

## Technical context

TypeScript 5; engine (pure, deterministic), server (Node 22, `ws`, JSON file stores), client (React 18, painted kit,
`cardRender.ts`), AI (`@wizwar/ai`). No new runtime dependencies; IndexedDB via the platform API.

## Architecture decisions

1. **Per-match definition resolver** (refactor): `cardDef`/`implFor` look up `s.config.customCards` before the global
   `CARD_DEFS`; custom ids (`u-…`) are keyed by id, never by name slug. Base behaviour is untouched.
2. **Interpreter as a `CardImpl`**: `custom/interpret.ts` turns a `Behavior` into `variants`, `counterVariants`,
   `resolve`, item hooks, using the existing helpers (`owcTargets`, `wizardVariants`, `damageTarget`, `lands`,
   `createEffect`, `damageEdge`...). So targeting, counters, evasion, Strength/Shatter, logs and cues behave like base
   cards. Each step logs through `m()` messages (`custom.*`).
3. **Composable refactors** (phase 3): passive rules keyed by slug (`speedstone`, `brainstone`, `bloodshard`, `fire-cloak`,
   `effectsOn(..., 'strength')`, ...) move to a **modifier and status table** consulted by `rules.ts`; base cards
   register their entries as data, so custom items can add the same modifiers. Gate: every scenario and golden replay
   unchanged.
4. **Sealed built-ins**: `behavior.kind = 'builtin'` reuses a base `CardImpl` with exposed numeric parameters
   (`params`), read through a `num(s, f, 'damage', 5)` helper in the base code. Lets clones of bespoke cards be
   tweaked. They draw with a **variant** frame tint and badge so they can't be mistaken for the original (decision 4).
10. **Deck mode**: the host chooses replace-a-school or add-to-deck (decision 1).
11. **Stats**: matches with custom cards are tagged (`customCards`, pack hash) in analytics, not excluded (decision 8).
12. **Generated text**: "Write it for me" builds localized rules text from the behaviour (decision 9; phase 1 for
    sealed clones from the original's localized text with the new numbers, phase 2 from blocks).
5. **Interpreter versioning**: packs carry `interpreter: n`; changes that alter outcomes bump n and keep the old path;
   golden replays per version in `packages/engine/test/custom/`.
6. **Scripting extension point**: `Behavior.kind = 'script'` with `{ lang, src }`, validated as "unsupported" in v1.
   Later: a deterministic, gas-metered, capability-limited interpreter (no I/O, no clock, only `s.rng`, only engine
   API calls equivalent to the step set), compiled to the same `CardImpl`; runs on server and in the sandbox worker.
   Candidates to evaluate then: a tiny custom expression language, or a WASM-sandboxed Lua/QuickJS with fuel limits.
   The block editor stays the primary UI; "view as script" is a later convenience.
7. **Sharing**: server codes + file export (research R8). No pack ever crosses the WebSocket from a client.
8. **AI**: generic via `listActions`; `cardValue` for custom cards uses the power score; tactical styles are fine;
   the parity test plays AI-vs-AI matches with packs to catch hangs.
9. **Power score** (`custom/power.ts`): expected damage/stun/draw value per energy versus range and type, calibrated so
   the base cards that map to blocks fall in a band; outside the band → a warning shown in editor and lobby.

## Validation layers

1. Schema and limits (`custom/validate.ts`, shared): types, closed enums, sizes, caps, block/type compatibility
   (cancelFrame only on counters; modifiers only on items; energy cards have no behaviour), `if` depth.
2. Text: `cleanName`-style stripping, max lengths, a word list, and no URLs/handles/emails (`custom/textFilter.ts`;
   server is authoritative).
3. Runtime safety: per-resolve step budget (e.g. 64 executed steps) → the step is skipped and logged
   (`custom.budget`), never an exception that wedges the match.
4. Balance: power score warnings (not blocking).

## UI (painted kit, `docs/architecture/ui-design-system.md`)

- **Desktop (≥ 1100 px)**: three columns: card list/pack (start), editor form (centre), live preview + generated text
  + validation (end), "Try it" and "Share" in the header.
- **Tablet (700-1100)**: two columns: editor and preview; pack list in a drawer.
- **Phone (< 700)**: tabs *Edit / Preview / Pack*; the preview is a sticky mini card at the top of Edit that expands
  on tap; block steps are stacked cards with drag handles and also move-up/down buttons (no drag needed).
- Blocks editor: each step is a painted panel with a verb select and numeric steppers (−/+ with typed input), condition
  panels nest one level with indentation by `margin-inline-start`.
- Art picker: grid of the 91 illustrations with search by name; school badge picker; "Generate (soon)" disabled slot.
- A11y: native controls, labels from `t()`, `aria-live=polite` for validation summary, preview `alt` = generated
  rules text, focus kept after reorder, reduced motion, keyboard reorder (Alt+↑/↓).
- Localization: `workshop.*` keys in `data/locales/en.ui.json`; engine logs `custom.*` in
  `data/locales/engine/en.*.json`; generated card text through `m()` so it is localized per reader; the author's own
  text is shown verbatim with `dir="auto"`.
- Bundle: `Workshop` is `React.lazy`; the sandbox worker is a separate chunk loading engine + AI; budget in
  `tools/check-bundle.mjs` (spec SC-004).

## Security (threat model additions)

| Threat (STRIDE) | Mitigation |
|---|---|
| Spoofing an author | author shown as name + pseudonymous `aid` from a server HMAC of the guest id; no account claims |
| Tampering with an embedded pack | server embeds from its store by code; clients never send packs on the socket; hash in config |
| Repudiation | publish/hide/report events in observability as security events |
| Information disclosure | pack records store a guest *hash*, never the token or IP; codes are random, not hashes |
| DoS: huge or pathological cards | size caps, step/depth caps, runtime step budget, AI time budget unchanged, publish rate limits |
| DoS: store growth | per-guest quotas, retention 180 days since last use or while a replay uses the pack, promoted packs kept, total cap with oldest-unused eviction |
| Repudiation of deletes | soft deletes with a log (who, when), restorable by the author or a moderator |
| Elevation / code execution | no code in v1 (`script` rejected); future scripts sandboxed with fuel, no host APIs |
| Abuse content | text filter, no links, reporting, admin hide; images only from the repo's art (no uploads in v1) |
| XSS via card text | text rendered as text in React and drawn on canvas; never as HTML |

**Later: public gallery** needs accounts or stronger guest reputation, rating with per-guest dedupe, a moderation
queue and admin surface, search, takedown SLA, and AI-generated art review before publish (generated art runs on the
art PC queue and lands as a stored image referenced by `look.illustration = 'gen:<id>'`).

## Phases (MVP first)

| Phase | Scope | Size | Risks |
|---|---|---|---|
| 0. Foundations | per-match def resolver, id-keyed impls, schema+validate+limits, `renderCard(def)` | M (3-4 d) | touching `cardDef` hot path (perf), cue/FX lookups by name |
| 1. MVP: clone and tweak, preview, sandbox | Workshop chunk, drafts in IndexedDB, clone (sealed built-ins with exposed numbers for ~15 popular cards), metadata edit, art pick, live preview, local sandbox vs AI | L (6-8 d) | AI in a browser worker (bundle size), exposing params in base code without behaviour change |
| 2. Blocks v1 | interpreter for target specs and the "maps cleanly" steps, generated localized text, power score, parity tests for those base cards | L (6-8 d) | parity of edge cases (evasion, Shield, splash), interpreter versioning discipline |
| 3. Share and host | pack store + API + limits + text filter, codes/links/import/file export, host option, embedded config, lobby badge and pre-join preview, replays, AI value estimate | L (6-8 d) | moderation burden, 16 KiB socket limit, restore of stored matches with packs |
| 4. Composable refactors | modifier/status table, items, temporary effects, area targets, push; port base passives to data; parity | XL (8-12 d) | regressions across the rules (scenario suite is the net), AI perf |
| 5. Report and moderation | report flow (viewer, ntfy, GitHub issues), moderator hide/restore/promote, soft deletes with log, security events, retention job | M (3 d) | admin surface doesn't exist yet |
| Later | `script` behaviours, public gallery, AI-generated art | — | sandbox security |

MVP = phases 0 and 1 (testable "what if Fireball did 3?" locally); first shareable release = 0-3 + 5.
