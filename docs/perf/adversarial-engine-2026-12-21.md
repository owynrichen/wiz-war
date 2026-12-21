# Adversarial engine pass (spec 021, WS1)

Date: 2026-12-21. Bead: `wiz-war-nhll.1`. Harness: `tools/adversarial-engine.ts` with `tools/adversarial/engine-harness.ts`,
run by `.github/workflows/adversarial.yml` (see [ci.md](../architecture/ci.md#adversarial-workflow)).

## What was run

Seeded random-policy (1 game in 4) and AI-vs-AI games (casual, tactical, competitive by seat) across base, the 9th edition
deck, each expansion alone, all three expansions, Custom Spellbook, 2 to 4 players and random option sets, capped at 6,000
actions (turns reach the 2,000s). Every step checks invariants (card conservation, life, treasure carriers, objects, turn
counters, stuck and state loops) and every game ends with a replay from the config and action log compared by state hash.
The legality oracle runs on about 1 state in 20: up to 40 listed actions must apply and keep the invariants, and mutated
unlisted actions (wrong player, stale card, effect and creature ids, bad counts, stale energy cards, unlisted action
types) must be rejected with no state change (shape-invalid ones are filtered by the server's `validateAction` first).
The logs in `packages/engine/test/replays/` replay to their recorded hashes. 60 cross-card scenarios are in
`packages/engine/test/crossCard.test.ts`.

| Batch (workflow run) | Seeds | Games | Finished | Actions applied | Oracle states | Oracle actions |
| --- | --- | --- | --- | --- | --- | --- |
| 50688828888 | 20000.. | 8,707 | 8,634 | 3,815,041 | 190,181 | 3,704,451 |
| 50705307832 | 40000.. | 8,793 | 8,764 | 5,623,603 | 281,814 | 5,215,433 |
| 50720322972, 50720361739, 50720403041, 50720452179 | 60000.. to 90000.. | 33,263 | 32,953 | 21,244,241 | 1,063,892 | 19,711,738 |
| **Total** | | **50,763** | **50,351** | **30,682,885** | **1,535,887** | **28,631,622** |

The first dispatch (run 50667916349, seed 1000) found the bugs below but is not counted: its numbers were distorted by
them. Throughput was 90 to 340 actions per second per shard (more with a shorter game mix). Deepest turn reached: 2,945.
No game crashed, and no listed action was ever rejected.

## Findings

| Bead | Sev | Class | Finding | State |
| --- | --- | --- | --- | --- |
| nhll.1.1 | P3 | crash | Cast of an unknown card id threw a plain `Error` | fixed |
| nhll.1.2 | P3 | rules | `turn.movement` goes below 0 when speed drops mid-turn | display floored; engine value open |
| nhll.1.3 | P2 | rules | The caster of a reflected attack cannot Full Shield it | open (needs a ruling and a `RULES_VERSION` bump) |
| nhll.1.4 | P1 | replay | The AI's search copy rewrote the real board when it simulated Swap Sectors (1,351 of the first 1,580 findings) | fixed (WS2 landed the same fix, #379) |
| nhll.1.5 | P1 | invariant | A Wrath of Quetzalcoatl copy of Fearsome Bite put one card in two piles | fixed, `RULES_VERSION` 4 |
| nhll.1.6 | P1 | rules | A rejected cast or move still cleared Beguile | fixed |
| nhll.1.7 | P3 | stuck | About 20 AI-vs-AI games never finish within 6,000 actions | open |
| nhll.1.8 | P2 | rules | A wizard in their own Psychic Storm whose kill wins the game is left alive at life -1 | open (needs a ruling) |
| nhll.1.9 | P1 | invariant | A Mind Meld reflected onto its caster dealt each card of the hand twice | fixed, `RULES_VERSION` 5 |
| nhll.1.10 | P3 | process | Shards covered two game families each | fixed |
| nhll.1.11 | P1 | invariant | A Phoenix Flames prompt dropped with its dead holder left the wizard it was about alive at 0 life | fixed, `RULES_VERSION` 6 |

Each fix has a regression test in `packages/engine/test/adversarial.test.ts` (and `packages/ai/test/noMutation.test.ts`) with
the minimised action log in `packages/engine/test/regress/`. Harness false positives found and corrected: a Phoenix Flames
prompt leaves a wizard at 0 life by design, and a card cast as an item ignores its target and energy fields.

## Reading the numbers

The last 42,000 games (after the Mind Meld fix) found one more P1, so the long tail is real but thin: roughly one rules bug
per 40,000 games, all in rare combinations of expansion cards. Not covered: custom (player-made) cards (WS2),
the server's handling of the same hostile actions (WS3), and games longer than 6,000 actions. Rerun with
`gh workflow run adversarial.yml -f seed=<n> -f runs=2500 -f minutes=120`; reproduce one game with
`npx tsx tools/adversarial-engine.ts --seed <n> --runs 1`.
