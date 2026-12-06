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

A Longhorn volume has fewer healthy replicas than configured (degraded, 15 minutes) or none (faulted, critical).
Check `kubectl -n longhorn-system get volumes.longhorn.io,nodes.longhorn.io` and the Longhorn UI; usually a node is
down or out of disk. Faulted: the PVC's data is at risk; see [backup-restore.md](backup-restore.md).
