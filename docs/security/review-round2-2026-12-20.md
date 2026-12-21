# Security review round 2, 2026-12-20 (WS6)

Spec 021, workstream 6 (`wiz-war-nhll.6`). Active, hands-on tests against a **local** server (`localhost:4791`, a
local `REPORTS_TOKEN`, `TRUST_PROXY=1`) and in-process test servers. Nothing was sent to prod or staging. Builds on
[review-2026-12-17.md](review-2026-12-17.md), [protocol-fuzz-2026-12-20.md](protocol-fuzz-2026-12-20.md) (WS3) and
[../perf/adversarial-creator-2026-12-20.md](../perf/adversarial-creator-2026-12-20.md) (WS2), which this doesn't repeat.

## Findings

| Bead | Severity | Finding | Fix and test |
| --- | --- | --- | --- |
| wiz-war-nhll.6.1 | P0 | A player seated in a live match filed a report with `matchId` and `publish: "full"`. The public GitHub issue links `/api/report-files/<key>/replay`, which served the seed and every action while the match was still playing. That reveals every hand and the deck order (a cheat that reads other players' hands) | The public replay answers 404 until the match is finished. Test: `githubIssues.test.ts`, "never serves the replay ... still being played" (it got 200 before the fix) |
| wiz-war-nhll.6.3 | P2 | Issue references in the issue's Context cells and title (`facebook/react#1`, `#2`, `GH-3`) became links. They also back-linked from other repositories under the bot's name | A zero-width space goes after `#` and `GH-` when a digit follows. Test: `githubIssues.test.ts`, "defuses issue references" |
| wiz-war-nhll.6.2 | P3 | Wrong `Authorization: Bearer` guesses on `/api/reports*` and `/api/admin/packs*` were never throttled (15 of 15 answered 404) | Wrong guesses count against the moderator-login limit (10 a minute per address). After that, even the right token gets 404 from that address. Test: `reports.test.ts`, "throttles bearer-token guesses" |
| wiz-war-nhll.6.4 | P3 | A 783-byte JPEG whose SOF0 header declares 65000×65000 pixels was accepted as a screenshot (201). It would then be decoded in the moderator viewer and on GitHub | `imageSize()` reads JPEG SOF and WebP VP8/VP8L/VP8X headers, and images with a side over 8192 are refused. Test: `reports.test.ts`, "refuses images that declare huge dimensions" |
| wiz-war-nhll.6.5 | P3 | The service worker's navigation route cached any URL opened as a page in `wizwar-pages`, including API responses marked `no-store` (a published replay, a report file) | The navigation route skips `/api/`, `/ws` and `/metrics` |
| wiz-war-z9vm (existing, deferred) | P3 | Re-tested: with neither `TRUSTED_PROXY_CIDRS` nor `CF_EDGE_SECRET` set (as in the prod overlay today), a rotating `Cf-Connecting-Ip` header gets around every per-address limit, including the moderator login limit. This can only be exploited if Traefik can be reached other than through cloudflared | Comment added to the bead; Owyn's decision |

## Tested and holding

- **`wz_mod` session cookie:** the session id is random (32 bytes) and set by the server. A forged or unknown id gets
  404, so session fixation isn't possible. The cookie is `HttpOnly; SameSite=Strict`, scoped to `/api/reports` and
  `/api/admin/packs`, and expires after 8 hours. Logout deletes the session on the server, and the old cookie then
  gets 404. Login with a foreign `Origin` gets 404. A state-changing `POST` with the cookie gets 403 from a foreign
  `Origin` and 404 with no `Origin`; it works only from the page's own origin. Logins are limited to 10 a minute per
  address (the 11th try gets 429).
- **Reports viewer and issue body:** report text, contact, logs and settings are rendered by React. The client has
  no `dangerouslySetInnerHTML`, `innerHTML` or `eval`. The only `href`s come from GitHub's own answer and from
  `GRAFANA_URL`. In the issue body, fenced text can't break out (`` ``` ``), and `@` mentions, links and e-mail
  addresses are removed. Image injection fails because `[` and `]` are escaped in cells. `<details>` content is
  fenced.
- **Attachments and screenshots:** the image type is checked by magic bytes. They are served as `image/*` with
  `nosniff` and (public files) `default-src 'none'`, so a JPEG/HTML polyglot can't run as a page or a script.
- **Workshop packs:** packs carry ids only, never media or URLs. `look.illustration` is looked up in the art
  manifest, and an unknown key gets the placeholder, so `javascript:`, `data:` and SVG can't get in. Text goes
  through React and the text filter (WS2 covered bypasses of the filter).
- **Replays:** the finished-match replay is throttled (L3). `?replay=` ids are URL-encoded by the client.
  Spectators get `viewFor(null)` (WS3).
- **CSP and headers:** CSP (`script-src 'self' 'wasm-unsafe-eval'`, `frame-ancestors 'none'`, `base-uri 'none'`),
  `nosniff`, `X-Frame-Options`, `Referrer-Policy` and COOP are set on the page and on API answers. There are no
  inline scripts and no HTML sinks, so injection payloads have nowhere to run.
- **Client:** there are no `window` `message` or `storage` listeners. The service worker accepts only
  `SKIP_WAITING`, and only from pages it controls. Missing `/static/` files get 404 (L2), so an HTML answer can't be
  cached under an immutable URL.

## Not done

- **ZAP baseline:** neither Docker nor ZAP is available on this machine. Covered by the manual header and payload
  checks above. Follow-up bead: wiz-war-nhll.6.6.

## For Owyn

1. **Cloudflare origin lock (wiz-war-z9vm):** either set `CF_EDGE_SECRET` (a Cloudflare Transform Rule that adds
   `X-Wizwar-Edge`), or set `TRUSTED_PROXY_CIDRS` in the prod overlay. Or confirm that Traefik can only be reached
   through cloudflared.
2. **GitHub:** keep the `main` and `v*` tag rulesets from round 1 on. No token rotation is needed: no secret was
   exposed.
3. **Reports token:** use at least 32 random characters. Startup refuses fewer than 16.
