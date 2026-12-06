# Implementation Plan: Player Problem Reports

**Spec**: [spec.md](spec.md) · **Beads**: `wiz-war-3e3.16`

- **Client** (`packages/client/src`): `diagnostics.ts` (first screen: console ring, errors, long frames, trace ids,
  session id, where the player is, `openReport`), hooks in `main.tsx`, `errorReporting.tsx`, `telemetry.ts`,
  `telemetrySdk.ts`, `FrameStats.tsx`, `App.tsx`, `TutorialGame.tsx`, `SettingsMenu.tsx`; lazy `report/capture.ts`,
  `report/ReportDialog.tsx`, `report/ReportsAdmin.tsx`, `report/report.css`; text in
  `data/locales/en.report.json`. To fit the 150 KB budget the settings menu's text moved to
  `data/locales/en.settings.json`, loaded with its chunk.
- **Server** (`packages/server/src`): `reports.ts` (sanitize, anonymise, server log selection, `ReportStore`),
  `server.ts` (`POST /api/reports`, admin `GET`s, limits), `match.ts` (`reportReplayFor`, `guestIdForToken`),
  `telemetry.ts` (`recentLogs` ring), `metrics.ts`, `events.ts`, `main.ts`, `startupGuards.ts`.
- **Tools/deploy**: `tools/reports.mjs` (`npm run reports`), `REPORTS_TOKEN` in the prod secret, e2e suite `report`
  in `tools/e2e-all.mjs` and the `2d-tutorial` CI shard.
- **Docs**: `docs/architecture/problem-reports.md` (new), observability, threat model, overview, settings, ci.
