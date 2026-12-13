# Staging load and soak test baseline (2026-12-12)

First run of `npm run load-test:staging` (`tools/load-test.ts --staging`, wiz-war-czh.18,
[deploy-selfhosted.md](../architecture/deploy-selfhosted.md#load-testing)) against staging on `0.1.0-732.762618f`
(1 CPU / 512 MiB limit, one AI worker). The result is the stored baseline,
[load-baseline.json](load-baseline.json), that promote's load test compares with (fail over +25 %).

**Profile:** 12 AI-match players (3 seats each, cycling the base game, Malefic Curses and Bestial Forces) and 2
human-vs-human pairs, one player every 5 s, a 15-minute hold, then the same ramp down. 16 connections at peak.

| measure | value |
| --- | --- |
| matches started / finished | 102 / 88 |
| actions | 4517, 0 errors, 0 restarts |
| action round trip (client, through Cloudflare) | p50 138 ms, p95 178 ms, max 1.3 s |
| wait for the other seats (AI turns, with the 600 ms pacing) | p50 8.1 s, p95 13.4 s |
| server action | p50 1.8 ms, p95 4.6 ms |
| server message p95 | 6.9 ms |
| AI decision | p50 8.4 ms, p95 66.7 ms; AI pool queue never above 0 |
| event loop | worst 15 s p99 33.8 ms, max 107 ms |
| memory | RSS 198 MB at the start, 231 MB peak, 208 MB at the end; heap at most 48 MB |
| CPU (AI worker included) | 0.21 cores on average, 0.32 in the busiest 15 s |

Staging has plenty of room at this load: a fifth of a core, under half the memory limit, server work a few
milliseconds; the client round trip is almost all network.

## A crash found

The first run (same image) crashed the server after about 9 minutes: an uncaught `RuleError` ("A creature is acting:
end its activation first") thrown from `MatchHost.applyInner` outside any `try` (a timer or AI callback) exits the
process, taking every match with it. It needs a Bestial Forces creature mid-activation, so the second and third runs
didn't hit it. Filed as `wiz-war-czh.32` (P1). Until it is fixed a promote's load test can fail on it by chance;
that is a real failure, not flakiness.

The first runs also counted "Unknown guest" replies as errors: a smoke match purges its guests when it ends, so a
player's leave after the end is refused. The tool now ignores errors after it has left.
