# Runbook: backups and restore (k3s)

The game's state (matches, guests, analytics) lives in the `wizwar-data` PVC (`/data`, Longhorn, RWO, 2 replicas: one on
each node, so a node loss fails over without a restore). The design is in
[../architecture/deploy-selfhosted.md](../architecture/deploy-selfhosted.md#backups).

## How the backup works

- CronJob `wizwar-backup` (`deploy/k8s/components/home/backup-cronjob.yaml`), nightly at 03:30 Pacific, on the game pod's node (`podAffinity`),
  with the PVC mounted read-only.
- A native sidecar runs `rclone serve restic NAS:backups/wizwar` on `127.0.0.1:8000`, talking SMB to the UNAS
  (`192.168.1.245`, share `backups`, folder `wizwar`) entirely in user space. The `restic` container backs up
  `/data` into that repository. Nothing in the pod is privileged, so it passes the namespace's `restricted` Pod
  Security level and needs no CSI driver or kernel CIFS mount.
- Retention: `restic forget --keep-daily 14 --keep-weekly 8 --keep-monthly 6 --prune` after every backup;
  `restic check` on Sundays.
- Credentials (SOPS, `deploy/k8s/overlays/prod/secret.enc.yaml`): `wizwar-backup` holds `RESTIC_PASSWORD` (the
  repository's encryption key: **keep a copy in the password manager**, without it the backups are unreadable);
  `wizwar-nas` holds `RCLONE_CONFIG_NAS_USER` and `RCLONE_CONFIG_NAS_PASS` (the output of `rclone obscure
  '<password>'`).
- NetworkPolicy `wizwar-backup` allows only DNS and TCP 445 to the NAS. To change the NAS address, share or folder,
  edit `RCLONE_CONFIG_NAS_HOST` and the `serve restic` path in all three manifests (the CronJob and both Jobs in
  `deploy/k8s/ops/`) and the NetworkPolicy's `ipBlock`.

## Everyday commands

```sh
# run a backup now (e.g. before a risky upgrade)
kubectl -n wizwar create job --from=cronjob/wizwar-backup backup-now-$(date +%s)
kubectl -n wizwar logs -f job/<name> -c restic

# last runs
kubectl -n wizwar get jobs -l app.kubernetes.io/name=wizwar-backup
```

From a workstation (with `restic` and `rclone`, the same credentials): `rclone serve restic NAS:backups/wizwar
--addr 127.0.0.1:8000` in one shell, then `RESTIC_REPOSITORY=rest:http://127.0.0.1:8000/ restic snapshots`.

## Test the backups

Do this once before the cutover, then monthly (or after any change to the backup manifests). It never touches the
live volume.

1. Make sure at least one backup exists (run one now, above, and wait for it to complete).
2. `kubectl -n wizwar delete job wizwar-restore-test --ignore-not-found`
3. `kubectl apply -f deploy/k8s/ops/restore-test-job.yaml`
4. `kubectl -n wizwar logs -f job/wizwar-restore-test -c restic`: it checks 10 % of the repository's data
   (`restic check --read-data-subset=10%`), restores the latest snapshot into scratch space with `--verify`, and
   prints the file count and the top of the tree.
5. Pass: the Job completes, the file count is close to `kubectl -n wizwar exec deploy/wizwar -- find /data -type f |
   wc -l`, and the matches and guests directories are present. Record the date in the cutover bead or the next
   review.

## Restore onto the live volume

Use after data loss or corruption. The game is down for the duration.

1. Pause Argo CD's self-heal so it doesn't scale the game back up:
   `argocd app set wizwar-prod --sync-policy none` (or disable auto-sync in the UI).
2. Optional safety copy of what's there now: run a backup (above).
3. `kubectl -n wizwar scale deployment wizwar --replicas=0` and wait for the pod to go.
4. Choose a snapshot: by default the latest. For an older one, list them
   (`restic snapshots` from a workstation, or the restore Job's log) and add
   `env: [{ name: SNAPSHOT, value: <id> }]` to the restic container in a local copy of the Job.
5. `kubectl -n wizwar delete job wizwar-restore --ignore-not-found`, then
   `kubectl apply -f deploy/k8s/ops/restore-job.yaml` and follow `kubectl -n wizwar logs -f job/wizwar-restore -c restic`.
   It restores with `--delete` (files not in the snapshot are removed) and `--verify`.
6. `kubectl -n wizwar scale deployment wizwar --replicas=1`, then re-enable auto-sync:
   `argocd app set wizwar-prod --sync-policy automated --auto-prune --self-heal`.
7. Check: `kubectl -n wizwar rollout status deploy/wizwar`, `curl https://<hostname>/api/version`, and that an old
   match still opens from the lobby.

### If a node is lost

Nothing to restore: Longhorn has a replica on the other node. Once Kubernetes marks the node NotReady and evicts the
pod (about 5 minutes), the Recreate Deployment's new pod starts on the surviving node and the volume attaches there.
Check with `kubectl -n wizwar get pods -o wide` and `kubectl -n longhorn-system get volumes.longhorn.io`; the volume
shows `degraded` until the lost node returns and its replica rebuilds.

### If the volume itself is lost (both replicas, or deleted)

1. Pause auto-sync (step 1 above) and `kubectl -n wizwar scale deployment wizwar --replicas=0`.
2. Delete the old claim if it still exists: `kubectl -n wizwar delete pvc wizwar-data` (the PVC is protected from
   Argo CD prune, so this is the only way).
3. Re-create it empty: `kubectl apply -f <(kustomize build deploy/k8s/base | yq 'select(.kind == "PersistentVolumeClaim")')`,
   or re-enable sync briefly and let Argo CD create it, then pause again and scale to 0.
4. Run the restore Job (step 5 above). Then scale to 1, re-enable auto-sync and check as above.

RPO is the backup interval (up to a day); a match in progress at the failure goes back to its last nightly state.
