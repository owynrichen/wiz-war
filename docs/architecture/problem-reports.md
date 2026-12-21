# Player problem reports

Last reviewed: 2026-12-20

Players can report a problem from inside the game with everything needed to review it and to reproduce it
(wiz-war-3e3.16, [spec](../../specs/009-problem-reports/spec.md)). A report goes to the game server, which adds its
own side and stores it under `DATA_DIR/reports`. An admin (Owyn) reviews it in the token-protected viewer at
`/?reports` or with `npm run reports`, replays the match at the reported move, and files a bead from it.

```mermaid
sequenceDiagram
    participant P as Player browser
    participant S as Game server
    participant D as DATA_DIR/reports
    participant A as Admin viewer
    participant G as GitHub issues
    P->>P: Report a problem (menu, Settings, error toast, crash screen)
    P->>P: capture context, screenshot, preview and consent
    P->>S: POST /api/reports (same origin, guest token as bearer)
    S->>S: validate, scrub, cap, rate limit
    S->>S: add match replay (reporter seated) and server log lines
    S->>D: r-id.json, r-id.jpg and r-id.a0.jpg (attachments)
    S-->>P: 201 with the report id
    S->>S: event wizwar.problem_report.received and metric
    S-->>G: queue posts the anonymised GitHub issue (retry, rate limit, dedupe)
    A->>S: GET /api/reports with REPORTS_TOKEN
    A->>A: Reproduce opens the replay at the reported move
```

## Where players find it

- **Report a problem** in the app controls: the game's Menu panel (also during tutorials) and the top bar.
- **Settings → Privacy → Report a problem** (the main menu reaches it through Settings).
- On every **error toast** and on the **crash screen** (`ReportingBoundary`), which open the form with a note that
  something went wrong.
- After a **hang** (wiz-war-4fo): an action, create, join, start or configure message with no `state`, `match` or
  `error` within 15 s, or a frozen page (the 1 s watchdog in `watchHangs` fired 5 s or more late while the page was
  visible, or 8 frames of 250 ms+ within 10 s). A small warning toast says what happened and offers the form; it
  goes by itself after 20 s and is offered at most twice a page and once every 10 minutes (`noteHang` in
  `diagnostics.ts`; never under browser automation, `navigator.webdriver`). Each offer counts `wizwar.client.hangs` by `wizwar.hang.kind`.

`diagnostics.ts` is the only part on the first screen (a few hundred bytes). The form (`report/ReportDialog.tsx`,
`report/capture.ts`, its text in `data/locales/en.report.json`) and the viewer (`report/ReportsAdmin.tsx`) are lazy
chunks. The form renders into its own React root so any screen, even the crash screen, can open it. The page
screenshot is taken while the form is open and gives up after 30 s (then only the board's canvases are sent); the form
can be sent before it is ready (wiz-war-2pzk).

The description is read from the text field itself when the player presses Send, and a finished IME composition
(`compositionend`) or blur updates it, so text iOS still holds in an uncommitted predictive-text or autocorrect
composition is not cut off (wiz-war-f7v).

## What a report contains

Everything below is shown in the form's **What will be sent** preview before the player ticks consent.

| Part | Source | Notes |
|---|---|---|
| What happened, category, optional contact | the form | contact only if typed (kept as given, for a reply) |
| Version, locale, screen, 2D/3D, path, device class, browser family, GPU family | `capture.ts` `collect` | GPU family from `WEBGL_debug_renderer_info`, trimmed to the model name |
| Display | `displayInfo` | viewport and screen size, `devicePixelRatio`, orientation type and angle, safe-area insets, `visualViewport` size and scale, standalone/fullscreen (PWA), coarse/fine pointer, hover, touch points, reduced motion, contrast and forced colours |
| Settings | the settings store | scalar values only (key bindings and other objects left out) |
| Client logs | `diagnostics.ts` ring (200) | every `console.debug/log/info/warn/error` with time and level, scrubbed in `scrubLine` (UUIDs, guest ids, e-mails, query strings, token-like strings; 32-hex trace ids kept) |
| Errors | ring (20) | uncaught errors, rejections, render errors (`errorReporting.tsx`) |
| Long frames | ring (100) | 3D frames over 50 ms (`FrameStats.tsx`) |
| Trace references | ring (50) | trace and span ids of recent WebSocket messages (`traceSend`, `wsEvent`) and fetches (the SDK's fetch instrumentation), with the page's session id and connection count |
| Match / tutorial | `where` | match id; tutorial id and step |
| Screenshot | `screenshot()` | the whole visible page (wiz-war-l49): `modern-screenshot` (a lazy chunk, loaded only when the form opens) draws the DOM and the canvases, which are copied right after a forced 3D render (WebGL clears its buffer) and fed to the clone in place of a re-read. Player names (`where.names`: the player, the match's seats, the lobby) become █ blocks in text, `title`, `aria-label` and `alt`; text fields are blocked out; the form's own root (`data-report-hide`) is left out. If the page can't be drawn in 8 s it falls back to the canvases alone. JPEG ≤ 1280 px wide; the player can remove it. Names drawn inside the 3D scene and the one-letter portrait initials are not redacted |
| Attached pictures | `images.ts` `prepareAttachment` | up to 2 pictures the player picks (Attach a screenshot, `image/*`, iOS Photos included): decoded with the EXIF orientation applied, downscaled to ≤ 1600 px on the long side, re-encoded as JPEG (≤ 1 MB, lower quality if needed), metadata segments stripped (`stripJpegMetadata`: EXIF, GPS, XMP, ICC, comments); previewed with Remove |

The server adds:

| Part | Notes |
|---|---|
| `replay`, `step` | `MatchManager.reportReplayFor`: config, seed and actions so far, only when the reporter's guest is seated in the match; seat names replaced by Wizard 1, 2… (`anonymiseReplay`); `step` is the action count at the report |
| `serverLogs` | from the in-memory ring of the last 2000 server log records (`telemetry.ts` `recentLogs`): records in the 30 minutes before the report about the match, the reporter's `wizwar.guest.hash`, or any of the report's trace ids; `client.address`, names, tokens, user agents and guest ids removed |
| `reporter` | `sha256(store salt, guest id)`, stable within one store (`reports/.salt`, 0600) |

Nothing else about the request (address, user agent, token) is stored.

## Endpoint and limits

`POST /api/reports` (`server.ts` `fileReport`, `reports.ts` `sanitizeReport`): same origin (`originAllowed`), body ≤
4 MiB (413), screenshot ≤ 900 KB of base64 JPEG (dropped otherwise), attachments: at most 2, each a JPEG or WebP
by its magic bytes (`imageType`; the declared type is not trusted) of ≤ 1 MiB and at most 8192 px a side (`imageSize`), JPEG metadata stripped again on the
server (`decodeImage`); anything else in `attachments` rejects the report with 400, 5 per hour per address and per guest
(`REPORTS_PER_HOUR`), 60 per hour in total (429, a `rate_limited` security event with `wizwar.limit:
problem_reports`). Malformed reports get 400. The guest token in `Authorization` is optional; without it there is
no reporter hash and no match replay. 201 returns `{ id }`.

Card pack reports (`POST /api/packs/:code/report`, category `pack`, specs/012-card-creator) land in the same store
with the code, reason and comment, count in `wizwar.problem_reports` and `wizwar.pack.reports`, and log
`wizwar.pack.reported`. The viewer's **Card packs** tab (`/?reports=packs`) is the moderation screen
([card-creator.md](card-creator.md)).

Each report logs `wizwar.problem_report.received` (id, category, screenshot, match id, server trace id) and adds to
the `wizwar.problem_reports` counter by category (Prometheus `wizwar_problem_reports_total`). The new-report alert is
on the monitoring side (requested on wiz-war-s4v.21).

## GitHub issues

Every report also opens an issue on the public repo `owynrichen/wiz-war` (wiz-war-a6k, `githubIssues.ts`). The form
asks how much goes there (**On the public issue**): **Summary and a private link** (the default) or **Publish full
details** (explicit opt-in, `publish: 'full'` on the report). The contact is never published.

- **Built at save time** (`issueDraft`), when the names to remove are known: the reporter's guest name, the match name
  and the seated players' names. `anonymizeText` removes them and e-mails, phone numbers, links and bare domains, IPs,
  UUIDs, guest ids and token-like strings, defuses `@` mentions and strips bidi/zero-width controls; the text goes in a
  fenced block (no HTML, links or fence breaks). The issue carries a reference (the first 12 hex of the report's public
  key), never the report id, which holds the exact time; times are to the minute or relative to the report.
- **Summary**: the anonymised description, category, version, screen, 2D/3D, device class, browser family, GPU
  family, locale, viewport and orientation, tutorial step, match moves, and the private viewer link
  `<origin>/?reports=<ref>` (the viewer opens the report with that reference after sign-in). The origin is
  `PUBLIC_URL`, else the first `ALLOWED_ORIGINS` entry.
- **Full details** adds the anonymised client logs (last 60), errors, long frames, trace ids, settings, the screenshot
  and attached pictures as images, and the replay as a download. These are not committed anywhere: the server serves
  them from `GET /api/report-files/<key>/(screenshot|attachment/<n>|replay)`, where the key is an HMAC of the id with
  the store's salt (128 bits), only for reports published in full, with `nosniff` and `default-src 'none'`; GitHub's
  image proxy caches them. They disappear when the report is purged (90 days), so the issue's images do too. The replay answers 404 while its match is still being played (its seed would reveal every hand), and issue references (`#1`, `owner/repo#1`, `GH-1`) in the title and table are defused.
- **Queue** (`IssueQueue`): the draft is stored on the report as `issue` (`pending`, then `filed` with the URL,
  `duplicate`, or `failed` with the error), so restarts resume pending ones. One request at a time; 5xx and network
  errors retry with jittered backoff from 30 s doubling to 1 h, at most 8 attempts; 429 and rate-limited 403 wait for
  `Retry-After` or `x-ratelimit-reset`; other 4xx fail at once. At most `GITHUB_ISSUES_PER_HOUR` (20) new issues per
  rolling hour, the rest wait. A report whose anonymised description matches one filed in the last 7 days (in this
  process) becomes a comment on that issue. Labels: `problem-report`, `category:<category>`, `platform:<device class>`
  (created on the repo with `gh label create`; a new category or device class needs its label added). Saving the report never waits for or depends on GitHub.
- The viewer and `npm run reports` show the issue link or state.
- **Switch and token**: on only with `GITHUB_ISSUES=1` (the configmap has `'0'`) and a real `GITHUB_ISSUES_TOKEN`
  (`wizwar-secrets`; placeholder until set). `GITHUB_ISSUES_REPO` (default `owynrichen/wiz-war`) and
  `GITHUB_ISSUES_API` (the e2e suite's fake) override the target. The token is a fine-grained personal access token
  limited to this repository with **Issues: Read and write** (Metadata: read is added automatically) and nothing else.

## Storage and retention

`ReportStore` (`reports.ts`) writes `DATA_DIR/reports/<id>.json`, `<id>.jpg` and `<id>.a<n>.<jpg|webp>` (`id` = `r-<base36 ms>-<8 hex>`), on
the data PVC in production. After every save and daily it deletes reports older than `REPORTS_RETENTION_DAYS`
(default 90), then the oldest until there are at most `REPORTS_MAX` (500) and they take at most `REPORTS_MAX_MB`
(200). `REPORTS=0` or `PERSIST=0` turns reports off (`POST` answers 404). Backups include the directory with the
rest of `DATA_DIR`.

## Review

- **Viewer** `/?reports`: sign in with `REPORTS_TOKEN`: the viewer posts it once to `POST /api/reports/session` (same origin, 10 tries a minute per address) and gets a random session id in an `HttpOnly; SameSite=Strict; Secure` cookie (`wz_mod`, 8 hours, in memory, scoped to `/api/reports` and `/api/admin/packs`), so page script never holds the token; `DELETE /api/reports/session` signs out. State-changing requests with the cookie need an allowed `Origin`. The bearer header still works for scripts and `npm run reports` (wiz-war-atjk). `GET /api/reports`
  (list, plus Grafana settings), `GET /api/reports/<id>`, `GET /api/reports/<id>/screenshot`, `GET /api/reports/<id>/attachment/<n>` (served with the stored type and `nosniff`), all `Cache-Control:
  no-store`, 404 without the token (constant-time compare; `startupGuards.ts` refuses a token under 16 characters
  in production). It shows the description, contact, client and display table, settings, trace ids, server logs,
  errors, client logs, long frames, the screenshot and every attached picture.
- **Trace links**: clicking a trace id filters the server logs to that trace. With `GRAFANA_URL` set (for example
  `http://localhost:3300` through the port-forward in [observability.md](observability.md#collector-stack)), each
  trace id also links to Grafana Explore on the Tempo data source (`GRAFANA_TEMPO_UID`, default `tempo`, as
  provisioned in `deploy/k8s/observability/grafana/datasources.yaml`); `GRAFANA_LOGS_UID` adds a logs link when a
  Loki-style logs data source exists (the stack has none today: server logs reach the collector's `debug` exporter,
  so the report's own copy is the record).
- **Reproduce** opens the replay viewer on the report's replay at `step`, the exact state at the report;
  **Debug** shows the seed, config and actions. The replay rebuilds the server's state exactly (`reports.test.ts`,
  `e2e/report.mjs`).
- **CLI** `npm run reports` (`tools/reports.mjs`): `list`, `show <id>`, `bead <id>`. It reads `REPORTS_URL` (default
  production) with `REPORTS_TOKEN`, or a local store with `--dir <DATA_DIR>`. `bead` saves `report.json`,
  `replay.json`, `screenshot.jpg` and `attachment-<n>.<jpg|webp>` under `var/reports/<id>/` (git-ignored) and runs `bd create` with the summary
  and those paths.

## Secrets and deploy

`REPORTS_TOKEN` is in the `wizwar-secrets` Secret (`deploy/k8s/overlays/prod/secret.enc.yaml`, template in
`secret.example.yaml`), loaded with `envFrom`. Rotate it with `openssl rand -hex 32` and
`SOPS_AGE_KEY_FILE=~/.config/sops/age/keys.txt sops deploy/k8s/overlays/prod/secret.enc.yaml`.

## Tests

`packages/server/test/githubIssues.test.ts` (golden issue bodies for summary and full details in
`test/__golden__/`, the anonymiser, dedupe, the queue's backoff, Retry-After, give-up, hourly cap and duplicate
comments against a fake GitHub API, and the endpoint: names and ids absent, published images only behind the key),
`packages/server/test/reports.test.ts` (scrubbing, caps, server-log selection, retention and size caps, reporter
hash, rate limits, origin and size refusal, admin auth, replay reproduces the exact state; images by magic bytes,
EXIF/GPS stripping, size and count caps, non-images rejected, attachments served and purged),
`packages/client/test/report.test.ts` (log ring, trace ids, scrubbing, display details, Grafana links, EXIF stripping,
the 1600 px cap, name redaction) and the `report` e2e suite (`packages/client/e2e/report.mjs`: file from a match; the
screenshot is compared region by region with Playwright's own screenshot, so the turn panel (DOM) is in it and the
form is not; attach a picture carrying EXIF, remove and re-add it, check it is downscaled and clean on the server;
opt in to full details, and check the issue the server files on a fake GitHub API: labels, no names or report id, the
screenshot link served; then the viewer shows both images and the issue link, and Reproduce opens the replay; then in WebKit at 440×796 the whole text is sent while its last words are still an uncommitted composition).
