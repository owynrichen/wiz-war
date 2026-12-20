# Spec 021: Adversarial hardening

Epic: `wiz-war-nhll`. Status: planned, 2026-12-20.

## Goal

Run a large adversarial test pass to harden the game before wrap-up. The pass has seven workstreams. Each one finds
crashes, hangs, wrong rules, abuse paths and resource blow-ups, files what it finds as beads, and gets them fixed.
Each workstream can be run by one Sonnet agent in its own worktree, with no dependency on another workstream's output.

## Inputs

- `docs/architecture/change-safety.md`, "Coverage by engine area" and the mutation scores. The weak spots:
  `engine.ts` frame and counter handling, base cards, `legal.ts`/`targeting.ts` (illegal actions accepted, legal ones
  missing), the card creator (`custom/*`, player-supplied), cross-card interactions, deep or long states, and replay
  compatibility.
- `docs/security/review-2026-12-17.md` (H1 malformed pack, H2 lobby flood, open M and L items) and
  `docs/architecture/threat-model.md`.
- `docs/perf/` (load baseline `docs/perf/load-baseline.json`, staging load test, expansion soak).
- `docs/architecture/offline.md` and spec 017 (offline play and PWA).

## Rules of engagement (non-negotiable)

1. **No active attacks against prod.** No fuzzing, flooding, scanning, auth probing or exploit attempts against the
   prod host, its domain or its tunnel. Reading the public site like a normal player is fine.
2. **Staging** is used only by WS7 and only through the existing load-test tooling (`tools/load-test.ts`,
   `npm run load-test:staging`, the `load-test.yml` workflow), with its existing caps. No custom flood scripts at
   staging.
3. Everything else (WS1–WS6) runs against code in a worktree, in CI, or against a **local** server on `localhost`
   (ports away from 3000/5173 and from other agents).
4. The art PC GPU is not used by this pass.
5. Hostile inputs that find a bug become a committed regression test (fixture or seed), never only a note.
6. No real secrets, tokens or player data in findings, fixtures or artifacts.

## What counts as a finding

A finding is any reproducible behaviour, with a seed, fixture or script that triggers it, in one of these classes:

- **Crash**: uncaught exception, process exit, unhandled rejection, React error boundary, console `error`.
- **Hang/stuck**: a game that can't progress (no legal action, or no player to act), a frozen screen, an event-loop
  stall over 250 ms on the server, an AI move over its budget.
- **Rules**: an illegal action accepted, a legal action missing or rejected, a broken invariant, replay mismatch, a
  result that differs from the rules or FAQ.
- **Resource**: unbounded memory, CPU, storage or bandwidth from a bounded input; growth over a long session.
- **Security**: an access, integrity, confidentiality or availability break against the threat model.
- **UX/a11y**: axe violations (serious or critical), lost state, unreadable layout at a supported size.

Not a finding: something that only fails with prod-scale infrastructure we don't run, known and quarantined flakes
(they still need their bead), or a duplicate of an open bead (comment on that bead instead).

## Severity

| Level | Bead | Meaning | Examples |
| --- | --- | --- | --- |
| Critical | P0 | Remote crash/takeover, data or secret exposure, auth bypass, any player can break other players' games | malformed message kills the server; read another player's hand |
| High | P1 | A single game breaks or desyncs, unbounded resource use from one client, illegal move accepted in normal play, saves lost | stuck game, replay mismatch, pack that hangs the AI, memory growth that kills a tab in under 1 h |
| Medium | P2 | Wrong rule in a rare combination, degraded but recoverable, needs unusual conditions | cross-card edge case, reconnect storm slows but recovers |
| Low | P3 | Cosmetic, logging, hardening with no known exploit | noisy log, minor a11y, missing limit with no demonstrated harm |

## Exit criteria

Each workstream has a minimum budget (in `plan.md`). A workstream is **done** when:

1. Its budget has been spent with its harness committed and runnable again (CI job, `workflow_dispatch` input or npm
   script).
2. Every finding is a bead under its workstream bead, with severity, repro and class.
3. **No open Critical (P0) or High (P1) findings.** Each is fixed with a regression test, merged, and the harness
   re-run on the fix shows it clean.
4. Medium and Low findings are either fixed or left open with an owner note; they don't block.
5. The results are written up in `docs/security/` (WS3, WS6) or `docs/perf/` (WS1, WS2, WS4, WS5, WS7) as a dated page,
   and any new CI job or pipeline is documented in `docs/architecture/` per AGENTS.md.

The epic is done when all seven workstreams are done and a final 24 h nightly cycle of the WS1, WS2 and WS4 harnesses
passes with no new P0/P1.
