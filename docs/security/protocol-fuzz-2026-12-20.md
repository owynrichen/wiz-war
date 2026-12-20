# Protocol and server fuzzing, 2026-12-20

Spec 021 WS3 (`wiz-war-nhll.3`). Harness: `tools/protocol-fuzz.ts` ([architecture/protocol-fuzz.md](../architecture/protocol-fuzz.md)).
Everything ran against a server on the machine's own localhost (local runs and the `protocol-fuzz` workflow's runners);
nothing touched prod or staging. The server persists to a data directory with 3,000 guests on file, like production.

## Runs

- Local: short targeted runs of each scenario while building the harness (seed 1, 0.4 to 2.4 min each).
- CI: run 50668931659, four runners, seeds 100 to 103, 30 minutes each (2 h total), on the code from PR #376.
  All four runners reported the same single finding (the spectator heap growth, wiz-war-nhll.3.7); every other
  scenario was clean at that point. Per scenario on the CI runners: event-loop lag p99 6 to 34 ms, worst stall 84 ms
  (reconnect storm 119 ms p99 / 360 ms on one early sample before the fix for 3.2 had merged into that run's image
  of the data), heap back to within 10 % after the quiet period, 200 concurrent matches held (lag p99 34 ms,
  heap 23 -> 41 MB), no process exit, no uncaught exception, no "something went wrong" from a handler.
- CI run 50679651670, four runners, seeds 200 to 203, 30 minutes each, on the fixed code: no findings.

## Findings

| Bead | Severity | Class | Finding | Fix |
| --- | --- | --- | --- | --- |
| wiz-war-nhll.3.6 | P0 | hang, security | `scrub()` e-mail pattern was quadratic: 100 KB of letters took 11 s, 3 MB hours. One unauthenticated `POST /api/reports` (4 MB body) with a long text field froze the server; `/api/client-errors` and the telemetry relay were exposed too | Bounded patterns and a 16 KiB input cap, server and client copies; PR #376 |
| wiz-war-nhll.3.1 | P1 | resource | A socket that signed in as a second guest left the first one online for ever: its lobby match was never abandoned and stayed in the public lobby | The first guest is disconnected; PR #376 |
| wiz-war-nhll.3.2 | P1 | hang | Every `auth`, including a plain resume, rewrote the whole guest file synchronously. A reconnect storm with a valid token (not rate limited) cost O(guests) of disk work per message: 276 resumes/s at 3,000 guests, 51/s at 30,000, loop saturated | A resume writes nothing; `lastSeen` is saved once a minute (702 resumes/s, lag p99 11 ms after); PR #376 |
| wiz-war-nhll.3.7 | P1 | resource | `sentViews` kept a ~13 KB view snapshot per guest for ever (heap 23 -> 102 MB after 8,800 guests) | Dropped on disconnect, leave and match forget; PR #378 |
| wiz-war-nhll.3.4 | P2 | resource | Guests were never pruned while the server ran | Pruned when a new guest arrives (expired, or never set up and unseen a week); PR #376 |
| wiz-war-nhll.3.5 | P2 | resource | Spectators per match unbounded, each gets its own view per move | Cap of 40, `server.this-match-has-too-many-spectators`; PR #376 |
| wiz-war-nhll.3.3 | P3 | hang | If `new Worker` threw, queued offline-result requests were never answered | Queue answered `unavailable`; PR #376 |

Each fix has a regression test in `packages/server/test/fuzzRegressions.test.ts`, checked to fail without the fix.
`tools/fuzz/repros/ghost-reauth.ts` reproduces 3.1 on its own; the others reproduce with
`npm run fuzz:protocol -- --only <scenario>` (named in each bead).

## What held

Forged, truncated, oversized and replayed tokens never resumed another guest; the new-guest limit triggered. Spectators
and intruders never received a hand, the deck or the rng, and could not change host-only settings. Malformed, deep and
mistyped messages, binary frames and prototype-pollution keys never crashed the server or surfaced as a handler
exception. Oversized frames closed the socket; the message-rate, connections-per-address, new-guest, match-create,
replay and report limits all triggered. 400 slowloris sockets (headers, bodies, chunked bodies, unfinished upgrades)
left a canary request at under 40 ms. Path traversal found nothing. The offline-results endpoint stayed bounded
(413, 429, 503) with the health canary under 30 ms; admin and report-file endpoints answered 404 without a token.

## Notes

- In the unthrottled scenarios (limits off on purpose) one client can saturate the event loop; lag there is reported,
  and only a stall over 1 s is a finding. With production limits that attack is stopped at the door.
- Not covered: many source addresses (the harness is one address), TLS and the Cloudflare edge.
- The first CI run's heap finding came from a harness blind spot found along the way: a server without persistence hid
  the guest-file cost (3.2); the harness now persists.

## Status

All P0 and P1 findings are fixed and merged (PR #376, #378). Confirming run 50679651670 (seeds 200 to 203, 4 x 30
minutes, on main with both PRs): all four runners passed with no findings.
