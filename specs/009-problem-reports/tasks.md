# Tasks: Player Problem Reports (beads `wiz-war-3e3.16`)

- [x] T001 Server endpoint, store, retention, size cap, metric and event (`wiz-war-3e3.16.1`)
- [x] T002 Client capture: console log ring, errors, long frames, display details, trace/span ids, session id, screenshot; the form with preview and consent (`wiz-war-3e3.16.2`)
- [x] T003 Admin viewer, Reproduce, debug view, Grafana trace/log links, server logs per trace, `npm run reports` with bead export (`wiz-war-3e3.16.3`)
- [x] T004 `REPORTS_TOKEN` in the prod secret and template; docs (problem-reports, observability, threat model, overview, settings, ci); this spec (`wiz-war-3e3.16.4`)
- [x] T005 Tests: `reports.test.ts` (rate limits, size cap, scrubbing, server logs for guest/match/trace, retention, reproduce), `report.test.ts` (log ring, traces, display, scrub, Grafana links), e2e `report.mjs` (`wiz-war-3e3.16.5`)
- [x] T006 Offer the form after hang detection (`wiz-war-4fo`, follow-up) (done: hang detection in `App.tsx`, `wiz-war-4fo` closed)
- [x] T007 New-report alert in Alertmanager (requested on `wiz-war-s4v.21`, monitoring work) (done: `WizwarProblemReport` in `deploy/k8s/observability/alerting/prometheusrules.yaml`, runbook in `docs/runbooks/alerts.md`)
