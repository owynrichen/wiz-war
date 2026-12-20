# Adversarial card creator fuzzing, 2026-12-20

Spec 021 workstream 2 (bead `wiz-war-nhll.2`). Harness and how to run it:
[../architecture/card-creator-fuzz.md](../architecture/card-creator-fuzz.md).

## Status

The harness is built and runs locally and in CI (`.github/workflows/card-fuzz.yml`). **The plan's budget (200,000 packs
through the validator and 20,000 accepted packs through the estimator and a 3-game engine/AI smoke, per night for three
nights) has not been spent yet**: this page records the local runs that built the harness and found the first
findings. The three nightly runs are still to do (`T2.4`); append their numbers here.

## Local runs (short, on the fixed code unless noted)

| Run | Packs | Accepted | Smoked (engine + AI) | Hostile accepted | Worst AI decision | Worst game (3 matches) | Hangs | Heap max |
|---|---|---|---|---|---|---|---|---|
| seeds 1 to 300 (first harness) | 299 | 103 | 40 | 11 | 149 ms | 4.7 s | 0 (one harness out-of-memory, see below) | 99 MB |
| seeds 1 to 500 | 500 | 185 | 60 | 24 | 175 ms | 7.8 s | 0 | n/a |
| seeds 1000 to 1799 (before the engine fix) | 800 | 388 | 100 | 29 | 194 ms | 10.4 s | 0 | 191 MB |
| seeds 3000 to 3699 (after the engine fix) | 700 | 351 | 160 | 35 | 444 ms | 10.1 s | 0 | 190 MB |
| seeds 5000 to 6499 (after, with 60 hostile POSTs) | 1,500 | 747 | 150 | 65 | 202 ms | 10.7 s | 0 | 183 MB |

About half the packs are generated to be valid (every one of 600 checked was accepted) and half are damaged; of the
damaged ones about 92 % were refused (65 of 818 in the last run were still accepted: harmless changes such as a different
string or a different legal number). The refusals are led by `unparsed` (a body that could not be serialised or exceeded
the cap), `interpreter`, `tooLong`, `between`, `duplicateId`, `depth`, `behavior`, `step`.

AI decisions ran at a 100 ms budget with 400 ms of slack before counting as a breach; the one decision at 444 ms
(seed 3133) is a single simulation overrunning on a loaded laptop and is not a breach. Server stage (local server,
random port): 130 hostile POSTs per run, statuses 200 / 400 / 413 / 422 only after the fix; the longest request 25 ms,
the longest event-loop gap during a request 13 ms.

The estimator never took over 2 ms and never threw on an accepted pack; `CARD_DEFS` did not grow across a case.

## Findings

| Bead | Class | Severity | What | Status |
|---|---|---|---|---|
| `wiz-war-nhll.2.3` | Stuck match | **P1** | A custom card that takes cards from the hand (a `discard` step, Prismatic Mist) after a draw queued a discard-to-limit decision left it asking for more cards than the hand held: "Discard exactly 5 card(s)" with 3 in hand, the only listed action refused, no legal action for anyone. Seed 1012. | Fixed: `applyActionMut` clamps every queued count to the hand after each action. Regression `packages/engine/test/custom/stalePending.test.ts` (fails without the fix, count 5 with an empty hand) |
| `wiz-war-nhll.2.1` | Crash residue of the review's H1 | **P2** | `POST /api/packs` with a `name` or `description` nested 20,000 arrays deep answered HTTP 500 (and counted an error): `cleanPack` stringified it outside `publish`'s try. Not a process crash. | Fixed: no coercion in `cleanPack`, everything inside the try. Regression in `packages/server/test/packs.test.ts` (store and HTTP, 422) |
| `wiz-war-nhll.2.2` | Security hardening | P3 | The text filter was bypassed by zero-width characters (`sh\u200bit`) and full-width links (`www．example．com`). Seed 57. | Fixed in `textFilter.ts`, regression in `packs.test.ts` |
| `wiz-war-nhll.2.4` | Hardening | P3 | `validatePack`, `packTextIssues` and `validateBlocks` throw on malformed shapes (a null card, a non-array `steps`) and on nesting a few thousand levels deep; only `PackStore.publish`'s catch keeps that away from callers. Seeds 366, 1004, 1423. | Fixed (`nhll.2.4`): the validators are total, depth and value caps checked iteratively first (`tooDeep`), regression `totalValidators.test.ts`, the short fuzz test no longer excludes it |

Not findings: the 5xx and `listed-action-refused` shapes that only the first harness drafts produced (a harness
out-of-memory from stacking size-multiplying mutators, discard actions the sampler built wrongly), and slow validations
of 0.5 to 2 s that did not repeat when the same body was run again (machine load on a hot laptop; the harness now
re-times a slow body and reports it only if three tries are slow).

Also noted, no bead: `scopePack` derives a card's per-match id from a 50-bit FNV hash of `matchId:cardId`; an author
who knew a future match id could look for two ids that collide and make `scopePack` throw 'id collision' at match
start. Match ids are server generated and unknown at publish time, so there is no practical path.

## Nightly budget runs

### Run 1, dispatched 2026-12-20 (seeds from 2,000,000, 16 shards, code before the total-validators change)

| Packs through the validator | Accepted | Hostile packs accepted | Accepted packs through estimator + 3-game engine/AI smoke | Worst validate | Worst 3-game smoke | Worst AI decision | Heap max |
|---|---|---|---|---|---|---|---|
| 199,997 | 99,609 | 9,952 | 20,000 | 790 ms | 16.5 s | 277 ms | 814 MB |

All 16 shards failed on findings (expected: they ran the code before the fixes below). Every block type was hit well over
1,000 times over the night (rarest legal ones: `openSeams` 5,841, `blockTrait` 7,383). No hangs; the estimator never
took over 2 ms. Findings:

| Finding | Count | Result |
|---|---|---|
| `validator-throws-internally` | 1,736 | `wiz-war-nhll.2.4`, fixed (validators total) |
| `slow-validate` (about 450 ms, ~62 KB, three tries) | 474 | new bead: `stepsIssues` recursed past the depth limit, one issue per level; fixed with the depth cap, P2 |
| `listed-action-refused` | 14 | root cause was the **AI**, not the engine: AI simulations of Swap Sectors edited the real board's squares (shared with its scratch copy), so the real state changed under it. P1, fixed (`swapSectors` no longer edits squares in place), regression `packages/ai/test/simulation-purity.test.ts` |
| `itemStat:toString` and `__proto__` accepted (seen in coverage) | 5 | validator bypass: inherited-key lookup in `ITEM_STATS`; P2, fixed with `Object.hasOwn` |
| `oom` | 3 | in the harness's own generation stage (a 30,000-deep nest copied 20,000 times), not the product; the mutators no longer stack those |

The harness gained checks from this run: `ai-mutated-state` (the AI's decision must leave the real state byte-identical,
sampled every fourth decision), `clone-divergence` (the legal actions of a state and of its `structuredClone` must match)
and the stage in which a worker died.

### Run 2, dispatched 2026-12-20 on the fixed main (seeds from 3,000,000, 16 shards)

| Packs through the validator | Accepted | Hostile packs accepted | Smoked (estimator + 3 matches + AI) | Worst validate | Worst 3-match smoke | Worst AI decision | Heap max |
|---|---|---|---|---|---|---|---|
| 200,000 | 99,827 | 9,902 | 20,000 | 158 ms | 21.0 s | 238 ms | 422 MB |

14 of 16 shards passed. No engine, AI, estimator, validator or server finding: no crash, hang, out-of-memory, stuck match,
refused listed action, AI state mutation, AI budget breach (worst 238 ms at a 100 ms budget), bypass or 5xx. The block
coverage gate held on every shard (rarest legal type `openSeams`, 5,739 accepted packs over the night). Two shards failed
on harness limits, both adjusted: one 3-match smoke took 21.0 s against a 20 s limit (CI runner speed; the limit is now
40 s), and one server-stage POST of a 60 KB body failed with `fetch failed` because the client reused the socket the server
had just destroyed after refusing the over-cap body before it (not reproducible locally; the harness now retries once).
Worst validation fell from 790 ms (run 1) to 158 ms.

### Nights 3 to 5

Still to come: the scheduled run (03:37 Pacific) uses seeds from 1 by default, so the nightly runs repeat seed space the local
runs covered. Dispatch with `start` set to fresh blocks (4,000,000 and up) if a night should add coverage; append each
night's totals here.

## Does the P1 clamp change any game?

No. The clamp (`applyActionMut`, `clampDiscardPending`) only lowers a queued discard-to-limit count that is above the
hand size, a state nobody could answer. Checked three ways: (1) `golden.test.ts` and the restore/replay fixtures pass
unchanged with it, with no `RULES_VERSION` bump; (2) a counting build of the clamp over 240 seeded AI and random games
(2 to 4 players, base, each expansion, all three together, the 9th edition deck; up to 700 actions each) asserted it
never fired when no custom card is in the match; (3) the stuck state was reachable only through a custom card taking
cards out of the hand after the decision was queued. Per the `RULES_VERSION` policy a change that alters how an existing
log replays bumps it; this one only affects states that were previously stuck (no recorded log can contain an action in
one), so it does not.

The Swap Sectors fix (AI simulations no longer move the real board) is different: it changes what the AI decides, so
five seeded Classic Grimoire AI games in `golden.test.ts` (`cg-four-52`, `cg-with-both-53`, `cg-preset-55`,
`cg-ninth-deck-56`, `cg-ninth-deck-preset-57`) reach other states and were re-baselined; the other 33 golden games and every
restore and replay fixture are unchanged. `RULES_VERSION` is not bumped: the engine's rules and the result of applying any
logged action are the same (only the squares' objects are replaced instead of edited), the release-image golden synth
replays logged actions, and a stored match could never have depended on the corruption (its replay runs on an
uncorrupted board). The goldens had encoded the bug.

## Not covered yet

- The nightly volume (above) and the "every block type at least 1,000 times" gate over a night (the shard gate is 63).
- Packs larger than the engine can play to the end: games are capped at 260 actions each, so slow-burn stuck states
  past that (a long attrition of custom items) are WS1's soak territory.
- The AI inside the server's worker pool under load (WS3 and WS7).
