# Alert runbook

What each production alert means and what to do first. The rules are in
`deploy/k8s/observability/alerting/prometheusrules.yaml`; the cluster's kube-prometheus-stack Prometheus evaluates
them and its Alertmanager (`alert-manager.pdx.internal.owynrichen.com`) receives them
([../architecture/deploy-selfhosted.md#alerting](../architecture/deploy-selfhosted.md#alerting)). Every alert has
`service="wizwar"`, so a silence or route can match on that.

Useful commands (read-only):

```bash
kubectl -n wizwar get pods,events
kubectl -n wizwar logs deploy/wizwar --since=30m
kubectl -n observability port-forward svc/grafana 13000:3000   # dashboards: Wiz-War overview, real-gameplay performance
```

## WizwarDown

Prometheus can't scrape the game's `/metrics` for 3 minutes (or the target is gone). Check the pod
(`kubectl -n wizwar get pods`), its events and logs, and Argo CD (`wizwar-prod`). If a deploy caused it, roll back
([rollback.md](rollback.md)). If the pod is fine, check the `wizwar` NetworkPolicy still lets the cluster
Prometheus in and that the `prometheus-scrape` token matches the game's `PROMETHEUS_METRICS_TOKEN`.

## WizwarNotReady

The Deployment has no ready replica for 5 minutes: the readiness probe (`/api/health`) fails, or the pod can't
start (image pull, PVC attach, startup guard). `kubectl -n wizwar describe pod`; a Longhorn attach problem shows in
the events and usually comes with [LonghornVolumeDegraded](#longhornvolumedegraded).

## WizwarServerErrors

More than 5 unhandled server errors in 15 minutes (`wizwar_errors_total` by `error_type`). Find them in the logs
(`severity ERROR`) and the slow/error traces in Tempo; file a bead with the trace id.

## WizwarMatchFaults

A turn-timer, AI or other match-host callback threw (`wizwar_match_faults_total` by `wizwar_fault_kind` and
`error_type`). The match host caught it so the server stayed up (wiz-war-czh.32): it moved that match on (closing an
open creature activation or another legal move, else conceding for the stuck seat) or ended just that match
(`wizwar.match.ended` with reason `fault`). Find the `wizwar.match.error` log (it carries the match id, the phase,
whether a creature was acting, the stack and the `wizwar.match.fault` span's trace id), download the match's replay
and file a bead: every fault is an engine or host bug.

## WizwarHttp5xxRate

More than 5% of HTTP requests answer 5xx for 10 minutes. The overview dashboard's "HTTP p95 by route" shows which
route; check the logs for that route.

## WizwarEventLoopLag

The Node event loop's p99 delay is above 250 ms (warning) or any stall exceeds 1 s (`WizwarEventLoopStall`,
critical): every player's actions lag. Usually AI running inline (`AI_WORKERS=0` or the pool broke and fell back),
a huge replay, or CPU throttling. Check CPU on the node, the AI pool panel, and the traces for long spans.

## WizwarAiDecisionSlow

AI decision p95 above 5 s for 15 minutes: AI turns feel stuck. Check CPU and the AI pool panel; consider more
`AI_WORKERS` (in `deploy/k8s/base/configmap.yaml`) if the node has spare cores.

## WizwarAiPoolSaturated

Every AI worker thread is busy and decisions are queued for 10 minutes. Too many AI matches for the pool:
raise `AI_WORKERS` (the nodes have 4 cores each) or the CPU limit, then watch the queue drain.

## WizwarDisconnectSpike

More than 20 abnormal WebSocket closes (not `normal` or `going_away`) in 10 minutes. Likely the network path
(Cloudflare, the cloudflared LXC, Traefik) or a server restart. Check pod restarts, then the cloudflared LXC.

## WizwarMatchRestoreFailed

At the last start the server could not replay one or more stored matches (the `wizwar.match.restore_failed` log
names each match, its `appVersion` and `rulesVersion`, and the error). The files stay in `/data/matches/`, so
nothing is lost yet. Usually a rules change altered old action logs: roll back
([rollback.md](rollback.md)) and the old engine restores them; then fix the change (bump `RULES_VERSION`, keep the
old behaviour for old logs) before promoting again. The alert clears at the next restart with no failures.
`WizwarMatchQuarantined` (warning) means the opposite: a rollback found matches saved by a newer version and moved
them to `/data/matches/quarantine/`; move them back after rolling forward.

## WizwarBackupStale

The `wizwar-backup` CronJob is not suspended but no backup Job has completed in 36 hours (or ever, for a CronJob
older than 36 h). Check `kubectl -n wizwar get cronjob,jobs`, the last Job's logs, and the NAS share; run one now
with `kubectl -n wizwar create job --from=cronjob/wizwar-backup backup-now` ([backup-restore.md](backup-restore.md)).
While the CronJob is suspended (until `wiz-war-s4v.22`) this alert stays silent; it can fire within 36 h of
unsuspending if no backup has succeeded by then.

## WizwarBackupFailed

A Job owned by `wizwar-backup` failed after the last successful backup. `kubectl -n wizwar logs job/<job_name>`
(restic or the rclone sidecar); common causes are the NAS being down, SMB credentials, or a stale restic lock
(`restic unlock`). The alert clears once a later backup succeeds.

## WizwarPvcFilling

A PVC in `wizwar` or `observability` has less than 15% free. Grow it (Longhorn supports expansion: raise the size in
the PVC manifest), or for Prometheus/Tempo lower retention.

## WizwarPodRestarts

A container in `wizwar` or `observability` restarted more than twice in 30 minutes. `kubectl describe pod` for
OOMKilled or failed probes; the previous logs are in `kubectl logs --previous`.

## CertificateExpiringSoon

A cert-manager Certificate (any namespace) expires within 14 days, so renewal is failing. Check
`kubectl describe certificate` and the cert-manager logs (DNS-01 issues are the usual cause). Note: a cert-manager
manifest upgrade resets the controller args; re-add `--dns01-recursive-nameservers-only
--dns01-recursive-nameservers=1.1.1.1:53,8.8.8.8:53`. The public game certificate is Cloudflare's, not cert-manager's.

## CertificateNotReady

A Certificate has been not Ready for an hour. Same checks as above: `kubectl get certificaterequests,orders,challenges -A`.

## ArgoAppOutOfSync

An Argo CD Application has been OutOfSync for 30 minutes (auto-sync failing, or a manual change it can't
self-heal). `kubectl -n argocd get applications` and the app's conditions; fix through git.

## ArgoAppDegraded

An Argo CD Application is Degraded, Missing or Unknown for 15 minutes. Open the app's resource tree in Argo CD to
find the unhealthy resource.

## LonghornVolumeDegraded

A Longhorn volume has fewer healthy replicas than configured (`LonghornVolumeDegraded`, 15 minutes) or none
(`LonghornVolumeFaulted`, critical, 2 minutes; same runbook).
Check `kubectl -n longhorn-system get volumes.longhorn.io,nodes.longhorn.io` and the Longhorn UI; usually a node is
down or out of disk. Faulted: the PVC's data is at risk; see [backup-restore.md](backup-restore.md).

## WizwarPrometheusStorageFailing

Our own Prometheus (`observability/prometheus-0`) cannot write to its volume (`WizwarPrometheusStorageFailing`: WAL, compaction
or checkpoint failures, critical) or has stored nothing for 15 minutes (`WizwarPrometheusStorageNotAppending`), or the
prod game is being played but no `wizwar_client_*` samples exist for 3 hours (`WizwarClientMetricsMissing`, warning).
On 2026-12-15 the filesystem under `prometheus-0` returned EIO on every write while Longhorn showed the volume
attached and healthy (bead `wiz-war-op6w`); client metrics from about 23:46 UTC were lost.

**EIO on prometheus: restart the pod and check Longhorn.**

1. `kubectl -n observability logs prometheus-0 | tail` (look for `input/output error`).
2. `kubectl -n observability delete pod prometheus-0`: the remount fixes it; the StatefulSet recreates the pod. Confirm
   `kubectl -n observability exec prometheus-0 -- touch /prometheus/.w` succeeds.
3. Find why: `kubectl -n longhorn-system get volumes.longhorn.io,replicas.longhorn.io` and the instance-manager logs
   (`kubectl -n longhorn-system logs <instance-manager pod> | grep <pvc-id>`; `r/w timeout`, `Setting replica ... to ERR`
   mean a replica stalled and the engine re-opened). Longhorn events expire after an hour, so read logs early.
4. If only `WizwarClientMetricsMissing` fires, check the collector (`kubectl -n observability logs deploy/otel-collector`)
   and that clients are sending telemetry before blaming storage.

## WizwarClientErrorSpike

More than 10 browser error reports in 15 minutes (`wizwar_client_errors_total`, by `wizwar_client_error_kind`).
Usually a client release broke something on one browser. The `wizwar.client.error` log records hold the scrubbed
message and stack: search them in Grafana Explore (Loki, `{service_name="wizwar-server"} |= "wizwar.client.error"`)
and compare the client version on the real-gameplay dashboard. Roll back the image if it started with a deploy.

## WizwarProblemReport

Informational: a player filed a problem report in the last 15 minutes (`wizwar_problem_reports_total`, by
`wizwar_report_category`). Read it at `https://wizwar.owynrichen.com/?reports` (token: `REPORTS_TOKEN` in
`wizwar-secrets`); the report's log record (`wizwar.problem_report.received`, `wizwar.report.id`) links to its trace
and logs. File a bead if it is a bug. Resolves by itself after 15 minutes.

## WizwarPackReported

A player reported a card pack (specs/012-card-creator). Open `/?reports`, sign in with the reports token, and go to
**Card packs**: the report is in the list (category Card pack) with the code, reason and comment. Look at the cards;
**Hide** if it breaks the rules (the code stops resolving, matches and replays keep their copy), or leave it. Every
action is in the pack's audit log. `wizwar.pack.reported` log events carry the code and reason.

## WizwarPackStoreLarge

The pack store (`DATA_DIR/packs`) is over 500 MB or 20 000 active packs. Check the `wizwar.pack.published` events
for one author hash publishing in bulk (the publish limits should stop that) and the `wizwar.pack.retention` events
(the job runs at start and every 6 hours: expired packs are soft-deleted, then purged after 30 days). The moderation
screen lists packs by last use.

## SLOs

Objectives over a rolling 30 days, sized for one replica on a homelab and measured on the server (the **Wiz-War
SLOs** dashboard shows each SLI, the error budget left and the burn rate):

| SLO | SLI | Objective | Error budget |
|---|---|---|---|
| Availability | HTTP requests not answered 5xx (`http_server_request_duration_seconds_count`) | 99.5% | 0.5% (about 3.6 h of full outage a month) |
| Action latency | game actions applied, persisted and sent in under 250 ms (`wizwar_action_duration_seconds`) | 99% | 1% |
| AI decisions | AI decisions in under 2.5 s (`wizwar_ai_decision_duration_seconds`) | 99% | 1% |

The synthetic probe ([WizwarSyntheticFailing](#wizwarsyntheticfailing)) covers the public path (Cloudflare, tunnel, Traefik) that the
server-side availability SLI can't see. Alerts use multi-window burn rates (the Google SRE workbook's): **fast** when
the 1 h and 5 m bad ratios both exceed 14.4x the budget rate (2% of the month's budget in an hour, critical),
**slow** when the 6 h and 30 m ratios exceed 6x (5% in 6 hours, warning). Each also needs a floor of events (50 in
1 h, 100 in 6 h) so one bad request in a quiet hour doesn't page. The ratios are recording rules
(`wizwar:slo_*:*_ratio_rate{5m,30m,1h,6h}`) in the cluster Prometheus (3 d retention covers the longest window).

## WizwarSloBurn

`WizwarSlo{Availability,ActionLatency,AiLatency}{Fast,Slow}Burn`: an SLO is using its error budget too fast (see
[SLOs](#slos)). Open the SLOs dashboard to see which and since when. Availability: same checks as
[WizwarHttp5xxRate](#wizwarhttp5xxrate). Action latency: event-loop lag, disk (Longhorn) latency on persist, or a
large broadcast; the slowest `wizwar.match.action` traces in Tempo show which part. AI decisions: the pool is
saturated ([WizwarAiPoolSaturated](#wizwaraipoolsaturated)) or the host CPU is starved.

## WizwarSyntheticFailing

The `wizwar-synthetic` CronJob (every 5 minutes, from inside the cluster out through the public internet) has not
passed for 20 minutes. It checks `https://wizwar.owynrichen.com/api/health`, `/api/version`, `/` and a WebSocket
open/close on `/ws`, so it also catches what the in-cluster alerts can't see: Cloudflare, the cloudflared tunnel,
Traefik and DNS. `kubectl -n observability logs job/<latest wizwar-synthetic job>` prints which check failed (JSON).
If only the probe fails and `WizwarDown` is quiet, look at the tunnel LXC and Cloudflare; if the probe can't run at
all (no job pods), check the CronJob and its NetworkPolicy. The *Wiz-War SLOs* dashboard charts each check's time.

## Staging alerts

`WizwarStagingDown`, `WizwarStagingGateFailed` and `WizwarStagingArgoUnhealthy` cover the `wizwar-staging` namespace
([deploy-selfhosted.md#staging](../architecture/deploy-selfhosted.md#staging)). They are `severity: info` with
`service: wizwar-staging`, so the ntfy route never notifies; they show in Alertmanager and Grafana only, and every
production rule above excludes staging. A failed gate means promote refuses that image: read
`kubectl -n wizwar-staging logs job/wizwar-staging-gate -c smoke` and `-c gate`, fix on main (the next image redeploys
staging and reruns the gate), or promote with the override if the failure is staging's own.
