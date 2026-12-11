# Expansion soak, 2026-12-10 (MC-5.2)

`tools/expansion-soak.ts` plays AI-only matches through the real server `MatchManager`. Every seat is a guest whose
moves come from the AI (`chooseAction`, styles mixed casual, tactical and competitive, no time budget), so the AI's
decision time and the server's handling of each action are timed separately. Matches cycle through 2 to 4 players
and these setups: one Malefic Curses school with two base schools, all three expansion schools, a random mix with the
base schools, and Custom Spellbook (the AI drafts, with Black Cantrip). The teleport option is on in every other
match. `--base` plays the same player counts and styles with base schools only, as the comparison.

```sh
npx tsx tools/expansion-soak.ts --games 200 [--base] [--json out.json]
```

It exits non-zero if any game crashes. A game that has no winner after 4000 actions is reported as stuck.

## Results

Both runs had 200 games, played at the same time on one MacBook (Node 26). Times are in ms.

| | Malefic Curses | Base game |
|---|---|---|
| Finished / stuck / crashed | 200 / 0 / 0 | 200 / 0 / 0 |
| Actions (wall time) | 35,828 (587 s) | 35,796 (686 s) |
| AI decision p50 / p95 / p99 / max | 2.9 / 42.3 / 86.3 / 2000 | 2.9 / 51.1 / 125.0 / 2930 |
| Server action p50 / p95 / p99 / max | 4.3 / 9.9 / 26.5 / 453 | 4.3 / 10.0 / 26.8 / 2883 |
| Event-loop lag p50 / p99 / max | 15.9 / 127 / 2058 | 16.5 / 205 / 3217 |

The event-loop lag is what a server would see if it ran the AI in-process with no budget. It yields once after
every action, so lag includes the AI's decision. In production, the server's `budgetMs` caps the decision.

## Findings

- The expansions cause no regression. Every Malefic Curses percentile is at or below the base game's. Hex, mist and
  Necromancy hooks don't show in server action time.
- Nothing got stuck or crashed in either run, including in the Custom Spellbook draft and the teleport option.
- The maxima are single outliers from unbudgeted competitive searches and from two soaks sharing the CPU. One
  2.9 s server action in the base run is tracked in `wiz-war-pfmr`.

## The 2.9 s base-game action (wiz-war-pfmr, 2026-12-11)

The soak now records the five slowest server actions with the action, the state's size and any GC that overlapped
them (`slowestServerActions`, `gcTotalMs`). A base run alone (200 games; other agents' work kept the load around 15
on 12 cores) still had a 1.27 s action, and it reproduced on its own (`--games 1 --start 74 --base`, about every
other run, as the AI's choices vary): seed 74's first action casts a Visionstone (state 32 KB, no GC). It wasn't
contention.

Cause: after every action the server lists each player's legal actions, and with a Visionstone `canSee` re-ran line
of sight once per wall on the whole board (hundreds of `hasLos` calls per square checked). It now retries only the
walls that blocked a line in the first try, which gives the same answer (`modifiers.test.ts` checks it against
trying every wall) about 16 times faster.

| Base game, 200 games | Before | After |
|---|---|---|
| Server action p50 / p95 / p99 / max | 4.2 / 11.6 / 35.9 / 1269 | 4.1 / 9.0 / 19.8 / 262 |
| Event-loop lag p99 / max | 238 / 4312 | 130 / 569 |
| GC total | 11.7 s | 7.4 s |

The remaining maxima (moves and boosts around 150 to 260 ms, no GC) are single actions on a loaded machine.
