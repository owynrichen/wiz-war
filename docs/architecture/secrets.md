# Secrets inventory and rotation

Last reviewed: 2026-12-12

Every secret and key Wiz-War uses: where it lives, what uses it, its scope, its expiry, how to rotate it, and what a
leak means (bead `wiz-war-czh.21`, gap G21 in [change-safety.md](change-safety.md#adversarial-review-how-a-bad-change-gets-through)). Values never appear
here or anywhere in git except SOPS-encrypted. How SOPS, KSOPS and Argo CD fit together is in
[deploy-selfhosted.md](deploy-selfhosted.md#secrets-workflow-built-wiz-war-s414).

## Where secrets live

| Store | What is there | How to list (names only) |
|---|---|---|
| SOPS files | `deploy/k8s/overlays/prod/secret.enc.yaml`, `deploy/k8s/overlays/staging/secret.enc.yaml`, `deploy/k8s/observability/secret.enc.yaml`, `deploy/k8s/observability/ntfy-secret.enc.yaml`; key names are in each `secret.example.yaml` | `sops -d <file>` (needs the age key) |
| GitHub Actions secrets | `PROMOTE_DEPLOY_KEY`, `STAGING_METRICS_TOKEN` (plus the automatic `GITHUB_TOKEN`) | `gh secret list` |
| Repo deploy keys | `promote` (read-write, bypasses the `main` ruleset) | `gh repo deploy-key list` |
| Owyn's macOS Keychain | private copies, service `wizwar-<NAME>` (and `wizwar-STAGING-<NAME>`), and the age key as `sops-age-key` | `security find-generic-password -s wizwar-<NAME>` (prints attributes, not the value, without `-w`) |
| Cluster only | Argo CD `argocd/sops-age`, cert-manager `cert-manager/cloudflare-api-token` | `kubectl get secret -n <ns> <name>` |
| Password manager | the age private key (the disaster-recovery copy) | - |

**`~/wizwar-secrets-2026-12-05.txt`** (a plain-text dump from the initial setup) still existed on 2026-12-11. Every
value in it is in the Keychain; delete it (`rm -P ~/wizwar-secrets-2026-12-05.txt`) and empty the Trash.

## The encrypted files in the repository

There are four SOPS files, one per place the secrets are used: Kubernetes Secrets have to live in the namespace of
the pods that read them, so production, staging and the observability stack each get their own file (the ntfy URL is
a separate file only because it was added later). Values are encrypted with the age key; key names stay readable.

| File | Kubernetes Secret (namespace) | Keys | Used by |
|---|---|---|---|
| `deploy/k8s/overlays/prod/secret.enc.yaml` | `wizwar-secrets` (`wizwar`) | `ANALYTICS_ID_SECRET`, `ANALYTICS_TOKEN`, `REPORTS_TOKEN`, `PROMETHEUS_METRICS_TOKEN`, `GITHUB_ISSUES_TOKEN` | the production game server |
| | `wizwar-backup` (`wizwar`) | `RESTIC_PASSWORD` | the nightly backup CronJob (suspended until the NAS is set up) |
| | `wizwar-nas` (`wizwar`) | `RCLONE_CONFIG_NAS_USER`, `RCLONE_CONFIG_NAS_PASS` (placeholders) | the backup's NAS upload |
| `deploy/k8s/overlays/staging/secret.enc.yaml` | `wizwar-secrets` (`wizwar-staging`) | `ANALYTICS_ID_SECRET`, `ANALYTICS_TOKEN`, `REPORTS_TOKEN`, `PROMETHEUS_METRICS_TOKEN`, `GITHUB_ISSUES_TOKEN`: prod's five keys with staging's own values (`GITHUB_ISSUES_TOKEN` is unused there) | the staging game server |
| | `wizwar-staging-gate` (`wizwar-staging`) | `GITHUB_STATUS_TOKEN` | the in-cluster staging gate that posts the `staging/e2e-cluster` status |
| `deploy/k8s/observability/secret.enc.yaml` | `grafana-admin` (`observability`) | `GRAFANA_ADMIN_PASSWORD` | the game's Grafana |
| | `prometheus-scrape` (`observability`) | `PROMETHEUS_METRICS_TOKEN`, `STAGING_PROMETHEUS_METRICS_TOKEN` | Prometheus scraping prod and staging `/metrics`; the synthetic probe's deep health check |
| | `rollback-relay` (`observability`) | `GITHUB_STATUS_TOKEN` | the rollback relay (posts `prod/alerts`) |
| `deploy/k8s/observability/ntfy-secret.enc.yaml` | `ntfy-webhook` (`observability`) | `url` (the ntfy topic URL) | Alertmanager's ntfy route |

`PROMETHEUS_METRICS_TOKEN` and `GITHUB_STATUS_TOKEN` appear twice on purpose: the same value has to be in both the
server's and the reader's namespace (rotate both together).

## Inventory

Expiry: GitHub's API returns a `github-authentication-token-expiration` header for expiring tokens; on 2026-12-11
neither fine-grained PAT returned one, so they appear to have no expiry. They get a planned yearly rotation
instead. Dates for every secret with an expiry or a planned rotation are in `deploy/secret-expiry.json` (dates only).

| Secret | Lives in | Used by | Scope | Created / expiry | If it leaks |
|---|---|---|---|---|---|
| `ANALYTICS_ID_SECRET` (prod, staging) | SOPS `wizwar-secrets`; Keychain | server: HMAC that pseudonymises player ids in analytics | per environment | 2026-12; none | analytics ids can be linked back to guest ids; rotating breaks continuity of old analytics ids |
| `ANALYTICS_TOKEN` (prod, staging) | SOPS `wizwar-secrets`; Keychain | bearer for the analytics export endpoint | read analytics | 2026-12; none | aggregate gameplay analytics readable |
| `REPORTS_TOKEN` (prod, staging) | SOPS `wizwar-secrets`; Keychain | the problem-report admin viewer and `npm run reports` ([problem-reports.md](problem-reports.md)) | read player problem reports | 2026-12; none | reports (descriptions, logs, contact) readable: a privacy incident |
| `PROMETHEUS_METRICS_TOKEN` (prod, staging) | SOPS `wizwar-secrets` and observability `prometheus-scrape` (`STAGING_PROMETHEUS_METRICS_TOKEN` for staging); Keychain | Prometheus scrapes `/metrics`; `/api/health?deep=1` | read metrics | 2026-12; none | server metrics readable |
| `STAGING_METRICS_TOKEN` | Actions secret; Keychain | CI `staging-e2e` deep health check; the staging load test's `/metrics` scrape (promote, load-test.yml) | staging metrics | 2026-12-08; none | staging metrics readable |
| `GITHUB_ISSUES_TOKEN` (prod, staging) | SOPS `wizwar-secrets`; Keychain | server files problem reports as issues ([problem-reports.md](problem-reports.md)) | fine-grained PAT, this repo, Issues read-write | 2026-12-06; no expiry seen, rotate yearly | issue spam or edits on the repo |
| `GITHUB_STATUS_TOKEN` | SOPS staging `GITHUB_STATUS_TOKEN` Secret and observability (rollback relay); Keychain | staging gate posts `staging/e2e-cluster`; the rollback relay posts `prod/alerts` | fine-grained PAT, this repo, Commit statuses read-write | 2026-12-08; no expiry seen, rotate yearly | forged statuses could pass or block promote gates |
| `PROMOTE_DEPLOY_KEY` | Actions secret; deploy key `promote`; Keychain | `promote.yml`, `rollback.yml`, `golden-synth` push to `main` | SSH, this repo, read-write, bypasses the ruleset | 2026-12-07; none | anyone can push to `main` without review, and so deploy: high |
| `GRAFANA_ADMIN_PASSWORD` | SOPS observability `grafana-admin`; Keychain | Grafana admin login | Grafana admin | 2026-12; none | dashboards, logs and traces readable and editable |
| ntfy topic URL | SOPS `ntfy-secret.enc.yaml` (`url`); Keychain `wizwar-NTFY_ALERT_TOPIC` | Alertmanager pushes alerts to Owyn's phone | the URL is the only access control | 2026-12; none | others can read or spam alerts |
| `RESTIC_PASSWORD` | SOPS prod `wizwar-backup`; Keychain | backup CronJob encrypts `DATA_DIR` backups on the NAS | all backups | 2026-12; none | backups readable by anyone with NAS access |
| `RCLONE_CONFIG_NAS_USER`, `RCLONE_CONFIG_NAS_PASS` | SOPS prod `wizwar-nas` | backup CronJob writes to the NAS | the NAS backup share | 2026-12; none | NAS share readable and writable |
| age private key (`sops-age`) | Keychain `sops-age-key`; password manager; `~/.config/sops/age/keys.txt`; cluster `argocd/sops-age` | decrypts every SOPS file (people and Argo CD) | everything above | 2026-12-06; none, rotate every 2 years or on leak | every secret above leaks: rotate them all |
| `cloudflare-api-token` | cluster `cert-manager/cloudflare-api-token` (not in git) | cert-manager DNS-01 for the cluster's certificates | Cloudflare Zone DNS edit | 2025-03-08; check the token's TTL in the Cloudflare dashboard | DNS records of the zone can be changed: hijack risk |
| `GITHUB_TOKEN` | Actions, automatic | every workflow | per job `permissions:` | per run | - |

## Rotation

General rule: generate the new value, put it in the Keychain (`security add-generic-password -U -s wizwar-<NAME> -a
owynrichen -w`, which prompts, so the value isn't in shell history), update the store, let it deploy, verify, then
revoke the old one. Update `deploy/secret-expiry.json` with the new dates.

- **SOPS-held values** (analytics, reports, metrics, Grafana, ntfy, restic, NAS, the PATs in the cluster):
  `openssl rand -hex 32` for random tokens; `sops deploy/k8s/overlays/prod/secret.enc.yaml` (or staging /
  observability), commit through a PR, Argo CD syncs and the server Deployment restarts (Recreate: a few seconds of
  downtime; the client reconnects). `PROMETHEUS_METRICS_TOKEN` must change in the overlay and in observability's
  `prometheus-scrape` in the same PR or scrapes 401 until both land. `ANALYTICS_ID_SECRET` rotation re-keys analytics
  ids (old and new ids no longer match). `RESTIC_PASSWORD`: run `restic key add` / `restic key remove` against the
  repository rather than replacing the value, or the old backups become unreadable.
- **Fine-grained PATs** (`GITHUB_ISSUES_TOKEN`, `GITHUB_STATUS_TOKEN`): GitHub → Settings → Developer settings →
  Fine-grained tokens → Regenerate (keeps the scope, this repo only, Issues or Commit statuses read-write); update the
  Keychain and the SOPS files; once synced, check one report files an issue (or a status posts). No downtime; reports
  queue no issue while the token is invalid. Runbook: [../runbooks/rollback.md](../runbooks/rollback.md) for the
  status token.
- **`PROMOTE_DEPLOY_KEY`:** `ssh-keygen -t ed25519 -N '' -f /tmp/promote -C promote`; `gh repo deploy-key add
  /tmp/promote.pub --allow-write -t promote`; `gh secret set PROMOTE_DEPLOY_KEY < /tmp/promote`; Keychain; delete the
  old key (`gh repo deploy-key delete <id>`); re-add the new key as a ruleset bypass actor if the ruleset lists it;
  `rm -P /tmp/promote*`. Verify with a manual `promote.yml` run. No downtime.
- **`STAGING_METRICS_TOKEN`:** it is staging's `PROMETHEUS_METRICS_TOKEN`; rotate that, then `gh secret set
  STAGING_METRICS_TOKEN`.
- **ntfy topic:** pick a new random topic, subscribe the phone, update `ntfy-secret.enc.yaml`, test with a manual
  alert, unsubscribe the old topic.
- **Cloudflare token:** Cloudflare → My Profile → API Tokens → create with Zone DNS Edit on the zone only (set a TTL);
  `kubectl -n cert-manager create secret generic cloudflare-api-token --from-literal=api-token=<new> --dry-run=client
  -o yaml | kubectl apply -f -` (enter via a prompt, not history); check a Certificate renews (`cmctl renew`), then
  revoke the old token. Certificates keep serving meanwhile. A revoked token silently stops renewals: that is how the
  mid-2025 expiry happened ([deploy-selfhosted.md](deploy-selfhosted.md#cluster-platform-versions-and-node-fixes)).
- **age key:** `age-keygen` a new key; add its public key to `.sops.yaml` beside the old one; `sops updatekeys` every
  `*.enc.yaml`; replace `argocd/sops-age` (`kubectl -n argocd create secret generic sops-age --from-file=keys.txt=...
  --dry-run=client -o yaml | kubectl apply -f -`) and restart the repo-server; then remove the old recipient and run
  `updatekeys` again; store the new key in the Keychain and password manager. If the old key leaked, git history still
  holds files it decrypts: rotate every value too. No game downtime; Argo CD can't render between the two steps if
  done out of order.

## Reminders

`.github/workflows/secret-expiry.yml` runs monthly (and by hand): `tools/secret-expiry.mjs` reads
`deploy/secret-expiry.json` and, when anything is within 30 days of `expires` or `rotateBy` (or past it), fails and
opens or comments on a "Secrets due for rotation" issue. Try it locally with `node tools/secret-expiry.mjs
2027-11-10` (a date to check against).
