# Real-user performance

Findings from the live telemetry ([observability.md](../architecture/observability.md)), one file per pass:

- [live-telemetry-2026-12-06.md](live-telemetry-2026-12-06.md): the first day of production.
- [live-telemetry-2026-12-07.md](live-telemetry-2026-12-07.md): click-to-board split into reply and render; the
  reply dominates on phones, so state messages are now compressed.
- [live-telemetry-2026-12-12.md](live-telemetry-2026-12-12.md): phone reply/render after deflate (no gain visible;
  phones not seen since `+563`), slow-interaction causes, and browser metrics overcounted across open tabs (fixed with
  a per-page `service.instance.id`).
- [live-telemetry-2026-12-16.md](live-telemetry-2026-12-16.md): the phone reply/render and Hybrid paint re-read could
  not be done (Prometheus volume failing, client history lost); proposes a re-read.
- [perf-audit-2026-12-16.md](perf-audit-2026-12-16.md): download, start-up and rendering audit of production, with a
  ranked list of optimizations.
  Its "After" section records the result of fetching only the models a match shows (wiz-war-5aux, kj58, kga7), and
  Cloudflare now serves zstd over HTTP/3.
- [expansion-soak-2026-12-10.md](expansion-soak-2026-12-10.md): 200 AI-only Malefic Curses games against the base
  game (`tools/expansion-soak.ts`, MC-5.2). No regression, nothing stuck or crashed.
- [bestial-forces-2026-12-12.md](bestial-forces-2026-12-12.md): 200 AI-only Bestial Forces games against the base
  game, and the phone 3D check with six animated creatures (BF-5.2). Nothing stuck; server actions were slower, fixed by copying the log once
  (wiz-war-pjh.1.26; now 2.8 / 4.9 ms p50 / p95 against 4.7 / 12.5).
- [load-test-staging-2026-12-12.md](load-test-staging-2026-12-12.md): the staging load and soak test's first
  baseline (`npm run load-test:staging`, wiz-war-czh.18; [load-baseline.json](load-baseline.json) is what promote
  compares with). 12 AI players and 2 human pairs for 15 min: server action p95 4.6 ms, AI decision p95 67 ms,
  0.21 cores, 231 MB peak. An earlier run crashed staging (`wiz-war-czh.32`).
- Re-baselined 2026-12-13 (`wiz-war-0kc5`): [load-baseline.json](load-baseline.json) is now the per-metric median of
  three 15-minute runs on `0.1.0-742.bc62efd` (0 errors, 0 restarts each): event-loop p99 median 22.3 ms (worst
  window 28.4 ms), action p95 4.5 ms, AI decision p95 68 ms, 266 MB peak. Event-loop lag now fails on the median
  window p99 with absolute limits (over 50 ms and +25%, or over 100 ms), not the noisy worst window
  ([deploy-selfhosted.md](../architecture/deploy-selfhosted.md#load-testing)).
- [adversarial-creator-2026-12-20.md](adversarial-creator-2026-12-20.md): card creator fuzzing (spec 021 WS2): the
  harness's first runs and findings.

## Weekly report

`npm run perf:report [-- --days 7] [--json]` (`tools/perf-report.ts`, wiz-war-3ot) prints the ranking for the
window: frame time and long-frame share by quality tier, device class and phase; frame time by browser; LCP, INP and
load by client version; essential-model load by device; click-to-board by action and its reply/render halves by
device; AI decision p95 by style; server action and message p99; client errors, reconnects, WebGL losses, quality
downgrades and problem reports; the slowest client fetches and server traces (Tempo keeps 72 h, so at most 3 days);
and warn/error log counts from Loki. Only aggregates and trace ids are printed.

It reads the observability stack through port-forwards by default:

```sh
kubectl -n observability port-forward svc/prometheus 9090 &
kubectl -n observability port-forward svc/tempo 3200 &
kubectl -n observability port-forward svc/loki 3100 &
npm run perf:report
```

`PROMETHEUS_URL`, `TEMPO_URL` and `LOKI_URL` override the addresses. Or set `GRAFANA_URL` and `GRAFANA_TOKEN` (a
viewer service-account token) to go through Grafana's data-source proxy instead (`GRAFANA_PROMETHEUS_UID`,
`GRAFANA_TEMPO_UID`, `GRAFANA_LOGS_UID` if the uids differ from `prometheus`, `tempo`, `loki`). A source that can't
be reached is named in the report rather than failing it.
- [adversarial-client-2026-12-20.md](adversarial-client-2026-12-20.md): client chaos and monkey testing (spec 021 WS4,
  `wiz-war-nhll.4`): Chromium clean over 10 hours, no heap growth; Linux Playwright WebKit freezes (platform issue, macOS clean); fixes for the lost-context notice and board accessibility.
