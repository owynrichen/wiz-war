# Bestial Forces soak and phone 3D check, 2026-12-12 (BF-5.2)

## 200-game soak against the base game

`tools/expansion-soak.ts` now takes `--expansion <id>` (whose schools the matches use; default Malefic Curses) and
`--schools A,B,C` (a fixed list). Both runs: 200 AI-only games through the real `MatchManager`, 2 to 4 players, the
same seeds and styles, one after the other on one MacBook (Node 26). Times in ms.

```sh
npx tsx tools/expansion-soak.ts --games 200 --expansion bestial-forces --json bf.json
npx tsx tools/expansion-soak.ts --games 200 --base --json base.json
```

| | Bestial Forces | Base game |
|---|---|---|
| Finished / stuck / crashed | 200 / 0 / 0 | 200 / 0 / 0 |
| Actions (wall time) | 40,365 (586 s) | 35,594 (456 s) |
| AI decision p50 / p95 / p99 / max | 2.7 / 38.1 / 71.9 / 464 | 2.5 / 38.4 / 67.2 / 313 |
| Server action p50 / p95 / p99 / max | 4.7 / 12.5 / 20.3 / 250 | 3.7 / 7.3 / 10.3 / 131 |
| Event-loop lag p50 / p99 / max | 15.9 / 93.6 / 472 | 15.4 / 86.3 / 376 |

- Nothing stuck or crashed. Games run about 13 % longer (creature activations are actions of their own).
- AI decisions match the base game (p95 38 ms both).
- Server action time is higher: p95 12.5 ms against 7.3, p99 20 against 10. The slowest actions are creature moves
  and ends of activation on large states (up to 200 KB). Still far under a frame of the turn timer, but worth a look:
  wiz-war-pjh.1.26.

### After the view-copy fix (wiz-war-pjh.1.26)

Profiling showed the time went to copying the whole state, log included, for every view (`viewFor`) and for the
server's rollback backup: a long creature game's log is most of its state. Log entries never change once written, so
each is now copied once and the copy reused (`view.ts` `logCopy`), and the backup shares them (`copyState`). Views,
golden sets and fixtures are unchanged (`packages/engine/test/viewCopy.test.ts`). Same commands, 200 games each:

| Server action p50 / p95 / p99 / max | Bestial Forces | Base game |
|---|---|---|
| Before | 4.7 / 12.5 / 20.3 / 250 | 3.7 / 7.3 / 10.3 / 131 |
| After | 2.8 / 4.9 / 6.7 / 47 | 2.7 / 4.7 / 7.6 / 67 |

AI decision p95 after: 36.1 ms (Bestial Forces), 40.6 ms (base). `viewFor` on the Totem fixture: 3.2 ms to 0.4 ms.

## Phone 3D with six animated creatures (placeholders)

`perf3dCreatures` (`tools/e2e-all.mjs`): the perf3d phone profile (390x844 @3x) on a 4-player Bestial Forces match
whose scenario (`packages/client/e2e/perf-creatures-scenario.json`, `Scenario.creatures`) puts six creatures on the
board, each with its summon card in play; the AIs then activate them. Compared with `perf3d` on the same profile.

| Phone profile | Idle median / p95 (ms) | Active median / p95 (ms) | Draw calls | Triangles | Texture MB |
|---|---|---|---|---|---|
| WebKit, base | 17 / 19 | 16 / 19 | 247 | 98k | 118 |
| WebKit, six creatures | 17 / 19 | 17 / 18 | 296 | 102k | 118 |
| Chromium (SwiftShader, 4x CPU throttle), base | 333 / 583 | 267 / 467 | 256 | 96k | 118 |
| Chromium (SwiftShader, 4x CPU throttle), six creatures | 367 / 717 | 300 / 350 | 316 | 107k | 118 |

- On WebKit (Safari's engine) frame times are unchanged; the stand-ins add about 50 draw calls.
- Under software GL with the CPU throttled, frames are 10 to 12 % slower at the median, in line with the extra calls.
- These are the placeholder figures. Re-run `node tools/e2e-all.mjs perf3dCreatures` (and with `BROWSER=webkit`)
  once the creature models are approved.
