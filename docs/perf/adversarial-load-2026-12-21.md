# Adversarial load on staging (spec 021 WS7)

Last reviewed: 2026-12-21

Bead `wiz-war-nhll.7`. Staging only, through `tools/load-test.ts` and `load-test.yml` (one run at a time, nothing else
deploying or load-testing; staging healthy before each run; `kubectl top` read-only every 3 minutes). Build
`0.1.0-938.ec678d7`, one pod, `AI_WORKERS=1`. Production was never touched.

## Profiles

| profile | inputs (`load-test.yml`) |
| --- | --- |
| spike | `players 24, pvp 0, ramp 2500, minutes 25`: 2x the baseline's 12 players, all in within a minute |
| AI-heavy | `players 24, pvp 0, seats 4, minutes 25`: every match is 1 human and 3 AI |
| soak | the baseline shape (`players 12, pvp 2`, 25 min) chained 10 times back to back, about 4.5 h |

The staging cap is 25 minutes per run (`load-test.ts`), so a 4-hour soak is ten chained dispatches (`wiz-war-nhll.7.5`).
The tool gained `ramp`, `seats` and `think` workflow inputs and RSS/heap start, end and slope in its report (PR #396).

## Results (build `0.1.0-938.ec678d7`, before the fix)

Server-side figures come from `/metrics` over each run; the pod never restarted and no run stopped early.

| run | actions | errors | restarts | action p95 (ms) | message p95 (ms) | AI decision p95 (ms) | event loop p99 median (ms) | RSS start / max / end (MB) | heap start / max / end (MB) | CPU avg (cores) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| spike1 | 11699 | 0 | 0 | 5.1 | 8.8 | 91.5 | 32.9 | 203 / 288 / 227 | 43 / 69 / 51 | 0.39 |
| spike2 | 12025 | 0 | 0 | 5.6 | 9 | 94.7 | 38.8 | 227 / 296 / 272 | 55 / 72 / 57 | 0.42 |
| spike3 | 11964 | 0 | 0 | 6.4 | 14.2 | 95.2 | 42.1 | 250 / 311 / 263 | 51 / 83 / 57 | 0.42 |
| ai1 | 9019 | 0 | 0 | 9.7 | 20.7 | 228.9 | 50.9 | 254 / 320 / 300 | 54 / 87 / 62 | 0.64 |
| ai2 | 8908 | 0 | 0 | 8.9 | 14.3 | 220.3 | 46.7 | 262 / 323 / 297 | 57 / 98 / 61 | 0.6 |
| ai3 | 8874 | 0 | 0 | 9.2 | 16.2 | 218.8 | 44.9 | 246 / 329 / 293 | 57 / 100 / 63 | 0.58 |
| soak1-1 | 8180 | 0 | 0 | 4.8 | 6.3 | 76 | 24.8 | 255 / 317 / 292 | 68 / 87 / 80 | 0.22 |
| soak1-2 | 7386 | 0 | 0 | 4.9 | 7.9 | 77.4 | 24.9 | 276 / 322 / 298 | 73 / 91 / 77 | 0.24 |
| soak1-3 | 7585 | 0 | 0 | 5.8 | 9.7 | 79.2 | 32.7 | 282 / 325 / 262 | 78 / 100 / 59 | 0.26 |
| soak1-4 | 8448 | 0 | 0 | 6.1 | 8.6 | 83.3 | 35.3 | 305 / 357 / 341 | 83 / 105 / 65 | 0.26 |
| soak1-5 | 7423 | 1 | 0 | 6 | 9.2 | 96.2 | 39.3 | 317 / 357 / 333 | 62 / 108 / 67 | 0.33 |
| soak1-6 | 8137 | 0 | 0 | 6.1 | 9 | 97.3 | 40.3 | 338 / 373 / 355 | 93 / 104 / 97 | 0.32 |
| soak1-7 | 8013 | 0 | 0 | 7.8 | 18.7 | 136.5 | 43.4 | 319 / 379 / 342 | 69 / 111 / 71 | 0.37 |
| soak1-8 | 7572 | 0 | 0 | 7.6 | 9.7 | 141.5 | 42.8 | 312 / 381 / 313 | 69 / 107 / 71 | 0.38 |
| soak1-9 | 7917 | 0 | 0 | 8.3 | 9.6 | 158.4 | 44.9 | 308 / 389 / 350 | 69 / 118 / 74 | 0.39 |
| soak1-10 | 7507 | 0 | 0 | 6.4 | 9.4 | 196.5 | 48.5 | 344 / 391 / 363 | 73 / 122 / 110 | 0.43 |
| soak2-1 | 8030 | 0 | 0 | 11.1 | 18.3 | 228.1 | 54.4 | 380 / 417 / 343 | 113 / 119 / 78 | 0.43 |

Node health during all runs (`kubectl top`): `ubuntu-k3s` at most 19% CPU and 33% memory, `ubuntu-k3s-agent1` at most
7% CPU and 37% memory; no node went NotReady and the pod never restarted.

Baseline (`docs/perf/load-baseline.json`, 12 players, 15 min): action p95 4.8, message p95 8.2, AI decision p95 72.7,
event loop p99 median 23.1, RSS max 305, CPU 0.22.

## Findings

| bead | sev | finding |
| --- | --- | --- |
| `wiz-war-nhll.7.1` | P1 | **Matches nobody is in keep running.** In the soak at constant load the AI decision p95 went 76 -> 228 ms, the event-loop p99 median 25 -> 54 ms, CPU 0.22 -> 0.43 cores and the RSS at the start of each run 255 -> 370 MB (JS heap at run start stayed flat at about 70 MB, so the growth is in the AI worker thread and native memory). 35 minutes after the last run the pod still used 259m CPU (3m when fresh). Cause: with 3 or 4 seats a conceding or forfeiting human only kills their own wizard (`engine.ts` `concede`), so the AI seats play the game out on the server for no one; the load tool leaves about 24 such matches per run. Fixed and verified in `MatchHost.endIfNobodyLeft` (PR #402) (every human out and disconnected, nobody watching: the AI seats concede until one is left, so the match ends through the normal path), tests in `packages/server/test/timer.test.ts` |
| `wiz-war-nhll.7.2` | P2 | The same happens in production's default `disconnectPolicy: 'ai'`: the AI takes over a disconnected human and plays to the end, and a restart restores and kicks it again. Needs a decision (an idle cap, and what is stored) |
| `wiz-war-nhll.7.3` | P3 | AI-heavy (24 x 4 seats): no errors, action p95 9 ms, but AI decision p95 219-229 ms, event loop p99 median 45-51 ms and CPU 0.58-0.64 cores. The same on the fixed build, so this is capacity, not fallout from finding 1 |
| `wiz-war-nhll.7.4` | P3 | The CPU check compares against the 12-player baseline, so the 24-player spike "fails" it (+77%, +91%) with nothing wrong |
| `wiz-war-nhll.7.5` | P3 | Soak is chained 25-minute runs because of the staging cap |

One action error in `soak1-5` (1 in 7 400 actions, under the 1% gate); not reproduced.

Spike: no errors, action p95 5-6 ms and round trip p95 40-139 ms at 24 players arriving in a minute; the only failing
check was the CPU comparison above (finding 4). Memory over a single 25-minute run is noisy (the slope field swings
with where the matches are), so leak judgement uses the start of each chained run, as in finding 1.

## After the fix (build `0.1.0-939.c24f5ee`, PR #402)

AI-heavy x3 and one 4.5 h soak (10 chained runs) on the fixed build, fresh pod, same pod throughout, no restarts:

| run (fixed build `0.1.0-939.c24f5ee`) | actions | errors | restarts | action p95 (ms) | message p95 (ms) | AI decision p95 (ms) | event loop p99 median (ms) | RSS start / max / end (MB) | heap start / max / end (MB) | CPU avg (cores) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ai4 | 8581 | 0 | 0 | 8.3 | 14 | 216.5 | 50.2 | 190 / 295 / 219 | 42 / 68 / 49 | 0.58 |
| ai5 | 8798 | 0 | 0 | 8.6 | 15.8 | 204.9 | 49.4 | 205 / 296 / 213 | 45 / 71 / 47 | 0.58 |
| ai6 | 8873 | 0 | 0 | 8.6 | 16.1 | 212.9 | 52 | 225 / 308 / 248 | 52 / 74 / 51 | 0.58 |
| soak3-1 | 7605 | 0 | 0 | 5 | 7.9 | 66.3 | 23.6 | 236 / 293 / 235 | 56 / 69 / 50 | 0.23 |
| soak3-2 | 7747 | 0 | 0 | 5 | 7.9 | 68.1 | 23.4 | 270 / 297 / 235 | 72 / 83 / 53 | 0.22 |
| soak3-3 | 7975 | 0 | 0 | 5 | 8.1 | 77.2 | 23.8 | 260 / 307 / 270 | 73 / 77 / 69 | 0.23 |
| soak3-4 | 7649 | 0 | 0 | 7.3 | 14.9 | 79.7 | 29.3 | 264 / 310 / 243 | 73 / 86 / 52 | 0.25 |
| soak3-5 | 7549 | 0 | 0 | 5.2 | 8.2 | 77.1 | 24 | 265 / 318 / 274 | 67 / 93 / 72 | 0.24 |
| soak3-6 | 7750 | 0 | 0 | 6.1 | 8.6 | 73 | 24.2 | 268 / 307 / 249 | 69 / 95 / 53 | 0.23 |
| soak3-7 | 8056 | 0 | 0 | 5.4 | 8.3 | 74.2 | 23.7 | 242 / 328 / 237 | 53 / 94 / 55 | 0.24 |
| soak3-8 | 8174 | 0 | 0 | 8 | 9.9 | 74.8 | 24.7 | 235 / 327 / 285 | 54 / 100 / 60 | 0.22 |
| soak3-9 | 8040 | 0 | 0 | 6.1 | 8.5 | 80.5 | 24.5 | 288 / 331 / 253 | 71 / 101 / 55 | 0.25 |
| soak3-10 | 7506 | 0 | 0 | 4.9 | 7.5 | 78.8 | 23.7 | 236 / 342 / 267 | 55 / 96 / 56 | 0.23 |

- The soak is flat: AI decision p95 66-80 ms, event-loop p99 median 23-29 ms, CPU 0.22-0.25 cores in all ten runs
  (before: 76 -> 228 ms, 25 -> 54 ms, 0.22 -> 0.43). RSS at the start of each run stayed 235-290 MB with no trend, and
  the pod used 30m CPU idle right after the soak (259m before the fix).
- Nine of ten soak runs passed the baseline gates; `soak3-4` failed message p95 (14.9 ms against 8.2, one 25-minute
  window, action p95 7.3 ms), and the next six windows are back at 8-10 ms: noise, not a trend.
- AI-heavy on the fixed build is unchanged (AI decision p95 205-217 ms, CPU 0.58), so finding `wiz-war-nhll.7.3` is real
  capacity at 24 AI matches of 4 seats on one AI worker, not fallout from finding 1.

Runs that did not happen as asked: three runs per profile were done for spike (3) and AI-heavy (3 before and 3 after
the fix); the soak ran once before the fix (10 chained holds, found the bug), once more partially (1 hold, the driver
was interrupted) and once after (10 chained holds). A third full soak was not repeated: it would add 4.5 h for no new
information once the fixed soak was flat.

## Should `load-baseline.json` be re-recorded?

No, not needed: the fixed soak
sits at AI decision p95 66-80 ms (baseline 72.7), event loop 23-29 ms (23.1) and 0.22-0.25 cores (0.22), so a new
recording would barely move, and the 25 percent gates stay appropriate. If it is re-recorded anyway, do it on the fixed
build with the same 12-player, 15-minute shape promote compares against. The spike and AI-heavy numbers above are the references for
those profiles; they should not replace the baseline (different player counts, see finding 4).
