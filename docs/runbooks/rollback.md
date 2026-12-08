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

1. Find the previous release: every promoted commit carries an annotated `release/<image tag>` tag
   (`git fetch --tags && git tag -l 'release/*' --sort=-creatordate | head`; `git show release/<tag>` shows the
   image, promote date and run). The live one is also named in the last promote run's readiness summary.
2. Run the promote workflow (Actions → promote → Run workflow on `main`) with the previous release's image tag
   (the tag name without `release/`) as input; add `skip_staging_gate` if its `staging/e2e` is missing. Equivalent:
   revert the bump commit (`git log --oneline -- deploy/k8s/overlays/prod/kustomization.yaml`, messages
   `deploy: wizwar <tag> [skip ci]`) with a PR. (Use a normal commit, not a force push: Argo CD follows `main`.)
3. Argo CD syncs within its poll interval (about 3 minutes; `argocd app sync wizwar-prod` to go now). Recreate
   stops the bad pod and starts the old image; clients reconnect and matches are restored from `/data`.
4. Check: the `wizwar-smoke` hook passes, and `node scripts/smoke-deploy.mjs https://<hostname> <old tag>`.

Emergency (git or CI unavailable): `argocd app rollback wizwar-prod <history id>` (`argocd app history
wizwar-prod`) works, but auto-sync must be disabled first (`argocd app set wizwar-prod --sync-policy none`) or it
re-applies `main`; revert in git afterwards and re-enable auto-sync.

**Stored data:** a rollback across a change to the store format or `RULES_VERSION` makes the older server move the
newer matches to `/data/matches/quarantine/` (`WizwarMatchQuarantined`); move them back to `/data/matches/` after
rolling forward again.
Release notes say when a rollback is unsafe; take a backup before such an upgrade (`kubectl -n wizwar create job
--from=cronjob/wizwar-backup backup-now`), and if needed restore it after rolling back
([backup-restore.md](backup-restore.md)).
