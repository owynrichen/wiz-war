<!--
Sync Impact Report (1.1.0, 2026-11-27, requested by Owyn)
- Version change: 1.0.0 -> 1.1.0 (MINOR: User Experience Consistency (III) now requires localization by default)
- Templates updated: spec-template.md (constitution-driven requirement), plan-template.md (gate) ✅
- Runtime docs: AGENTS.md, docs/localization.md ✅

Earlier report (1.0.0):
- Version change: N/A -> 1.0.0
- Modified principles: (initial creation) added principles: "Code Quality & Review"; "Test-First & Coverage";
  "User Experience Consistency"; "Performance & Scalability"; "Security & Compliance"
- Added sections: none beyond Core Principles + Governance (template preserved)
- Removed sections: none
- Templates updated: .specify/templates/plan-template.md ✅ updated
  .specify/templates/spec-template.md ✅ updated
  .specify/templates/tasks-template.md ✅ updated
- Runtime docs reviewed: .beads/README.md ✅ reviewed
- Commands templates: .specify/templates/commands/*.md ⚠ pending (no files found)
- Follow-up TODOs:
  - [GOVERNANCE_RULES]: intentionally retained placeholder — this section
    often contains team-specific contacts and operational links (security
    owner, communication channel, CI runner names). It must be filled by the
    maintainers with those operational details; left here to avoid guessing.
-->

# Wiz War Constitution

## Core Principles

### Code Quality & Review (I)
Every change to the codebase MUST be high quality, readable, and maintainable. Contribu-
tors MUST follow established style and linting rules, provide clear commit messages,
and keep changes focused and small. All production changes MUST be reviewed by at least
one other developer (peer review) and approved in a Pull Request that includes a de-
scription of intent, risk, and test coverage.

Rationale: Small,-reviewed changes reduce regressions, make blame meaningful, and
improve long-term maintainability.

### Test-First & Coverage (II) (NON-NEGOTIABLE)
Tests are mandatory and MUST be written before or alongside implementation (red-green-
refactor). For every feature, unit tests, integration tests, and acceptance tests are
expected as applicable. The project sets a default minimum test coverage target of
90% (project-level aggregated) — teams MUST document and justify any deviation.

All tests MUST run and pass locally before a commit is finalized. CI runs are re-
quired on every PR and MUST enforce the same coverage and passing requirements. Pre-
commit hooks or an equivalent automation MUST execute the test suite (or fast safety
checks) before allowing commits to branches that target mainline or release branches.

Rationale: Enforcing a test-first discipline and high coverage minimizes regressions and
ensures designability and refactor safety.

### User Experience Consistency (III)
User experience across the product MUST be consistent. UI/UX decisions (interaction
patterns, spacing, typography, motion, and color tokens) MUST be recorded in a living
style guide or design tokens file and referenced by feature specs. Accessibility
standards (WCAG 2.1 AA as a baseline) MUST be considered for all user-facing work.

Every player-visible string MUST be localizable from the start: interface text through
`t(key, params)` with an entry in `data/locales/en.ui.json` (or `en.library.json`), engine and
server text as messages (`m(key, params)`, English in `data/locales/engine/en.*.json`), names
and numbers as placeholders (never concatenated), plurals and lists through the ICU forms and
`Intl`, and layout in logical CSS (start/end, not left/right) so right-to-left languages
mirror. A feature is not done until it passes the pseudo-locale checks (`npm run soak:i18n`)
in both `pseudo` and `pseudo-rtl` (see docs/localization.md).

Rationale: Consistency reduces cognitive load for users, accelerates design decisions,
and prevents fragmentation as the product grows. Localizing as features are built costs
little; retrofitting it later means touching every screen and rule again.

### Performance & Scalability (IV)
Performance budgets and measurable goals MUST be defined for features that affect user
perceived latency, throughput, memory usage, or cost. Default performance targets:
- Client: p95 interactive latency < 200ms where applicable
- Server: p95 request latency < 300ms for primary endpoints; document exceptions

Performance work MUST include benchmarks or load tests that demonstrate targets and
regressions are prevented by CI checks where feasible.

Rationale: Clear performance goals guide design choices and protect user experience as
the system scales.

### Security & Compliance (V) (NON-NEGOTIABLE)
Security is a first-class concern. All code that handles sensitive data, authentication,
authorization, or networking MUST follow secure coding practices and be threat-modeled
at design time. Secrets MUST never be committed; secrets scanning and automated vul-
nerability checks MUST run in CI. Any deviation from security controls requires an
explicit, auditable exception approved by the security owner.

Rationale: Preventing security incidents protects users and the organization; require-
ments here are non-negotiable.

## Development Workflow & Tooling
- Tests MUST be authored and executable from the repository root and documented in the
  relevant spec (spec.md) for the feature.
- Pre-commit hooks or equivalent automation MUST run tests or quick checks prior to
  commits. CI MUST run the full test suite and enforce coverage gates on PRs.
- Tasks and issues MUST be synchronized with Beads (see .beads/README.md). Each
  implemented task MUST reference a bead issue id in the commit/PR.
- Linting, formatting, and static analysis MUST be part of CI and pre-commit checks.

## Governance
Amendments to this constitution require a documented proposal (spec or PR) and a
review period of at least 7 calendar days. Amendments that add principles or clarify
requirements are a MINOR version bump. Amendments that remove or materially redefine
principles are a MAJOR version bump. Wording clarifications and non-substantive fixes
are PATCH bumps.

Amendment procedure:
- Propose change: open a spec or PR describing the amendment and migration steps.
- Notification: notify the team (or relevant mailing list/communication channel).
- Review: collect approvals from at least two maintainers or the security owner if
  the change involves security.
- Ratify: merge the PR after the review period ends and update Last Amended date.

Versioning policy: follow semantic versioning for constitution versions with explicit
reasoning in the amendment PR. The constitution file itself MUST include a Version
line, Ratification date, and Last Amended date in ISO format.

[GOVERNANCE_RULES]

Operational governance (fill team-specific contacts where shown):

- Security owner: `@security-owner` (replace with team alias or email). All
  security exceptions and threat models MUST be reviewed and approved by the
  security owner before merging.
- CI/Build owner: `@ci-owner` (replace with team alias or email). CI pipelines
  MUST include jobs named `ci/test`, `ci/security-scan`, and `ci/coverage` or
  equivalent. Coverage and security jobs MUST gate merges to mainline branches.
- Beads/Issue owner: `@beads-owner` (replace with repo owner); Tasks and PRs
  MUST reference the corresponding Beads issue id (for example `bd#123`) in the
  PR description.
- Communication channel: `#dev-team` (replace with your org channel). Use that
  channel to announce constitution amendment proposals and security exceptions.

Compliance review expectations:

- Any amendment or PR that alters a non-negotiable principle (Test-First,
  Security) MUST be accompanied by a migration plan, impact analysis, and at
  least two maintainer approvals (including security owner when relevant).
- Security reviews: design docs for features that touch authentication, secrets,
  or regulated data MUST include a short threat model and mitigation checklist.

Enforcement and traceability:

- PRs MUST include:
  - Beads issue id(s)
  - Test coverage delta and links to failing/passing CI jobs
  - Short risk statement and rolling-back plan
- Pre-commit hooks: ensure developers install and run the project's pre-commit
  framework (e.g., `pre-commit` or `husky`) which runs linters, basic static
  analysis, and a fast subset of tests. CI runs the full suite.

Operational owners and CI job names above are team-specific. Replace the
placeholders with the real aliases/addresses and CI job identifiers used by your
organization during the next amendment.

**Version**: 1.1.0 | **Ratified**: 2026-02-22 | **Last Amended**: 2026-11-27
