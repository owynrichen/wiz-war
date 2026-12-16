# Live telemetry re-read, 2026-12-16 (wiz-war-bms1, wiz-war-rg1l)

Goal: compare phone `action.reply` / `action.render` on `+719` or later against `+544` / `+563` (bms1), and the Hybrid
paint panel a week after #223 against the pre-#219 versions (rg1l). Read-only, through port-forwards to Prometheus and
Loki.

## Result: no before/after numbers could be produced

**Prometheus has no client metrics to read.** Every `wizwar_client_*` query is empty, over any window, and the only
`service_version` values left are `0.1.0+825.72e6e33` and `0.1.0+833.5291584` (server series only). The TSDB head
starts 2026-12-15 02:00 UTC and `/prometheus` holds 61 MB, so the earlier history (the 12-day `+544`..`+683` series
used in [live-telemetry-2026-12-12.md](live-telemetry-2026-12-12.md)) is gone. `prometheus-0` has been up 2d17h (the
volume was fresh when it started) and since about 2026-12-15 23:46 UTC logs, on every scrape,
`write to WAL: log samples: write /prometheus/wal/00000111: input/output error`, and panics (nil pointer) on every
`/api/v1/otlp/v1/metrics` write from the collector. So the Longhorn volume is failing writes, nothing new is being
stored, and what exists is only the first hours of 2026-12-15. The 2026-12-12 tables remain the last good read.

**Loki** only has logs: UX events, warnings and slow-interaction records for the last 8 days (`wizwar-client`: 282
screen events, 43 missing-string, 25 version-mismatch, 10 WebGL context lost, 5 slow interaction, 3 "3D quality
dropped to low"). It has no reply/render or frame histograms, so it can't give p50/p75/p95 by device class, and no
paint-setting attribute.

| | before | after | samples |
|---|---|---|---|
| phone reply p50/p75/p95 | `+544`: 151 / n.a. / 196 ms; `+563`: 192 / n.a. / 289 ms (12-12 report) | not readable | 8 / 86 actions before; none after |
| phone render p50/p95 | 25 / 32 (`+544`), 27 / 61 (`+563`) | not readable | same |
| Hybrid frame p95 by device class | pre-#219 not retained | not readable | none |

p75 was never in the earlier reports, and can be taken from the histogram when there is one.

## Does the crisper Hybrid look cost anything?

Unknown from production. Nothing here shows a cost, nor a lack of one. The only indirect signals (3 "3D quality
dropped to low" logs, 10 WebGL context losses) can't be tied to a paint setting or compared with before.

## Proposal

1. Fix the Prometheus volume (Longhorn I/O error on `prometheus-0`'s PVC; this needs a cluster change, so left to
   Owyn): new bead filed. Also worth giving the panel's history a longer safety net (e.g. periodic snapshot), as this
   was the second source of lost history.
2. Once metrics are written again, wait for a week of traffic including phones on `+719` or later and re-run
   `npm run perf:report -- --days 7`, plus a query split by `service_version`, `wizwar_device_class`, `wizwar_paint`.
   Realistically: re-read on or after 2026-12-24, and only if at least about 50 phone actions and a few thousand frames
   per paint setting exist; otherwise wait another week.
3. Both beads stay open for that re-read.
