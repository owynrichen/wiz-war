# Click-to-board, reply vs render (wiz-war-j2g)

Written 2026-12-07 from `npm run perf:report -- --days 2` (port-forwards on 19090/13200/13100) and direct Prometheus
queries over the last 3 days. The split metrics `wizwar.client.action.reply` and `wizwar.client.action.render`
(wiz-war-35n) have about **8 phone actions** so far, all on `0.1.0+544`; no tablet or desktop samples yet. Treat it as
one player's session, but the split is lopsided enough to act on.

## What the data shows

| Phone, `0.1.0+544` | mean | p50 | p95 |
|---|---|---|---|
| reply (action sent → reply received) | 177 ms | 151 ms | 196 ms |
| render (reply → board painted) | 26 ms | 25 ms | 32 ms |

- **The reply half dominates, about 7 to 1.** Render is two frames; the idle-time top-down renders (wiz-war-35n) left
  nothing for an OffscreenCanvas worker to win on phones, so it wasn't built.
- The server isn't it: action apply + persist + broadcast p99 **8 ms**, `action` message p99 9 ms.
- The tunnel isn't most of it: from the LAN, `GET /api/health` through Cloudflare takes 15-35 ms past TLS
  (`cf-ray` SEA). Connect p50 on phones is 175 ms. The rest is the phone's own network.
- **Message size is the part we control.** Every action sends each seat its full `state` (view + legal actions):
  11 KB of JSON for 2 players and 20 KB for 4 at the start (24 KB on the first state in the server test), sent
  uncompressed. On a phone that is 10-15 TCP segments on every action.
- Click-to-board p95 by action over 2 days (all versions): `endMoveCast` 2.8 s and `cast` 1.65 s are older
  versions' samples (+496 and before), dominated by the confirm prompts in those flows; `move` 476 ms, `draw` 468 ms.

## Fix

The WebSocket server now negotiates `permessage-deflate` (threshold 1 KiB, level 3). In the server test the first
`state` of a 2-player match goes from **24.4 KB to 3.2 KB on the wire (7.7×)**; with context takeover later states
are smaller still. `maxPayload` still bounds the inflated size of client messages. Every browser supports the
extension, and Cloudflare and Traefik pass it through.

New: `wizwar.message.sent.size` (bytes, by message type, uncompressed) and four panels on the real-gameplay
dashboard (reply and render p50/p95 by device, a whole-range p95 by device and action that shows sparse play, and
the message size). `perf:report` prints the message size p95.

## Local bench (`actionLatency`, 4× CPU, 80 ms RTT, 390×844, p50/p95 ms, two runs each)

| | reply | render | total |
|---|---|---|---|
| 2D before | 97/106, 88/106 | 38/47, 37/50 | 142/169, 132/163 |
| 2D after | 100/118, 91/110 | 36/52, 35/47 | 149/166, 139/158 |
| 3D before | 168/256, 192/307 | 49/113, 55/109 | 246/333, 261/418 |
| 3D after | 169/312, 171/231 | 60/118, 44/85 | 257/415, 246/308 |

Same within the bench's ±50% run-to-run noise, as expected: the bench simulates latency on loopback, not
bandwidth, so it shows that inflate costs the browser nothing measurable, not the saving. The saving shows up live
in `reply` on phones; re-read it with `perf:report` once a few matches have been played on the new image.
