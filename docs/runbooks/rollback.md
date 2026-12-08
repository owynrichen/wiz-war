# Runbook: smoke test and rollback (k3s)

Deploys are git commits: the promote workflow writes the image tag into `deploy/k8s/overlays/prod/kustomization.yaml`
and Argo CD (`wizwar-prod`, auto-sync) applies it. The design is in
[../architecture/deploy-selfhosted.md](../architecture/deploy-selfhosted.md#cicd).

## Smoke tests

- **In the cluster, automatic:** the Argo CD PostSync hook Job `wizwar-smoke`
  (`deploy/k8s/overlays/prod/smoke-hook.yaml`) runs after every sync that leaves the app healthy. It runs the
  deployed game image, so its baked-in `APP_VERSION` is the version that should be live, and checks for up to 2.5
  minutes that `http://wizwar:3000/api/health` is OK and `/api/version` reports that version for both server and
  client, then the headers, a 1v1 turn against the AI and the pod's dependencies
  ([change-safety.md](../architecture/change-safety.md#post-deploy-smoke-test)); an older image without those gets
  only the health and version check. If it fails, the sync shows **Failed** in Argo CD (`argocd app get wizwar-prod`, or the hook's log:
  `kubectl -n wizwar logs job/wizwar-smoke`).
- **Through the public hostname, by hand or from any machine:** `node scripts/smoke-deploy.mjs
  https://<hostname>` checks the same thing via Cloudflare, the LXC and Traefik, against the tag pinned in the prod
  overlay (or pass a tag as the second argument). Run it after each promotion.
- **Continuous:** add a Cloudflare health check (or any uptime monitor) on `https://<hostname>/api/health`.

## Roll back

**Use the rollback workflow** (`.github/workflows/rollback.yml`; Actions → rollback → Run workflow on `main`):

- **`tag`:** empty means the release promoted before the live one: the newest earlier tag in the prod overlay's git
  history that has a `release/<tag>` tag. Or give an image tag; it must have a `release/<tag>` tag (it was promoted
  before), otherwise the workflow refuses. List them with `git fetch --tags && git tag -l 'release/*'
  --sort=-creatordate | head`; `git show release/<tag>` shows the image, promote date and run.
- **`reason`:** required. It goes into the job summary, the bump commit and the marker tag.

The workflow skips the staging and nightly gates, because the target already passed them when it was promoted. It
checks the image exists in GHCR, then pushes an annotated marker tag `rollback/<bad tag>` with the reason and run
link. It creates no `release/*` tag. It commits `deploy: wizwar <target> (rollback from <bad>) [skip ci]` to the prod
overlay with the deploy key, then waits up to 15 minutes for the public site to serve the target. The job summary
records the time to healthy, and the run fails if prod doesn't get healthy.

The `wizwar-git-poller` asks Argo CD to refresh within ~15 seconds of the push (its own poll, the fallback, is about every 3 minutes; `argocd app sync wizwar-prod` to go now). Recreate stops the bad pod and starts
the old image; clients reconnect and matches are restored from `/data`. Afterwards, check that the `wizwar-smoke`
hook passed.

**Without the workflow:** run promote with the previous release's tag (add `skip_staging_gate` and
`ignore_nightly` if needed, and `watch_minutes: 0`), or revert the bump commit in a PR
(`git log --oneline -- deploy/k8s/overlays/prod/kustomization.yaml`). Use a normal commit, not a force push: Argo CD
follows `main`.

## Automatic rollback

After a promote that changed prod, `promote.yml`'s **watch** job watches prod for `watch_minutes` (default 30; 0
turns it off).

1. It waits up to 15 minutes for `https://wizwar.owynrichen.com` to serve the new tag (`scripts/smoke-deploy.mjs`).
2. Then, every minute, it runs the smoke test once and reads the commit's **`prod/alerts`** statuses.
3. Prod counts as bad if any of these happens:
   - it never serves the new tag;
   - the smoke test fails 3 times in a row;
   - a `prod/alerts` failure status appears that is newer than the watch.
4. When prod is bad, the **auto-rollback** job calls `rollback.yml` with `automatic: true`. The target is the tag that was live before
   the promote.

**Where `prod/alerts` comes from:**

- The AlertmanagerConfig `wizwar-rollback-relay` (`deploy/k8s/observability/alerting/rollback-relay-config.yaml`)
  sends these alerts to the in-cluster relay `wizwar-rollback-relay` (`deploy/k8s/observability/rollback-relay.yaml`):
  `WizwarSlo{Availability,ActionLatency,AiLatency}FastBurn`, `WizwarHttp5xxRate`, `WizwarClientErrorSpike`,
  `WizwarDown` and `WizwarSyntheticFailing`. They still go to ntfy as well, because the operator sets `continue`.
- The relay reads the live version from the public `/api/version`. It posts `prod/alerts` as `failure`, with the
  alert names, on that version's commit, or as `success` when the alerts resolve.

**Guards:**

- No automatic rollback when the previous tag has no `release/*` tag (unknown previous release), or when the promote
  changed nothing.
- At most one automatic rollback per release: the marker `rollback/<bad tag>` refuses a second one.
- It does nothing if prod has already moved off the bad tag, for example after a manual rollback or a newer promote.
- The rollback doesn't call promote, so it can't start another watch.
- A next promote waits for the watch, because both use the `promote` concurrency group.

**Why this design** (wiz-war-czh.4): Prometheus and Alertmanager aren't reachable from GitHub, so something in the
cluster has to report out. We didn't give the cluster a token with Actions permissions, so it can't call
`gh workflow run`. The relay's token can only write commit statuses. A leaked token or a forged alert can at worst
roll prod back once, to a release that already passed the gates. The relay has no inbound route except from the
Alertmanager pod (NetworkPolicy), and outbound it only reaches 443. The decision and the deploy key stay in GitHub
Actions.

**Token (Owyn):** create a fine-grained personal access token:

- **Resource owner:** owynrichen. **Repository access:** only `owynrichen/wiz-war`.
- **Repository permissions:** *Commit statuses: Read and write*, nothing else. Metadata: read is added
  automatically.
- **Expiry:** 1 year.

Put it in the `rollback-relay` Secret with
`sops deploy/k8s/observability/secret.enc.yaml` (key `GITHUB_STATUS_TOKEN`), commit, and let Argo CD sync. Then
restart the relay: `kubectl -n observability rollout restart deploy/wizwar-rollback-relay`. Until then, the relay
logs alerts and posts nothing (dry run), and only the smoke checks can trigger an automatic rollback. To test the
relay: `kubectl -n observability logs deploy/wizwar-rollback-relay` after an alert fires.

**After an automatic rollback:** the failed promote run's summary and the `rollback/<tag>` tag say why. Fix forward,
and promote a newer tag. To promote the same tag again (if the alert was a false alarm), promote it by hand; it gets
watched again, but there is no second automatic rollback.

## Rollback drill (quarterly)

Run rollback with `drill: true` (and a `reason`). It only touches **staging**:

1. It pushes the given tag, or by default prod's live release, to the `staging-deploy` branch.
2. It waits for `https://wizwar-staging.owynrichen.com` to serve that tag.
3. It pushes back the tag staging ran before, and waits again.
4. It records both times to healthy in the job summary.

If it fails halfway, the next main push redeploys staging anyway. Record each result below. A recurring bead reminds
us every quarter.

| Date | Run | Deploy known image | Roll back | Notes |
| ---- | --- | ------------------ | --------- | ----- |
| 2026-12-08 | [48011349986](https://github.com/owynrichen/wiz-war/actions/runs/48011349986) | `0.1.0-598.9788ab2`: 105 s | back to `0.1.0-619.5298830`: 396 s | First drill. Time to healthy is mostly Argo CD's 3-minute poll; the variance is where the push lands in the poll cycle (+ Recreate and image pull). Worst case is about 7 minutes; an Argo CD git webhook would cut it to under 2. |
| 2026-12-08 | [48076865088](https://github.com/owynrichen/wiz-war/actions/runs/48076865088) | `0.1.0-622.7631c24`: 21 s | back to `0.1.0-624.b7cdc83`: 31 s | After the `wizwar-git-poller` (wiz-war-czh.27): Argo CD refreshes within 15 s of the push, so time to healthy is now the poll, the sync and Recreate. Well under the 2-minute goal. |

Emergency (git or CI unavailable): `argocd app rollback wizwar-prod <history id>` (`argocd app history
wizwar-prod`) works, but auto-sync must be disabled first (`argocd app set wizwar-prod --sync-policy none`) or it
re-applies `main`; revert in git afterwards and re-enable auto-sync.

**Stored data:** a rollback across a change to the store format or `RULES_VERSION` makes the older server move the
newer matches to `/data/matches/quarantine/` (`WizwarMatchQuarantined`); move them back to `/data/matches/` after
rolling forward again.
Release notes say when a rollback is unsafe; take a backup before such an upgrade (`kubectl -n wizwar create job
--from=cronjob/wizwar-backup backup-now`), and if needed restore it after rolling back
([backup-restore.md](backup-restore.md)).
