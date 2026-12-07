# Runbook: smoke test and rollback (k3s)

Deploys are git commits: the promote workflow writes the image tag into `deploy/k8s/overlays/prod/kustomization.yaml`
and Argo CD (`wizwar-prod`, auto-sync) applies it. The design is in
[../architecture/deploy-selfhosted.md](../architecture/deploy-selfhosted.md#cicd).

## Smoke tests

- **In the cluster, automatic:** the Argo CD PostSync hook Job `wizwar-smoke`
  (`deploy/k8s/overlays/prod/smoke-hook.yaml`) runs after every sync that leaves the app healthy. It runs the
  deployed game image, so its baked-in `APP_VERSION` is the version that should be live, and checks for up to 2.5
  minutes that `http://wizwar:3000/api/health` is OK and `/api/version` reports that version for both server and
  client. If it fails, the sync shows **Failed** in Argo CD (`argocd app get wizwar-prod`, or the hook's log:
  `kubectl -n wizwar logs job/wizwar-smoke`).
- **Through the public hostname, by hand or from any machine:** `node scripts/smoke-deploy.mjs
  https://<hostname>` checks the same thing via Cloudflare, the LXC and Traefik, against the tag pinned in the prod
  overlay (or pass a tag as the second argument). Run it after each promotion.
- **Continuous:** add a Cloudflare health check (or any uptime monitor) on `https://<hostname>/api/health`.

## Roll back

1. Find the bump commit: `git log --oneline -- deploy/k8s/overlays/prod/kustomization.yaml` (messages are
   `deploy: wizwar <tag> [skip ci]`).
2. Revert it and push: `git revert <sha> && git push`. Equivalent: run the promote workflow with the previous
   tag as input. (Use a normal commit, not a force push: Argo CD follows `main`.)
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
