# Feature Specification: Player Problem Reports

**Feature Branch**: `009-problem-reports` · **Beads**: `wiz-war-3e3.16` (children `.1`–`.5`), follow-up `wiz-war-4fo`
**Created**: 2026-12-05 · **Status**: Implemented
**Architecture**: [docs/architecture/problem-reports.md](../../docs/architecture/problem-reports.md)

## User Scenarios

### US1 — A player reports a problem (P1)

A player who hits a bug opens **Report a problem** (game Menu panel, top bar, Settings → Privacy, an error toast or
the crash screen), writes what happened, picks a category, optionally leaves a contact, sees exactly what will be
sent, can remove the screenshot, ticks consent and sends. They get a report id.

**Acceptance**: the form is localized, keyboard and screen-reader usable (labelled fields, modal dialog, focus
returns), works in RTL and under reduced motion (no animation of its own); Send is disabled until there is text and
consent; 429 and failures show a localized message.

### US2 — Owyn reviews and reproduces a report (P1)

Owyn opens `/?reports`, signs in with the admin token, reads the report (description, client and display details,
settings, client logs, errors, long frames, trace ids with their server log lines and Grafana links, screenshot),
presses **Reproduce** to open the replay at the reported move, and files a bead with `npm run reports -- bead <id>`.

**Acceptance**: the replay at `step` equals the server's state at the moment of the report.

## Requirements

- **FR-001** Entry points: app controls (game Menu panel, tutorials, top bar), Settings → Privacy, error toasts, the
  crash screen. Hang detection is a follow-up (`wiz-war-4fo`).
- **FR-002** Form: description (≤ 2000), category (gameplay, rules, graphics, speed, sound, connection, text, other),
  optional contact (≤ 200, only if typed), screenshot with a remove option, a preview of the full payload, consent.
- **FR-003** Captured automatically: app version, locale, screen, 2D/3D, device class, browser family, GPU family,
  settings (scalars, no secrets), recent errors, long frames, match id, tutorial id and step.
- **FR-004** Display details: viewport and screen size, devicePixelRatio, orientation type and angle, safe-area
  insets, `visualViewport` size and scale, standalone/PWA mode, coarse/fine pointer, hover, touch points, reduced
  motion, contrast and forced-colours preferences.
- **FR-005** Local client logs: a bounded ring (200) of console debug/log/info/warn/error with timestamps and
  levels, scrubbed of ids, e-mails, query strings and tokens, shown in the preview.
- **FR-006** Trace references: recent trace and span ids from WebSocket messages and fetches, the page's session id
  and connection count. The server stores its log lines and trace ids for the same match, guest or traces from the
  30 minutes before the report.
- **FR-007** Server: same-origin `POST /api/reports`, 1 MiB cap, 5/hour per address and guest, 60/hour total;
  validation, scrubbing, pseudonymous reporter hash; the match's replay (seed, config, actions, step) when the
  reporter is seated, with seat names anonymised.
- **FR-008** Storage under `DATA_DIR/reports`, retention 90 days, at most 500 reports and 200 MB (configurable).
- **FR-009** An OTel event `wizwar.problem_report.received` and the metric `wizwar.problem_reports`
  (`wizwar_problem_reports_total`); the new-report alert belongs to the monitoring work (`wiz-war-s4v.21`).
- **FR-010** Admin viewer behind `REPORTS_TOKEN` (404 otherwise); trace ids filter the server logs and link to
  Grafana Explore (Tempo; logs when a logs data source is configured) from `GRAFANA_URL`; Reproduce; debug view of
  seed/config/actions; `npm run reports` (list, show, bead).
- **FR-011** First-screen bundle stays within 150 KB: form, capture and viewer are lazy chunks.
- **FR-012** Privacy: no names, tokens, guest ids, addresses or user agents stored; analytics stay pseudonymous.

## Success Criteria

- **SC-001** A report filed from a match reproduces in the viewer at the same move (e2e `report`).
- **SC-002** Unit tests cover rate limits, size cap, scrubbing, retention and reproduction; `soak:i18n` passes.
