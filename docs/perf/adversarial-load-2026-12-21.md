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

## Results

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
| `wiz-war-nhll.7.1` | P1 | **Matches nobody is in keep running.** In the soak at constant load the AI decision p95 went 76 -> 228 ms, the event-loop p99 median 25 -> 54 ms, CPU 0.22 -> 0.43 cores and the RSS at the start of each run 255 -> 370 MB (JS heap at run start stayed flat at about 70 MB, so the growth is in the AI worker thread and native memory). 35 minutes after the last run the pod still used 259m CPU (3m when fresh). Cause: with 3 or 4 seats a conceding or forfeiting human only kills their own wizard (`engine.ts` `concede`), so the AI seats play the game out on the server for no one; the load tool leaves about 24 such matches per run. Fixed in `MatchHost.endIfNobodyLeft` (every human out and disconnected, nobody watching: the AI seats concede until one is left, so the match ends through the normal path), tests in `packages/server/test/timer.test.ts` |
| `wiz-war-nhll.7.2` | P2 | The same happens in production's default `disconnectPolicy: 'ai'`: the AI takes over a disconnected human and plays to the end, and a restart restores and kicks it again. Needs a decision (an idle cap, and what is stored) |
| `wiz-war-nhll.7.3` | P3 | AI-heavy (24 x 4 seats): no errors, action p95 9 ms, but AI decision p95 219-229 ms, event loop p99 median 45-51 ms and CPU 0.58-0.64 cores. These runs were also inflated by finding 1 (three AI seats left playing per leaver), so re-measure after the fix before treating it as capacity |
| `wiz-war-nhll.7.4` | P3 | The CPU check compares against the 12-player baseline, so the 24-player spike "fails" it (+77%, +91%) with nothing wrong |
| `wiz-war-nhll.7.5` | P3 | Soak is chained 25-minute runs because of the staging cap |

One action error in `soak1-5` (1 in 7 400 actions, under the 1% gate); not reproduced.

Spike: no errors, action p95 5-6 ms and round trip p95 40-139 ms at 24 players arriving in a minute; the only failing
check was the CPU comparison above (finding 4). Memory over a single 25-minute run is noisy (the slope field swings
with where the matches are), so leak judgement uses the start of each chained run, as in finding 1.

## After the fix

(Filled in once staging runs the fix: soak and AI-heavy on the new build.)

## Should `load-baseline.json` be re-recorded?

Not from these runs: the baseline was recorded on a build without the soak degradation, its player count differs from
the spike and AI-heavy profiles, and AI-heavy was contaminated by finding 1. Re-record after the fix is verified, on
the same 12-player, 15-minute shape (it is what promote compares against); keep the spike and AI-heavy numbers here
as the reference for those profiles.
