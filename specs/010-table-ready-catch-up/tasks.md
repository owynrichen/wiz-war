# Tasks: Hold play for the table, and catch up on missed moves (beads `wiz-war-19o`)

- [x] T001 Server: AI waits for the table in single player; `behind` snapshots, `catchup` message, `caughtUp`, clock hold and limit
- [x] T002 Client: `catchUp.ts` replay, banner with Skip, reduced-motion summary, unseen chronicle marks, tutorial hold
- [x] T003 Tests: `timer.test.ts` (solo wait, fallback, reconnect pause, catch-up views, clock hold and limit, reconnect catch-up); e2e `solo-wait.mjs`, `catch-up.mjs` (CI `3d-game`)
- [x] T004 Docs: components, sequences, ci; this spec
