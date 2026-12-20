# Server and protocol fuzzing

Last reviewed: 2026-12-20

Spec 021 WS3 (`wiz-war-nhll.3`, [specs/021-adversarial-hardening/plan.md](../../specs/021-adversarial-hardening/plan.md)).
`tools/protocol-fuzz.ts` attacks the WebSocket protocol and the HTTP API of a **local** server. It has no `--url`: the
target is always a server it starts itself on `127.0.0.1`, so it can never touch prod or staging. Results of each
campaign are written up in `docs/security/protocol-fuzz-<date>.md`.

## How it works

- `tools/fuzz/server-child.ts` runs the real `startServer` (in memory, one AI worker) in its own process, so the
  fuzzer's load doesn't pollute the event-loop numbers. It reports over IPC every second: event-loop delay
  (`monitorEventLoopDelay`: p99 and max), heap, RSS, match and guest counts. It forces a GC on request (the flag is set
  with `v8.setFlagsFromString`; `--expose-gc` on the command line breaks the worker pools, which reuse `execArgv`).
- `tools/protocol-fuzz.ts` starts **one fresh server per scenario**, so lag and heap belong to that scenario, spends
  the `--minutes` budget across scenarios by weight, and afterwards waits a quiet period, forces a GC and compares the
  heap with the start. Everything is seeded (`--seed`, printed), and `--only a,b` repeats one scenario.
- Two server profiles: `default` (production limits; they must trigger) and `open` (limits raised so a flood reaches
  the handlers rather than the door).

| Scenario | Profile | What it does |
| --- | --- | --- |
| `malformed` | open | random malformed, mistyped, deep and hostile messages (prototype keys, huge numbers, binary, bad trace headers), authed and not |
| `actions` | open | mutated legal actions, actions for other players and matches, from seats, a spectator and an intruder; hidden-information check |
| `order` | open | everything before auth, double auth, leave/join/start/configure shuffles |
| `tokens` | default | forged, truncated, oversized and replayed tokens; the new-guest limit must trigger |
| `reconnect` | open | hundreds of auth-resume cycles per second on guests in matches |
| `spectators` | open | spectator join floods; spectators sending actions, configure, start, draft; hidden-information check |
| `floods` | open | match create / leave / join floods (regression for H2) |
| `concurrent` | open | 200 concurrent AI matches played by their hosts |
| `limits` | default | message rate, frame size, connections per address, new guests, match creates |
| `slowloris` | default | 400 raw sockets with slow headers, slow and chunked bodies and unfinished upgrades; a canary request measures damage |
| `http` | default | odd paths, methods, bodies and headers; path traversal |
| `offline` | default | hostile `POST /api/offline/results` bodies in parallel, with a health canary |
| `reports`, `reports-open` | default, open | problem reports: limits hold; mutated reports reach the parser; admin endpoints and report-file keys without a token |

## Gates

No process exit or uncaught exception (P0); event-loop p99 over 50 ms (P2) and any stall over 250 ms (P2, P1 over 2 s), except in the unthrottled flood scenarios (`malformed`, `actions`, `order`, `spectators`, `floods`, where limits are off on purpose and one client can saturate the loop): there the lag is reported and only a stall over 1 s is a finding;
heap after a GC and a quiet period within 10 % of the start (allowing 20 MB; P1); hidden information (a hand, the deck
or the rng) in a spectator's or intruder's view (P0); a forged token resuming another guest (P0); a 5xx other than the
replay pool's 503 (P2); production limits that don't trigger (P2, P1 for connections per address). Each finding is a
line in `fuzz-findings.jsonl` (seed, scenario, class, severity guess, first lines) and becomes a bead with a repro
(`tools/fuzz/repros/`).

## Running it

```bash
npm run fuzz:protocol -- --list
npm run fuzz:protocol -- --seed 7 --only tokens,limits --minutes 2      # a short local repro
gh workflow run protocol-fuzz.yml -f minutes=30                          # CI: four runners, seeds seed+0..3
```

Locally keep it to short targeted runs (the Mac runs hot); the 30-minute budgets run in CI
(`.github/workflows/protocol-fuzz.yml`, by hand only, not part of `ci-ok`).
