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
