# Card creator fuzzing

Last reviewed: 2026-12-20

Adversarial hardening, workstream 2 ([specs/021-adversarial-hardening](../../specs/021-adversarial-hardening/plan.md),
bead `wiz-war-nhll.2`). Players write packs (see [card-creator.md](card-creator.md)) and the server stores them and plays
them in other people's matches, so a pack is hostile input all the way down: the validator, the power estimator, the
engine, the AI and `POST /api/packs`. The fuzzer builds packs from the pack grammar, damages them, and pushes them
through each stage looking for a crash, a hang, runaway CPU or memory, a validator bypass or an AI move over its budget.

## Pieces

| Piece | Where |
|---|---|
| Grammar generator: every card type, target, step, condition, formula, item stat, global rule, sealed clone, `fx` and energy kind, built so the validator accepts it (`genPack`), plus 18 mutators (`mutate`): hostile numbers, strings, wrong types, deleted keys, deep steps / JSON / pack nesting, cycles, empty and huge arrays, unknown blocks, versions, oversize, duplicates, `__proto__` and `constructor` keys, wrong roots, unicode and RTL text, regex bombs | `tools/card-fuzz/gen.ts` |
| Per-case pipeline: the body goes through `JSON.stringify` and `JSON.parse` (the wire), then `PackStore.publish` (what the route calls), then bypass checks on what was accepted (size, card and copy caps, interpreter, prototype pollution, text filter on folded text), the power estimator and generated text, and three engine matches (2 to 4 players, both deck modes, the pack's cards dealt to a hand, the AI on 40 % of moves at a 100 ms budget, a seeded sampler preferring custom cards on the rest) with listed-action, stuck, pending-decision and `CARD_DEFS` leak checks | `tools/card-fuzz/run.ts` |
| Runner: cases run in a worker thread with a 1.5 GB heap limit and a 60 s heartbeat, so a hang or an out-of-memory is reported with its seed and the run goes on; the report has packs per class, accept rate, worst validate / estimate / game / AI times, heap, block coverage and every finding with its seed | `tools/card-fuzz.ts` |
| Server stage: hostile packs and raw hostile bodies (60,000-deep arrays and objects, over-cap bodies, a 5,000-key object, BOM, trailing garbage) posted to `POST /api/packs` on a local server on a random port, a fresh server and guest every 8 posts to stay under the publish limits; fails on any 5xx, any 2xx or 4xx other than the expected for an over-cap body, an uncaught exception, a dead `/api/health`, or an event-loop gap over 250 ms during a request | `tools/card-fuzz/server.ts` |
| Short deterministic run in `npm test` (150 generated packs valid, 120 cases through the pipeline, one game each for ten of them) | `packages/server/test/cardFuzz.test.ts` |
| Nightly workflow: 16 shards of 12,500 packs and 1,250 smoked accepted packs (200,000 and 20,000 in all), `--min-coverage 63` per shard (about 1,000 over the night) for every block type, 40 server posts per shard | `.github/workflows/card-fuzz.yml` |

```mermaid
flowchart LR
  gen["genPack<br/>(grammar)"] --> mut["mutate<br/>(hostile)"]
  mut --> wire["JSON wire"]
  wire --> pub["PackStore.publish<br/>(validatePack, text filter)"]
  pub -- refused --> stat["stats"]
  pub -- accepted --> chk["bypass checks"]
  chk --> est["power + text"]
  est --> game["3 engine matches<br/>+ AI at 100 ms"]
  wire --> srv["POST /api/packs<br/>local server"]
  game --> rep["report + findings"]
  srv --> rep
```

## Running it

```sh
npx tsx tools/card-fuzz.ts --packs 500 --smoke 60                # a short local run
npx tsx tools/card-fuzz.ts --case 1012                           # one seed, verbose, with its finding
npx tsx tools/card-fuzz.ts --packs 500 --smoke 60 --server 40    # and 40 hostile POSTs to a local server
FUZZ_DUMP=/tmp/state.json npx tsx tools/card-fuzz.ts --case 1012 # also write the state before the failing action
```

The Mac runs hot: keep local runs to a few hundred packs and let CI spend the budget (`gh workflow run card-fuzz.yml`,
inputs `packs`, `smoke`, `start`). Seeds are deterministic except where a mutator nests JSON past the engine's stack
(where `JSON.stringify` overflows depends on the stack at the time); the nesting cases are repeated by hand in
`packages/server/test/packs.test.ts`.

## What it found

Results, with seeds and timings, are in [../perf/adversarial-creator-2026-12-20.md](../perf/adversarial-creator-2026-12-20.md).
Every finding is a bead under `wiz-war-nhll.2` and a regression test: `packages/server/test/packs.test.ts` ("hostile
packs"), `packages/engine/test/custom/stalePending.test.ts`.

## Limits

- The validators (`validatePack`, `validateCustomCard`, `validateBlocks`, `packTextIssues`) are total: they refuse anything
  nested over 40 levels or over 50,000 values with a `tooDeep` issue (an iterative walk, so cycles and 100,000-deep
  arrays cost a bounded amount) and turn any other surprise into `notAPack` / `notACard`; `publish` keeps its catch as a
  second line. The fuzzer's `validator-throws-internally` check now fails the run (`totalValidators.test.ts`).
- The AI budget check is wall-clock on one thread (the server's pool runs it in workers): it shows a pack that makes a
  decision cost far more than its budget, not the server's queueing.
- Nothing here talks to staging or production. WS3 owns the wider server and protocol fuzz.
