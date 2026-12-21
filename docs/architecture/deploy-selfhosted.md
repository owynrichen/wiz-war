# Self-hosted deployment: k3s (Argo CD) or Proxmox LXC

Last reviewed: 2026-12-21

The plan and decision record for running Wiz-War at home (bead `wiz-war-s4v.10`). Nothing here is deployed yet; the
implementation beads are listed at the end. Today's deploy is the single-VM Docker Compose stack in
`deploy/docker-compose.yml` (game server + Caddy, optional `otel` profile) described in [../deploy.md](../deploy.md)
and [overview.md](overview.md).

## Owyn's environment (inputs)

| Input | Value |
|---|---|
| k3s | v1.31.5, 2 amd64 nodes, Traefik ingress, Longhorn v1.9.2 (the only default storage class, 2 replicas), Argo CD v3.2.12 for GitOps (see [Cluster platform](#cluster-platform-versions-and-node-fixes)) |
| Proxmox | VE 8.4.14; LXCs do not run Docker |
| Exposure | Cloudflare Tunnel, no open ports: a separate Proxmox LXC runs `cloudflared` for the whole cluster (Zero Trust/WARP also in use, see [remote-access.md](remote-access.md)) |
| Images | GHCR, pushed from CI |
| Observability | OTel collector, Tempo, Prometheus, Grafana in the cluster ([observability.md](observability.md)) |
| Backups | UNAS NAS at 192.168.1.245, SMB (NFS availability unknown) |

## Comparison

| Criterion | k3s + Argo CD | Proxmox LXC (native Node + systemd) |
|---|---|---|
| Effort to first deploy | Medium: Kustomize base/overlay, Argo CD app, a Traefik Ingress, secrets tooling. All declarative and reviewable in git. | Low-medium: install Node 26, clone or unpack a build, a systemd unit, a route in the existing cloudflared LXC. But the image CI already builds is not used; the LXC needs its own build/artifact path. |
| Ops burden | Low once running: Argo CD reconciles drift, restarts, probes, logs via `kubectl`. | Medium: OS and Node patching by hand inside the LXC, a second artifact pipeline, update script per release. |
| Upgrades | CI bumps the image tag in git, Argo CD syncs. Recreate restart takes seconds. | `update.sh` pulls a tarball/repo, `npm ci`, builds, restarts the unit. Builds on the box or ships a release artifact. |
| Rollback | Revert the tag commit (or Argo CD history rollback); the previous image is immutable in GHCR. | Keep the previous release directory and flip a symlink, or restore a vzdump snapshot. Workable but bespoke. |
| Observability | Same cluster as the collector/Tempo/Prometheus/Grafana: in-cluster DNS for OTLP, a direct `/metrics` scrape, NetworkPolicy-scoped. | Must reach the cluster's collector across the LAN: expose OTLP and the scrape path via a NodePort/LB, more moving parts and an extra open port on the LAN. |
| Backups | A restic CronJob backs `DATA_DIR` up to the NAS; restore is a documented Job. Longhorn snapshots optional on top. | vzdump of the whole LXC to the NAS (Proxmox-native, easy) plus a `DATA_DIR` copy. Slightly simpler. |
| Security | Non-root, read-only rootfs, dropped capabilities, seccomp, NetworkPolicy, secrets encrypted in git. SBOM attached in CI; Trivy scans the image and SBOM, failing on fixable criticals ([ci.md](ci.md#image-scan)). | Unprivileged LXC + systemd sandboxing (`ProtectSystem`, `NoNewPrivileges`, `DynamicUser`) gets close, but secrets live in an env file on the box and there is no network policy by default. |
| Availability | One replica (single-writer JSON store). Longhorn keeps a replica on each node, so on a node loss the pod restarts on the other node and re-attaches the volume (seconds to a few minutes of downtime, no data loss). | One LXC on one host: same single-host limit. Proxmox HA needs shared storage he doesn't use for this. |
| Fit with what he runs | Strong: Argo CD, Traefik, observability all already in the cluster; images already in GHCR. | Weak: a new pattern (no Docker in his LXCs means a native Node install nobody else uses). |

### Recommendation: k3s with Argo CD

The observability stack, GitOps tooling and the image registry are all already wired to the cluster, and the CI
already produces a container image that is smoke-tested as non-root. Running the same image on k3s reuses all of
that; the LXC path would need a second build artifact, manual patching, and LAN exposure of the collector. The two
paths have the same availability ceiling (one writer, one host's disk), so the LXC's only real advantage, vzdump
backups, is matched by a small backup CronJob. The LXC design is kept below for reference only.

## Recommended design (k3s)

### Topology

```mermaid
flowchart LR
  subgraph internet["Internet"]
    browser["Browser"]
    cf["Cloudflare edge<br/>TLS, WAF, DNS"]
  end
  subgraph cluster["k3s cluster (2 amd64 nodes)"]
    subgraph ns["namespace wizwar"]
      svc["Service wizwar:3000"]
      pod["wizwar Deployment<br/>1 replica, Recreate"]
      pvc[("PVC wizwar-data<br/>longhorn, RWO, 2 replicas")]
      backup["CronJob<br/>wizwar-backup"]
    end
    subgraph obs["namespace observability"]
      otel["OTel collector"]
      tempo["Tempo"]
      prom["Prometheus"]
      graf["Grafana"]
    end
    subgraph ks["namespace kube-system"]
      traefik["Traefik<br/>ServiceLB :80/:443 on both nodes"]
    end
    argo["Argo CD"]
  end
  cfd["cloudflared LXC<br/>Proxmox, cluster-wide"]
  nas[("UNAS NAS<br/>192.168.1.245 SMB")]
  ghcr["GHCR images"]
  git["GitHub repo<br/>deploy/k8s"]
  browser --> cf
  cf -->|"outbound tunnel"| cfd
  cfd -->|"http node IP:80, Host header"| traefik
  traefik -->|"Ingress wizwar"| svc
  svc --> pod --> pvc
  pod -->|"OTLP http 4318"| otel
  otel --> tempo
  otel --> prom
  prom -->|"scrape /metrics + token"| pod
  graf --> prom
  graf --> tempo
  backup -->|"reads PVC"| pvc
  backup --> nas
  argo -->|"watches"| git
  argo -->|"applies"| ns
  pod -.->|"image pull"| ghcr
```

### Request path

```mermaid
sequenceDiagram
  participant B as Browser
  participant CF as Cloudflare edge
  participant T as cloudflared LXC
  participant R as Traefik (node IP:80)
  participant S as Service wizwar
  participant P as wizwar pod
  participant V as PVC /data
  B->>CF: HTTPS GET / and WSS /ws (TLS ends here)
  CF->>T: over the outbound tunnel (QUIC or HTTP2)
  T->>R: plain HTTP on the LAN, Host set to the public hostname
  R->>S: Ingress match, WebSocket upgrade passed through
  S->>P: port 3000
  P->>V: read/write matches, guests, analytics
  P-->>B: HTML, assets, WebSocket frames (same path back)
```

### Image

- **Built (wiz-war-s4v.11):** the CI job `image` ([ci.md](ci.md#jobs)) runs on pushes to `main` and on `v*` tags,
  only after `build`, `test`, `coverage`, `docker` and every `e2e` shard pass (never on pull requests, nightly or
  manual runs, nor docs-only pushes). It logs in to GHCR with the built-in `GITHUB_TOKEN` (`packages: write`, no PAT)
  and pushes `ghcr.io/owynrichen/wiz-war` with tags `:<sha>` (7-character short sha), the `scripts/version.mjs`
  version (`:0.1.0-57.31b346b`: `+` is not legal in a Docker tag, so it becomes `-`), `:main` (moving) on `main`, and
  `:latest` on `v*` tags. The deploy pins a version tag, never `:main` or `:latest`.
- linux/amd64 only (both nodes are amd64). Provenance and SBOM attestations (`provenance: true`, `sbom: true`), layers
  from the GHA cache the `docker` job fills, and OCI labels: `source`, `revision`, `version`, `licenses=NOASSERTION`
  and a vendor note that the card and board art is not licensed for redistribution
  ([../release/licensing-review.md](../release/licensing-review.md)). Signing (cosign) is optional.
- **The package is private** (GHCR's default for a new package). Either:
  - make it public: GitHub → profile → Packages → `wiz-war` → Package settings → Change visibility → Public (only if
    the licensing review allows shipping the bundled art publicly); or
  - keep it private and give the cluster pull access: create a classic PAT with only `read:packages` (or a
    fine-grained token with package read), then
    `kubectl -n wizwar create secret docker-registry ghcr-pull --docker-server=ghcr.io --docker-username=owynrichen --docker-password=<token>`
    (in git as a SOPS-encrypted Secret of type `kubernetes.io/dockerconfigjson`), and set
    `imagePullSecrets: [{ name: ghcr-pull }]` on the Deployment (or the namespace's default ServiceAccount). Argo CD
    needs no registry access while CI commits the tags.
- List published versions: `gh api /user/packages/container/wiz-war/versions --jq '.[].metadata.container.tags'`.
- Deploy manifests reference the image by tag plus digest once Image Updater writes it.

### GitOps layout

**Built (wiz-war-s4v.13):** `deploy/k8s/base` (namespace with the `restricted` Pod Security level, ConfigMap
`wizwar-env`, PVC `wizwar-data`, Deployment, Service, Ingress; generic, with no storage class, ingress class, telemetry or backups) and
`deploy/k8s/overlays/prod` (image tag via the `images:` stanza, the hostname in `ALLOWED_ORIGINS`). The home
cluster's specifics (Longhorn, Traefik annotations, Prometheus and OTLP on, GitHub issues on, the NetworkPolicies and
the backup CronJob) live in the shared Kustomize Component `deploy/k8s/components/home`, which prod and staging both
list under `components:`. `deploy/k8s/examples/generic` is a minimal overlay with `example.com`, the default storage
class and no extras, for anyone else (docs/self-hosting.md). Moving a setting between base and component must leave
the prod and staging renders unchanged: diff `kustomize build` before and after.

Kustomize, not Helm: there is one app and one environment, Argo CD renders Kustomize natively, and a chart's
templating would add indirection with nothing to parameterize.

```
deploy/k8s/
  base/                 generic: kustomization.yaml, namespace, deployment, service, pvc, configmap (non-secret
                        env), ingress
  components/home/      Owyn's cluster: Longhorn, Traefik, Prometheus/OTLP/GitHub issues env, NetworkPolicies,
                        backup cronjob
  examples/generic/     minimal overlay for other clusters (host example.com, default storage class)
  overlays/prod/        kustomization.yaml (images: tag, hostname), secret.example.yaml, secret.enc.yaml (KSOPS)
  observability/        collector, tempo, prometheus, grafana (or a kube-prometheus-stack values file)
  argocd/               AppProject, Applications wizwar-prod and wizwar-observability, root.yaml (app-of-apps),
                        setup/ (one-time KSOPS patches for Argo CD)
  traefik/              optional HelmChartConfig (WebSocket timeouts), applied by hand
```

**Image updates: CI commits the tag.** After the `image` job pushes, a promotion job runs
`kustomize edit set image` in `deploy/k8s/overlays/prod` and commits `deploy: wizwar <version>` to `main` (with
`[skip ci]`-style path filtering so the bump doesn't re-run the full pipeline). Chosen over Argo CD Image Updater:
no extra controller with GHCR credentials in the cluster, every deployed version is a git commit (audit and
rollback = revert), and it works the same way for tags. Promotion policy: `main` bumps are **manual** (a
`workflow_dispatch` "promote" input or merging a bump PR) until the smoke test has proven itself, then auto on `v*`
tags.

### Workloads

**Game server: Deployment, `replicas: 1`, `strategy: Recreate`.** The JSON store is single-writer
([replay-persistence.md](replay-persistence.md)); Recreate guarantees the old pod is gone before the new one opens
the volume. A StatefulSet adds nothing for one replica with one PVC.

- **Volume:** PVC `wizwar-data`, `storageClassName: longhorn`, RWO, 5 Gi, mounted at `/data` (`DATA_DIR`). The
  longhorn StorageClass keeps 2 replicas, one on each node, written synchronously.
- **Failover is automatic:** the game has no node pinning. If its node drains or dies, the Recreate Deployment's
  new pod is scheduled on the other node and Longhorn attaches the volume there from the local replica. A planned
  move (drain) takes a few seconds plus the attach (a cordon-and-delete test took 16 s); an unplanned node loss
  waits for Kubernetes to declare the node NotReady and evict the pod (about 5 minutes by default) before the same
  re-attach. Still RWO and one writer: Longhorn block storage is attached to one node at a time, so the
  single-writer store is safe (unlike NFS). The backup CronJob and restore drill use a required `podAffinity` to
  the game pod, because they mount the same RWO volume and must share its node.
- **Resources:** requests `cpu: 250m, memory: 384Mi`; limits `cpu: 2, memory: 1Gi` (AI search is CPU-bound and
  bursty; a CPU limit above the request lets it burst without starving the node). Tune from the Prometheus dashboard.
- **Probes:** `startupProbe` `GET /api/health` (period 2 s, failureThreshold 30), `readinessProbe` and
  `livenessProbe` `GET /api/health` (period 10 s, liveness failureThreshold 3). `/api/version` is for the smoke test.
- **securityContext:** pod `runAsNonRoot: true`, `runAsUser/Group: 1000` (`node`), `fsGroup: 1000`,
  `seccompProfile: RuntimeDefault`; container `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`,
  `capabilities.drop: [ALL]`. Writable mounts: the PVC at `/data` and an `emptyDir` at `/tmp` (tsx and Node write
  their caches there). `automountServiceAccountToken: false`.
- **NetworkPolicy:** default-deny in `wizwar`; ingress to the game on 3000 only from Traefik (namespace
  `kube-system`, pods `app.kubernetes.io/name: traefik`) and from Prometheus (namespace `observability`); egress
  from the game only to kube-dns, the collector on 4318, and public HTTPS (443 to any non-private address, for
  the GitHub issues API used by problem reports; NetworkPolicy can't match hostnames). k3s ships a NetworkPolicy controller, so these are
  enforced.

### Cluster platform: versions and node fixes

Recorded 2026-12-05 (bead `wiz-war-s4v.20` prep):

- **Argo CD v3.2.12**, plain non-HA `install.yaml`, upgraded from v2.0.2 one minor at a time with
  `kubectl apply -n argocd --server-side --force-conflicts -f .../vX.Y.Z/manifests/install.yaml`. 3.2 is the newest
  minor tested on Kubernetes 1.31; 3.3+ needs a k3s upgrade first. The UI is behind a Traefik IngressRoute with plain
  HTTP to the server, so `server.insecure: "true"` is set in `argocd-cmd-params-cm`: set it with `kubectl patch`,
  not `kubectl apply`, or the next server-side apply of `install.yaml` drops it. The KSOPS patches in
  `deploy/k8s/argocd/setup/` are applied with `kubectl patch` for the same reason; re-check them after an upgrade.
- **Longhorn v1.9.2**, plain `longhorn.yaml`, upgraded from v1.4.0 one minor at a time (1.4.4, 1.5.5, 1.6.4, 1.7.3,
  1.8.2, 1.9.2) with automatic engine upgrades on. `default-replica-count` is 2 and the longhorn StorageClass uses
  `numberOfReplicas: "2"`. The StorageClass is rebuilt by the Longhorn manager from the `longhorn-storageclass`
  ConfigMap, and **re-applying `longhorn.yaml` resets that ConfigMap to 3 replicas**: after any Longhorn upgrade,
  edit `numberOfReplicas` back to "2" in that ConfigMap (existing volumes keep their own count). Before 1.10, the
  `v1beta1` Longhorn resources must be migrated to `v1beta2` (see the 1.10 upgrade notes).
- **multipathd on both nodes** blacklists Longhorn's iSCSI devices (vendor `IET`, product `VIRTUAL-DISK`) in
  `/etc/multipath.conf`; without it, multipathd claims the device and the mount fails with "already mounted or mount
  point busy" when a volume attaches on a new node. Any new node needs the same blacklist.
- **Only one default StorageClass:** k3s's local-storage addon is disabled (`disable: [local-storage]` in
  `/etc/rancher/k3s/config.yaml` on the server), so the `local-path` class and its default annotation don't return
  on restart.
- **Verified:** a 2-replica test volume written on one node was read on the other, and a cordon plus pod delete
  moved a Recreate Deployment's pod and its volume to the other node in 16 s.
- **cert-manager v1.19.6**, plain static `cert-manager.yaml` (not Helm), upgraded from v1.11.0 one minor at a time
  with `kubectl apply --server-side --force-conflicts -f .../vX.Y.Z/cert-manager.yaml`. 1.19 is the newest minor
  supporting Kubernetes 1.31; 1.20+ needs a k3s upgrade first. ClusterIssuer `letsencrypt-prod` uses ACME DNS-01 via
  Cloudflare (`cnameStrategy: Follow`) with the account-owned API token in `cert-manager/cloudflare-api-token`
  (key `token`, Zone:DNS:Edit + Zone:Zone:Read on owynrichen.com). Account tokens fail `/user/tokens/verify` (code
  1000) by design; verify with `/accounts/<id>/tokens/verify`. The controller has
  `--dns01-recursive-nameservers-only --dns01-recursive-nameservers=1.1.1.1:53,8.8.8.8:53` added with
  `kubectl patch`, so re-add them after every upgrade (the apply resets the args). All `*.pdx.internal` certificates,
  including `argocd/argocd-tls` (now a Certificate, previously a hand-made secret), renew automatically; they had
  all expired in mid-2025 because the old Cloudflare token was revoked. After a long outage, Certificates sit in
  failed-issuance backoff: `cmctl renew` forces a retry. Alert on
  `certmanager_certificate_expiration_timestamp_seconds - time() < 14*86400` (bead `wiz-war-s4v.21.2`).

### Ingress: Traefik, fed by the cluster-wide cloudflared LXC

No cloudflared runs in k3s and there is no tunnel token to manage: Owyn's separate Proxmox LXC already runs
`cloudflared` for the whole cluster.

- **Traefik Ingress** `wizwar` in the `wizwar` namespace: host `<public hostname>`, path `/`, backend Service
  `wizwar:3000`, `ingressClassName: traefik`, web entrypoint (port 80) only; no certificate (TLS ends at
  Cloudflare). Traefik proxies the WebSocket upgrade on `/ws` natively and streams responses (no buffering
  middleware on this route).
- **How the LXC reaches it:** k3s ServiceLB (klipper-lb) publishes Traefik's LoadBalancer Service on ports 80 and
  443 of **both** nodes' IPs. Owyn's cloudflared routes the public hostname to `http://<k3s node IP>:80` (plain HTTP
  inside the LAN) with `originRequest.httpHostHeader: <public hostname>`, so the host-matched Ingress picks it up
  (if he prefers not to set the header, make the Ingress a catch-all with no `host`, at the cost of it matching any
  Host Traefik receives on port 80).
- **Which IP to give him:** either node's IP works: ServiceLB listens on both, and Traefik routes to the game pod
  wherever it runs (on either node; it moves on failover). Recommend a
  **stable address**: a DHCP reservation (or static IP) for one node; better still a kube-vip VIP or a LAN DNS
  name resolving to both nodes. Fallback: if the chosen node is down, edit the LXC route to the other node's IP
  (cloudflared's ingress rules take one origin per rule, so there is no automatic failover without a VIP or DNS).
- **Client IP:** `TRUST_PROXY=1` (Traefik and cloudflared both append `X-Forwarded-For`). Cloudflare also sets
  `Cf-Connecting-Ip`, which is the real client regardless of hop count; the server (`clientIp` in
  `packages/server/src/server.ts`, wiz-war-s4v.13) prefers it when `TRUST_PROXY` is set, falling back to `X-Forwarded-For`. Since wiz-war-dct1 it believes the header only when the request came through cloudflared (`TRUSTED_PROXY_CIDRS` contains the connecting hop, or `X-Wizwar-Edge` equals `CF_EDGE_SECRET`); the staging LAN ingress strips it with a Traefik Middleware (`overlays/staging/strip-cf-ip.yaml`), and startup warns while neither is configured ([self-hosting.md](../self-hosting.md#client-address-behind-cloudflare)). Per-IP limits
  (`CONNECTIONS_PER_IP`, `AI_MATCHES_PER_IP`) depend on this.
- **Built (wiz-war-s4v.15):** `deploy/k8s/base/ingress.yaml` (host patched in `overlays/prod`, placeholder
  `wizwar.example.com`; annotation `traefik.ingress.kubernetes.io/router.entrypoints: web`) and the optional
  cluster-wide `deploy/k8s/traefik/helmchartconfig.yaml` (`readTimeout`/`writeTimeout` 0 s, `idleTimeout` 600 s
  on the `web` entrypoint), applied by hand with `kubectl apply -k deploy/k8s/traefik` only if his Traefik's
  timeouts are at or under ~100 s, and merged with any `HelmChartConfig` he already has. The LAN is the only
  path to port 80, so no read timeout there is acceptable.
- **The LXC route** (in the cloudflared LXC's `config.yml`, or the tunnel's Public Hostname in the Zero Trust
  dashboard for a remotely managed tunnel), above the catch-all `http_status:404` rule:

  ```yaml
  ingress:
    - hostname: wizwar.example.com
      service: http://192.168.1.50:80 # a k3s node's stable IP (DHCP reservation), either node works
      originRequest:
        httpHostHeader: wizwar.example.com
  ```

  Check from the LXC first: `curl -H 'Host: wizwar.example.com' http://192.168.1.50/api/health`.
- **Caddy is dropped** in k8s.
- **WebSockets and timeouts:** Cloudflare closes idle connections after ~100 s; the server pings every 30 s
  (`heartbeatMs` in `packages/server/src/server.ts`), and it must stay under ~100 s. Traefik's entrypoint
  `respondingTimeouts.readTimeout`/`idleTimeout` (k3s defaults: 60 s read, 180 s idle) must stay above the heartbeat;
  set them explicitly in a `HelmChartConfig` for Traefik if his are lower. On the cloudflared side keep the
  defaults (`connectTimeout` 30 s, `keepAliveTimeout` 90 s) and `noTLSVerify` off (plain HTTP origin). Clients
  already reconnect and restore ([sequences.md](sequences.md#reconnect-and-restore)).
- Cloudflare Access is not used for the public game. It is the right tool for Grafana if he wants it reachable
  off-LAN (otherwise reach Grafana over WARP, as for the art PC).
- Set `ALLOWED_ORIGINS=https://<public hostname>`.

### Config and secrets

Non-secret values live in a ConfigMap in the overlay; secrets in a Secret.

| Variable | Where | Prod value / note |
|---|---|---|
| `PORT`, `DATA_DIR`, `NODE_ENV` | image defaults | 3000, `/data`, `production` |
| `TRUST_PROXY` | ConfigMap | `1` |
| `TRUSTED_PROXY_CIDRS`, `CF_EDGE_SECRET` | ConfigMap, Secret | unset: set the cloudflared host's address (wiz-war-dct1) |
| `ALLOWED_ORIGINS` | ConfigMap | `https://<hostname>` |
| `RETENTION_DAYS`, `PERSIST` | ConfigMap | 30, default (on) |
| `AI_DELAY` | ConfigMap | 600 |
| `AI_WORKERS` | not set | one per spare core, at most 4 (`os.availableParallelism()`, which ignores CPU quotas: set it on small pods) |
| `AI_MATCHES_PER_GUEST`, `AI_MATCHES_PER_IP`, `MATCH_CREATES_PER_MINUTE`, `NEW_GUESTS_PER_MINUTE`, `CONNECTIONS_PER_IP` | ConfigMap | code defaults; listed so they can be tuned ([auth.md](auth.md)) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | ConfigMap | `http://otel-collector.observability.svc:4318` |
| `OTEL_SERVICE_NAME`, `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`, `OTEL_METRIC_EXPORT_INTERVAL` | ConfigMap | `wizwar-server`, `parentbased_traceidratio`, `0.25`, default |
| `OTEL_METRICS_EXPORTER` | ConfigMap | `none`: Prometheus scrapes `/metrics`, so the server's metrics don't also go over OTLP (no double counting); traces, logs and relayed browser telemetry still do |
| `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_{TRACES,METRICS,LOGS}_ENDPOINT` | unset | only for a hosted backend |
| `PROMETHEUS_METRICS` | ConfigMap | `1` |
| `PROMETHEUS_METRICS_TOKEN` | Secret | random 32 bytes; also given to Prometheus' scrape config |
| `CLIENT_TELEMETRY` | ConfigMap | default (on) |
| `ANALYTICS`, `ANALYTICS_RETENTION_DAYS` | ConfigMap | default (on), default |
| `ANALYTICS_ID_SECRET`, `ANALYTICS_TOKEN` | Secret | random 32 bytes each |
| `GRAFANA_ADMIN_PASSWORD` | Secret (observability ns) | random |
| `E2E_SCENARIO` | **never set** | threat T6; refused by the startup guard |
| `WIZWAR_ENV` | unset | `production` turns on the startup guards without `NODE_ENV` (e.g. a native Node install) |

**Secrets tooling: SOPS with age**, decrypted by Argo CD through the KSOPS Kustomize plugin. Chosen over Sealed
Secrets because the encrypted files are readable diffs in git (keys visible, values encrypted), they can be
decrypted off-cluster with the same age key (disaster recovery doesn't depend on a controller's private key
surviving the cluster), and the same key can encrypt the NAS and restic credentials. The cost is a
one-time repo-server patch in Argo CD; Sealed Secrets would be simpler to install but ties every secret to the
cluster's controller key. A `.sops.yaml` at the repo root scopes encryption to `deploy/k8s/**/secret.enc.yaml` and
`data`/`stringData` only.

#### Secrets workflow (built, wiz-war-s4v.14)

- **Files.** `.sops.yaml` (repo root) encrypts `data`/`stringData` of `deploy/k8s/**/secret.{example,enc}.yaml` for
  one age recipient (a placeholder until Owyn puts his public key in). Each target has a plaintext
  `secret.example.yaml` with `REPLACE_WITH_...` placeholders only (a test fails on anything else), and a KSOPS
  generator `secret-generator.yaml` that reads the encrypted `secret.enc.yaml`. In `overlays/prod`: Secrets
  `wizwar-secrets` (`ANALYTICS_ID_SECRET`, `ANALYTICS_TOKEN`, `PROMETHEUS_METRICS_TOKEN`), `wizwar-backup`
  (`RESTIC_PASSWORD`) and `wizwar-nas` (`RCLONE_CONFIG_NAS_USER`, and `RCLONE_CONFIG_NAS_PASS` from `rclone obscure`); in `observability`: `grafana-admin`
  (`GRAFANA_ADMIN_PASSWORD`) and `prometheus-scrape` (the same `PROMETHEUS_METRICS_TOKEN`). A committed
  `secret.enc.yaml` must contain a `sops:` block and `ENC[` values (`packages/server/test/k8sValidate.test.ts`).
  Decrypted copies (`*.dec.yaml`, `secret.yaml`) are git-ignored.
- **Generate the key (once).** `age-keygen -o ~/.config/sops/age/keys.txt`; the `# public key: age1...` line goes
  into `.sops.yaml`. Store the private key in the password manager: it decrypts every secret and the restic password
  inside them, so losing it means re-creating all secrets (and losing access to the backups).
- **Encrypt.** Copy `secret.example.yaml` outside the repo, fill in values (`openssl rand -hex 32` per token,
  `rclone obscure '<password>'` for the NAS password), then (same for `observability`):

  ```sh
  cd deploy/k8s/overlays/prod
  sops -e --filename-override secret.enc.yaml /path/to/filled.yaml > secret.enc.yaml
  sops secret.enc.yaml           # edit later
  sops updatekeys secret.enc.yaml # after changing recipients in .sops.yaml
  ```
- **Install in Argo CD (once).** `kubectl -n argocd create secret generic sops-age
  --from-file=keys.txt=$HOME/.config/sops/age/keys.txt`, then apply the two patches in `deploy/k8s/argocd/setup/`:
  `repo-server-ksops.patch.yaml` (an init container copies `ksops` and `kustomize` from `viaductoss/ksops`, mounts
  the key, sets `SOPS_AGE_KEY_FILE`) and `argocd-cm-kustomize.patch.yaml` (`kustomize.buildOptions:
  --enable-alpha-plugins --enable-exec`). With a Helm-installed Argo CD, set the same in `repoServer.*` and
  `configs.cm` values.
- **Local render with secrets:** `kustomize build --enable-alpha-plugins --enable-exec deploy/k8s/overlays/prod`
  with `ksops` on `PATH` and the key in `~/.config/sops/age/keys.txt`.

### Production startup guards

Built in wiz-war-s4v.12 (`packages/server/src/startupGuards.ts`, run first in `main.ts`). When `NODE_ENV=production`
(the image's default) or `WIZWAR_ENV=production`, the server logs `ERROR production config: ...` lines (English, for
operators) and exits with code 1 if:

- `E2E_SCENARIO` is set (threat T6);
- analytics is on (`PERSIST` and `ANALYTICS` not `0`) and `ANALYTICS_ID_SECRET` is missing (no silent fallback to a
  generated `DATA_DIR/analytics-id.secret`);
- `PROMETHEUS_METRICS=1` and `PROMETHEUS_METRICS_TOKEN` is missing;
- `ANALYTICS_TOKEN` (which is what enables `GET /api/analytics`) or `PROMETHEUS_METRICS_TOKEN` is set but shorter than
  16 characters;
- an abuse-limit override (`NEW_GUESTS_PER_MINUTE`, `CONNECTIONS_PER_IP`, `MATCH_CREATES_PER_MINUTE`,
  `AI_MATCHES_PER_GUEST`, `AI_MATCHES_PER_IP`) is not a positive number.

It logs `WARN production config: ...` and starts anyway for: a limit override above the code default (test-server
limits), `AI_DELAY` under 100 ms, the browser telemetry relay on with no `OTEL_EXPORTER_OTLP_*ENDPOINT` (batches are
accepted and dropped), `TRUST_PROXY` not `1`, and `PERSIST=0`. A crash-looping pod is visible; a silently fixed seed
is not. Tests: `packages/server/test/startupGuards.test.ts`; the CI `docker` job checks the image refuses
`E2E_SCENARIO`. Outside production (dev, tests, `tools/e2e-all.mjs`) nothing is checked.

### Observability in the cluster

**Built (wiz-war-s4v.17):** `deploy/k8s/observability/` (Argo CD Application `wizwar-observability`, namespace
`observability`, `restricted` Pod Security, default-deny NetworkPolicies with the flows below). Lightweight
manifests, not kube-prometheus-stack: the existing configs in
`deploy/otel-collector.yaml` and `deploy/observability/` port directly to ConfigMaps, and the full stack's
operator, Alertmanager, node-exporter and kube-state-metrics are more than a 2-node homelab needs for one app. If he
already runs kube-prometheus-stack, reuse it instead: add a `ServiceMonitor` for the game and the dashboard
ConfigMap with the `grafana_dashboard` label.

| Component | Workload | Storage (longhorn, 2 replicas) | Retention | Resources (request) |
|---|---|---|---|---|
| OTel collector | Deployment x1 | none | n/a | 50m / 128Mi |
| Tempo | StatefulSet x1 | 5 Gi | 72 h (`compactor.block_retention`) | 100m / 256Mi |
| Loki 3.3 | StatefulSet x1 | 5 Gi | 14 d (`limits_config.retention_period`, compactor) | 50m / 192Mi |
| Prometheus | StatefulSet x1 | 10 Gi | 30 d / 8 GB (`--storage.tsdb.retention.*`), `--web.enable-otlp-receiver` | 100m / 512Mi |
| Grafana | Deployment x1 | 1 Gi | n/a | 50m / 128Mi |

- **Flows:** the game sends traces, logs and relayed browser telemetry to `otel-collector:4318`; the collector
  exports traces to Tempo (gRPC 4317), logs to Loki (`/otlp` on 3100,
  [observability.md](observability.md#log-store)) and metrics (browser only, since the game sets `OTEL_METRICS_EXPORTER=none`) to
  Prometheus' OTLP receiver; Prometheus scrapes `wizwar.wizwar.svc:3000/metrics` with
  `authorization.credentials_file` from the `prometheus-scrape` Secret (the same `PROMETHEUS_METRICS_TOKEN` as the
  game's). Images match the compose stack (collector 0.115.1, Tempo 2.6.1, Prometheus v3.1.0, Grafana 11.4.0).
- **Grafana** is at `https://wizwar-grafana.pdx.internal.owynrichen.com` on the LAN/WARP (`deploy/k8s/observability/ingress.yaml`:
  Traefik Ingress, certificate `wizwar-grafana-tls` from the `letsencrypt-prod` ClusterIssuer via the cert-manager
  ingress-shim annotation, like the other `*.pdx.internal` hosts; DNS points at Traefik's LoadBalancer IPs
  192.168.1.218 and 192.168.1.73). `GF_SERVER_ROOT_URL` is set to that URL and the game's `GRAFANA_URL` (prod
  overlay) links the problem-report viewer to it. `kubectl -n observability port-forward svc/grafana 3000` still
  works. User `admin`, password from the `grafana-admin` Secret; anonymous access, sign-up and phone-home are off.
- Grafana's provisioning and the dashboard are ConfigMaps from `configMapGenerator`. Kustomize can't read files
  outside the target directory, so `deploy/k8s/observability/grafana/` holds copies of `deploy/observability/grafana/`
  files and `packages/server/test/k8sValidate.test.ts` fails if they drift: edit both. Off-network access would go
through Cloudflare Access if wanted; never anonymous.
- **Dashboards:** *Wiz-War overview* (server health, AI pool, WebSocket closes) and *Wiz-War real-gameplay
  performance* (`wizwar-client-perf.json`: browser frame times, long-frame share, FPS, page load, LCP/INP, model
  load, click-to-board latency, connect time, WebGL loss and quality drops, frame time by client version, matches
  per hour) from the browser telemetry the game relays to the collector; *Wiz-War gameplay analytics*
  (`wizwar-gameplay.json`, wiz-war-s4v.21.7: win rate by seat style and by school, tutorial funnels, top cards, game
  length, from the `wizwar.analytics.*` counters, [observability.md](observability.md#analytics-metrics)); *Wiz-War
  SLOs* (`wizwar-slo.json`: SLI, budget left and burn rate per SLO, and the synthetic probe); *Wiz-War logs*
  (`wizwar-logs.json`: saved Loki searches).

### Alerting

**Built (wiz-war-s4v.21.2).** Owyn already runs **kube-prometheus-stack** (Helm release `prometheus-stack`, chart
35.3.1, namespace `default`: Prometheus Operator, Prometheus v2.35 with 3 d retention, kube-state-metrics,
node-exporter, Alertmanager v0.24 at `alert-manager.pdx.internal.owynrichen.com`). Its Prometheus loads
`PrometheusRule`s and `ServiceMonitor`s labelled `release: prometheus-stack` from **any** namespace and sends to that
Alertmanager. So our alerting is folded into it, and our own Prometheus has no alerting:

- **Why the cluster Prometheus evaluates the rules:** it already has the Kubernetes signals the alerts need
  (kube-state-metrics for readiness and restarts, kubelet volume stats for PVCs) and the Alertmanager wiring, so
  adding rules there needs no Alertmanager config change and no second copy of those exporters. Pointing our
  Prometheus at that Alertmanager instead would still need kube-state-metrics and kubelet scraping in our stack.
  Our Prometheus stays the 30-day store for dashboards and the only home of the browser (OTLP) metrics.
- **What we add, all in the `observability` namespace** (`deploy/k8s/observability/alerting/`, synced by
  `wizwar-observability`): ServiceMonitors for the game (bearer token from the `prometheus-scrape` Secret),
  cert-manager, the Argo CD application controller and the Longhorn managers (none of those were scraped before),
  and one `PrometheusRule` `wizwar`. The game's NetworkPolicy admits the cluster Prometheus pod on 3000.
  Nothing in `default`, `cert-manager`, `argocd` or `longhorn-system` is modified.
- **Alerts** (all labelled `service: wizwar`, each with a `runbook_url` into
  [../runbooks/alerts.md](../runbooks/alerts.md)): `WizwarDown`, `WizwarNotReady`, `WizwarServerErrors`, `WizwarMatchFaults`,
  `WizwarHttp5xxRate`, `WizwarEventLoopLag`/`Stall`, `WizwarAiDecisionSlow`, `WizwarAiPoolSaturated`
  (from the new `wizwar.ai.pool.*` gauges), `WizwarDisconnectSpike`, `WizwarPvcFilling`, `WizwarPodRestarts`,
  `CertificateExpiringSoon` (`certmanager_certificate_expiration_timestamp_seconds - time() < 14*86400`),
  `CertificateNotReady` (`certmanager_certificate_ready_status{condition="False"} == 1` for 1 h),
  `ArgoAppOutOfSync`, `ArgoAppDegraded`, `LonghornVolumeDegraded`/`Faulted`, `WizwarMatchRestoreFailed` and
  `WizwarMatchQuarantined` (from the `wizwar.matches.restore` gauge, wiz-war-czh.6), `WizwarBackupStale` and
  `WizwarBackupFailed` (wiz-war-czh.5: kube-state-metrics v2.4 has no `kube_cronjob_status_last_successful_time`,
  so the last success is the newest completion of a Job owned by `wizwar-backup`; stale fires only while the
  CronJob is not suspended); and (wiz-war-s4v.21.7)
  `WizwarClientErrorSpike` (more than 10 browser error reports in 15 minutes), `WizwarProblemReport` (severity
  `info`, ntfy priority 3: a player filed a report, with the `?reports` link), the SLO burn-rate alerts
  `WizwarSlo{Availability,ActionLatency,AiLatency}{Fast,Slow}Burn` over recording rules `wizwar:slo_*`, and
  (wiz-war-s4v.21.5) `WizwarSyntheticFailing`.
- **SLOs** (wiz-war-s4v.21.7, defined in [../runbooks/alerts.md](../runbooks/alerts.md#slos)): availability 99.5%
  of HTTP requests not 5xx, 99% of game actions under 250 ms, 99% of AI decisions under 2.5 s, over 30 days.
  Multi-window burn-rate alerts (1 h and 5 m at 14.4x: critical; 6 h and 30 m at 6x: warning) with a minimum event
  count, so a quiet hour can't page on one bad request. The cluster Prometheus' 3-day retention covers the 6 h window;
  the 30-day budget is computed from our Prometheus on the SLOs dashboard.
- **Tested 2026-12-05:** a temporary `PrometheusRule` `wizwar-test` held every alert's expression with a threshold
  that was true at the time (for example `up == 1`, `longhorn_volume_robustness == 1`,
  `argocd_app_info{sync_status="Synced"}`); all 16 fired and appeared in the Alertmanager (`test="true"`), then
  the rule was removed. To re-test, do the same through git; never edit the live rules by hand.
- **Delivery: ntfy push (wiz-war-s4v.21.6).** `alerting/alertmanagerconfig.yaml` is an `AlertmanagerConfig`
  (`monitoring.coreos.com/v1alpha1`) `wizwar-ntfy`: operator v0.56.2 supports it, and the `Alertmanager` resource has
  empty `alertmanagerConfigSelector` and `alertmanagerConfigNamespaceSelector`, so it is picked up from
  `observability` and merged ahead of the Helm `null` route (Helm values and existing receivers untouched). It
  routes `service="wizwar"` (grouped by `alertname`, repeat 4 h, `sendResolved`) to a webhook whose URL comes from
  the SOPS-encrypted `ntfy-webhook` Secret (`ntfy-secret.enc.yaml`, template `ntfy-secret.example.yaml`).
  - The operator adds a `namespace="observability"` matcher to every AlertmanagerConfig route, so each rule sets
    the label `namespace: observability` (summaries still name the real namespace from the series labels). This was
    the least invasive option: the alternative was editing the Helm values.
  - The URL is `https://ntfy.sh/wizwar-alerts-<24 hex>` (the unguessable topic is the only access control, so treat it
    as a secret; it is in Owyn's secrets file) with ntfy's `template=yes` query parameters: `title`
    (`🚨/⚠️ FIRING` or `✅ RESOLVED: <alertname>`), `message` (severity, summary and runbook link per alert),
    `priority` (critical 5, warning 4, resolved 2) and `tags=wizwar`. ntfy's built-in `template=alertmanager` was
    tried but omits the runbook link and priority. No bridge pod is needed.
  - **Subscribe:** in the ntfy iPhone app, tap +, keep the `ntfy.sh` server, enter the topic, and allow notifications.
  - **Tested 2026-12-05** with a temporary always-firing rule pushed through git; it arrived on the topic and
    resolved after the rule was removed.

- **Tested 2026-12-06 (wiz-war-s4v.21.7/.5):** see [Alerting and logs test](#alerting-and-logs-test-2026-12-06).
- **Rollback relay (wiz-war-czh.4):** a second AlertmanagerConfig `wizwar-rollback-relay`
  (`alerting/rollback-relay-config.yaml`) sends the fast SLO burns, `WizwarHttp5xxRate`, `WizwarClientErrorSpike`,
  `WizwarDown` and `WizwarSyntheticFailing` to the `wizwar-rollback-relay` Deployment (`rollback-relay.yaml`, node
  alpine, script `rollback-relay.mjs`). The operator sets `continue: true` on each config's top route, so ntfy still
  gets them. The relay posts a `prod/alerts` commit status on the live version's commit, using a fine-grained token
  that can only write commit statuses (`rollback-relay` Secret; a placeholder until Owyn sets it, so it runs dry).
  promote's watch job reads that status ([rollback runbook](../runbooks/rollback.md#automatic-rollback)). Ingress
  comes only from the Alertmanager pod (namespace `default`), and egress only to DNS and 443.

```mermaid
flowchart LR
  game[wizwar pod /metrics] -->|bearer token| ours[observability Prometheus 30 d]
  game -->|bearer token| kps[kube-prometheus-stack Prometheus]
  cm[cert-manager] --> kps
  argo[Argo CD controller] --> kps
  lh[Longhorn managers] --> kps
  ksm[kube-state-metrics, kubelet] --> kps
  kps -->|PrometheusRule wizwar| am[existing Alertmanager]
  am -->|AlertmanagerConfig wizwar-ntfy| recv[ntfy.sh topic: phone push]
  am -->|AlertmanagerConfig wizwar-rollback-relay| relay[rollback relay]
  relay -->|prod/alerts commit status| gh[GitHub: promote watch job]
  col[OTel collector: browser metrics] --> ours
  ours --> graf[Grafana dashboards]
  syn[CronJob wizwar-synthetic] -->|https, wss via Cloudflare| site[public site]
  syn -->|OTLP timings| col
  ksm -->|job completion times| kps
```

### Synthetic monitoring

wiz-war-s4v.21.5. The `wizwar-synthetic` CronJob (`deploy/k8s/observability/synthetic.yaml`, script
`synthetic-probe.mjs` from a ConfigMap, plain `node:26` image, no dependencies) runs every 5 minutes from inside the
cluster out through the public internet, so it also covers what the in-cluster alerts can't see: DNS, Cloudflare,
the cloudflared tunnel and Traefik. Each run checks `GET /api/health`, `GET /api/version`, `GET /` (the client page),
the cache and security headers (`checkHeaders` from `scripts/smoke-deploy.mjs`: HTML no-cache, hashed `/static` and
`?v=` models immutable, CSP, `X-Robots-Tag` only on staging), a WebSocket upgrade on `/ws` that must negotiate
`permessage-deflate` and that it closes cleanly with code 1000 (so it shows as a `normal` close, never in
`WizwarDisconnectSpike`), and, with the `prometheus-scrape` Secret's metrics token, `GET /api/health?deep=1` (the
pod's data dir, collector and GitHub). Only the first run of each hour (`MATCH_EVERY_MINUTES`, default 60) also plays
a turn against the AI (`playMatch`, over Node's built-in WebSocket): a `smoke` match, never stored, listed or counted
in analytics, and purged with its guest when it ends (wiz-war-pvrf). The ConfigMap ships a byte-for-byte copy of
`scripts/smoke-deploy.mjs` next to the probe (kustomize can't load files outside its directory; the test fails when
they differ). Its
timings and pass/fail go to the collector as OTLP gauges (`wizwar_synthetic_duration_seconds`,
`wizwar_synthetic_success`, by `wizwar_synthetic_check`) for the SLOs dashboard, and a failing check fails the Job.
`WizwarSyntheticFailing` fires when no run has passed for 20 minutes (kube-state-metrics
`kube_job_status_completion_time`; it also catches a CronJob that stops running). Its NetworkPolicy allows DNS, the
collector, and port 443 to public addresses only. Test: `packages/server/test/synthetic.test.ts`.

The hourly match costs one short-lived guest and one purged match; a real player's data and the analytics never see
it. `tools/load-test.ts` (below) plays longer matches on demand.

### Fast sync

wiz-war-czh.27. Argo CD (`argocd.pdx.internal.owynrichen.com`) is LAN only, so GitHub's push webhook can't reach it
and it falls back to polling git about every 3 minutes, which made a rollback take up to ~7 minutes to go healthy.
Three ways out were weighed:

| Option | Exposure | Speed | Verdict |
| ------ | -------- | ----- | ------- |
| Public webhook host through the Cloudflare tunnel, routed to `argocd-server` `/api/webhook` only, `webhook.github.secret` in `argocd-secret` | a new internet-facing path into Argo CD (HMAC-checked, but the argocd-server is reachable from the internet if the path filter is wrong) | instant | not needed |
| promote/rollback workflows call `argocd app sync` | GitHub runners can't reach the LAN; would need a self-hosted runner or the same exposure | instant | ruled out |
| In-cluster poller | none: outbound only, no token | ≤ 15 s + Argo CD's fetch | **chosen** |

The `wizwar-git-poller` Deployment (`deploy/k8s/argocd/git-poller.yaml`, script `git-poller.mjs`, plain `node:26`)
in the `argocd` namespace reads GitHub's public smart-HTTP ref advertisement (what `git ls-remote` reads; no token
and no API rate limit) every 15 seconds. When `main` moves it annotates `wizwar-prod` and
`wizwar-observability` with `argocd.argoproj.io/refresh=normal`; when `staging-deploy` moves, `wizwar-staging`. Argo CD then
fetches and auto-syncs at once. Its Role can only get and patch the three Applications it refreshes (not the root `wizwar-apps`, which picks up changes on Argo CD's 3-minute poll), and its NetworkPolicy
allows no ingress and only DNS and 443/6443 out. If it stops, Argo CD's 3-minute poll still deploys everything,
only slower. Test: `packages/server/test/gitPoller.test.ts`.

### Load testing

`npm run load-test -- [--url <base>] [--players N] [--seats 4] [--think 1500] [--minutes 3]`
(`tools/load-test.ts`): N simulated players each sign in as a new guest, start a match with AI in the other seats,
play one action every `--think` ms (moves first, like `tools/latency.ts`) and leave (conceding) at the end. It reports
the action round trip (action sent → state back), the wait for the other seats (AI turns, including the AI's
600 ms pacing delay), actions, errors and finished matches. Without `--url` it starts a server in-process with
`AI_WORKERS=1` (like production) and the abuse limits lifted.

Safety limits, enforced by the script: a non-local URL needs `--production`; at most 6 players there (the
per-address AI match cap would refuse more anyway, since every player shares one address); ramp one player every
10 s; at most 10 minutes; it stops early when more than 5% of actions fail or the p95 round trip passes 3 s. Runs
against production need Owyn's go-ahead first, off-peak, with the plan below; the players appear in the lobby while
they run and in the analytics afterwards (named `LoadTest n`).

**Staging load and soak test** (wiz-war-czh.18, [change-safety.md](change-safety.md) G18):
`npm run load-test:staging [-- --tag <image tag>] [--minutes 15] [--players 12] [--pvp 2] [--summary <file>]`
plays against `https://wizwar-staging.owynrichen.com` (it refuses the production host). Players ramp up one every
5 s, keep playing back-to-back matches for `--minutes`, then ramp down in reverse order. The AI-match players cycle
the base game, Malefic Curses and Bestial Forces (3 seats each); the `--pvp` pairs play human-vs-human matches,
one creating and the other joining by id. Every match is flagged `smoke`, like the post-deploy smoke test's: never
stored, listed in the lobby or recorded in analytics, and purged with its guests when it ends. Limits enforced by
the script: at most 24 players, 4 pairs and 25 minutes.

Besides the client-side round trip, AI wait and errors, it scrapes staging's `/metrics` every 15 s (the
`STAGING_METRICS_TOKEN` bearer, the same series Prometheus keeps) for the server action, message and AI decision
p50/p95 (the histogram increase over the run), the event-loop p99 (median and worst of the 15 s windows), RSS and heap, CPU (`process.cpu.time`,
AI worker threads included) and restarts (a falling `process.uptime`). It fails on an early stop, more than 1%
errors, any restart, fewer than 80% of the baseline's actions (same players, pairs and hold), or a server-side
metric (action and message p95, AI decision p95, RSS, CPU) more than `--regress` percent (default 25) worse than
`docs/perf/load-baseline.json` beyond a small absolute noise floor. The client round trip and the AI wait are
measured from the GitHub runner, whose network to staging swings them by 30% between runs (wiz-war-zeqe), so they
are informational: shown with their change, failing only past a loose band (round trip p50 1 s, p95 2 s, AI wait
p95 30 s); `--write-baseline <file>` records a new
baseline. Event-loop lag has absolute limits instead, since a percentage of a few tens of milliseconds flaps
(wiz-war-0kc5): the median window p99 fails only when it is over 50 ms and the regression, or over 100 ms; the worst
window p99 (one GC or scheduling spike) is reported and fails only over 250 ms. Exit 3 means staging isn't running `--tag`.

Staging's ConfigMap raises the per-address abuse limits (`NEW_GUESTS_PER_MINUTE`, `CONNECTIONS_PER_IP`,
`MATCH_CREATES_PER_MINUTE` 60, `AI_MATCHES_PER_IP` 30), since every simulated player comes from one address;
production keeps the code defaults.

It runs two ways: by hand (above, or Actions → load-test, `.github/workflows/load-test.yml`), and from promote
(`load_test`: `auto`, the default, runs it when `tools/load-risk.mjs` finds commits since the live release touching
the server, the match host, the protocol, the engine, the AI, the dependencies or the image/deploy base; `true`
always; `false` never). Promote's run checks staging serves the promoted tag (if not, a warning and no test), writes
its table into the readiness summary and refuses the bump on a failure. Baselines and results:
[../perf/](../perf/README.md).

The workflow also takes `ramp`, `seats` and `think` (spec 021 WS7 profiles, all inside the staging caps): a spike is
`players 24, pvp 0, ramp 2500` (2x the baseline in a minute), AI-heavy is `players 24, pvp 0, seats 4`, and a soak is
back-to-back 25-minute holds. The report carries RSS and heap start, end and slope (MB per hour).

**Local capacity (2026-12-06, MacBook, one AI worker):** see the results table in
[Load test results](#load-test-results-2026-12-06).

### Backups

- **CronJob `wizwar-backup`**, nightly at 03:30, `podAffinity` to the game pod's node, mounts `wizwar-data`
  read-only (an RWO volume can be shared by pods on the node it is attached to). The store writes files atomically
  (write-temp-then-rename), so a restic snapshot of `/data` is a consistent per-file copy; a match mid-turn is at worst one
  move behind. No quiesce needed.
- **Tool: restic to the NAS over SMB, through rclone (built, wiz-war-s4v.18).** Each backup pod runs a native
  sidecar `rclone serve restic NAS:backups/wizwar --addr 127.0.0.1:8000` (rclone's SMB backend, user space) and
  `restic -r rest:http://127.0.0.1:8000/` in the main container: `restic backup /data`, then `restic forget
  --keep-daily 14 --keep-weekly 8 --keep-monthly 6 --prune`, and `restic check` on Sundays. Chosen over the planned
  SMB CSI driver and over a CIFS mount because it needs nothing installed in the cluster (no privileged node
  DaemonSet) and the pod itself is unprivileged under the `restricted` Pod Security level; the cost is an obscured
  password in the Secret (`rclone obscure`). Restic gives dedup, encryption (`RESTIC_PASSWORD`) and verifiable
  snapshots. NetworkPolicy `wizwar-backup`: DNS and TCP 445 to `192.168.1.245` only.
- **Manifests:** `deploy/k8s/components/home/backup-cronjob.yaml` (03:30 `America/Los_Angeles`, `concurrencyPolicy: Forbid`),
  `deploy/k8s/components/home/backup-networkpolicy.yaml`, and two Jobs applied by hand, never by Argo CD:
  `deploy/k8s/ops/restore-test-job.yaml` (the restore drill: `restic check --read-data-subset=10%` plus a verified
  restore into scratch space) and `deploy/k8s/ops/restore-job.yaml` (restore onto the live PVC with `--delete`).
- **Runbook:** [../runbooks/backup-restore.md](../runbooks/backup-restore.md) (run now, test the backups, restore,
  and full restore if both Longhorn replicas are lost). Tested once before cutover (bead `wiz-war-s4v.20`).
- **Restic stays the backup.** Longhorn replicas protect against a node loss, not against deletion, corruption or
  losing both disks; the nightly restic copy on the NAS covers those.
- **Optional Longhorn snapshots and backups:** a Longhorn `RecurringJob` (for example hourly snapshots of
  `wizwar-data`, retain 24) gives fast in-cluster point-in-time rollback; a Longhorn backup target (NFS or S3 on the
  NAS) adds volume-level off-node backups. Neither replaces restic; enable them only if wanted.
- Grafana and Prometheus data: optional, not backed up initially (dashboards are in git; metrics are disposable).

### Upgrades and rollback

- **Upgrade:** the bump commit changes the tag; Argo CD (auto-sync, prune, self-heal on) applies it. Recreate stops
  the old pod (SIGTERM: the server flushes and closes sockets) and starts the new one: a few seconds of downtime.
  Clients reconnect, and match persistence restores in-flight matches ([replay-persistence.md](replay-persistence.md)).
- **Rollback (wiz-war-czh.4):** `.github/workflows/rollback.yml` commits the previous release's tag (or a given
  `release/*`-tagged one) to the prod overlay with the deploy key, skipping the staging and nightly gates, and pushes a
  `rollback/<bad tag>` marker; Argo CD syncs. Images are immutable per sha. After a promote, `promote.yml`'s watch job
  rolls back automatically when the public smoke test fails or the rollback relay reports an alert (below). A
  `drill: true` run rehearses on staging. Runbook: [../runbooks/rollback.md](../runbooks/rollback.md).
- **Schema/version note:** stored matches carry only a store-format version (`version: 1`), not the app or engine
  version, and are rebuilt by replaying their actions through the running engine (`wiz-war-czh.6`); a rollback across a stored-format change can
  leave matches the older server can't load. Any change to the store format must stay backward readable for one
  release, and the release note must say when a rollback is unsafe; take a backup (`kubectl create job --from
  cronjob/wizwar-backup`) before such an upgrade.

### CI/CD

1. `image` job (built): on `main` pushes and `v*` tags, after every main-lane job passes; pushes to GHCR (above).
2. **Promotion (built, wiz-war-s4v.16):** `.github/workflows/promote.yml` checks the image tag exists in GHCR, runs
   `kustomize edit set image ghcr.io/owynrichen/wiz-war:<tag>` in `deploy/k8s/overlays/prod` on a fresh `main`,
   and commits `deploy: wizwar <tag> [skip ci]` as `github-actions[bot]`, retrying the push over a rebase. It runs
   automatically on `v*` tags (the `deploy-bump` job in `ci.yml`, after `image`), and by hand for `main` builds
   (Actions → promote → Run workflow). An explicit `tag` input wins; empty, it picks the newest image a main CI run
   actually published (the newest completed `ci` run on `main` whose `publish image (GHCR)` job succeeded, tagged
   with that commit's version), so a running or red HEAD no longer fails the promote (as run 47685137960 did).
   `wait: true` instead waits up to 90 min for main HEAD's run and promotes it only if its image published. The job
   summary names the chosen tag, commit and run; the GHCR existence check still runs. Both lookups count `push` and
   `workflow_dispatch` runs of `ci` (never nightly). It then refuses when the newest completed nightly at or before
   the commit is red (the `ignore_nightly` input overrides; none only warns, wiz-war-czh.11) and writes a readiness
   summary: CI result and reruns, staging, bundle budgets, quarantined tests, live tag and changelog (wiz-war-czh.22).
   **Re-run path:** when main HEAD's push run went red on a flake, either re-run its failed jobs, or start a fresh
   run (Actions → ci → Run workflow on `main`). A green dispatch run on `main` publishes the image with the same tags
   (`0.1.0-<commit count>.<sha>`, `:<short sha>`, and `:main` only while that commit is still HEAD); if the push run
   already published that version, the dispatch run's image job skips the push, so no tag is pushed twice. Then
   promote as usual (wiz-war-mx7).
   **No loop:** the commit is pushed with `GITHUB_TOKEN`, which never triggers workflows, and says `[skip ci]` in case
   a PAT is ever used. kustomize owns the prod `kustomization.yaml`'s formatting, so it is in `.prettierignore`.
   If `main` gets branch protection, allow `github-actions[bot]` to push (or switch the job to open a PR).
   <a id="release-tags"></a>**Release tags:** after the bump, promote pushes an annotated tag `release/<image tag>`
   (e.g. `release/0.1.0-598.9788ab2`) on the image's source commit, with the deploy key. Its message holds the
   image, the deploy commit and date, and the promote run. It is idempotent (same tag on the same commit passes, so
   re-promoting an old release for a rollback is fine) and fails if the tag already points elsewhere. The prefix is
   deliberately not `v*`: `v*` tags trigger `ci.yml` and an automatic promote, and no workflow filters on
   `release/*`. Every earlier promotion (back to the hand-set `0.1.0-458.7032e3f`) was backfilled on 2026-12-07. The
   readiness summary names the live release tag as the rollback target ([rollback runbook](../runbooks/rollback.md)).
   A GitHub Release per tag is possible (`gh release create release/<tag> --notes-from-tag`) but not done.
3. **Argo CD (built):** `deploy/k8s/argocd/`: AppProject `wizwar` (this repo only; namespaces `wizwar` and
   `observability`; only `Namespace` cluster-wide), Applications `wizwar-prod` (`deploy/k8s/overlays/prod`) and
   `wizwar-observability` (`deploy/k8s/observability`), and an optional app-of-apps root `root.yaml` (applied once
   by hand, syncs `deploy/k8s/argocd`). **Sync: automated with prune and self-heal**, `PruneLast`,
   `ApplyOutOfSyncOnly`, retry with backoff. Chosen over manual sync because promotion is already a deliberate git
   commit (manual for `main`, by tag for releases): a second manual click in Argo CD adds nothing, and self-heal
   reverts hand edits made with `kubectl`. The namespace and the data PVC are annotated
   `argocd.argoproj.io/sync-options: Delete=false,Prune=false`, so neither a prune nor deleting the Application can
   remove the game's data.
4. **Smoke test (built, wiz-war-s4v.19):** the PostSync hook Job `wizwar-smoke`
   (`deploy/k8s/overlays/prod/smoke-hook.yaml`) runs the deployed game image's `scripts/smoke-deploy.mjs`: health,
   `/api/version` (server and client) equal to its baked-in `APP_VERSION`, cache and security headers, a 1v1 turn
   against the AI over the WebSocket (a purged `smoke` match) and the pod's dependencies (`/api/health?deep=1`)
   ([change-safety.md](change-safety.md#post-deploy-smoke-test), wiz-war-czh.3); a failure marks the sync failed in
   Argo CD. `scripts/smoke-deploy.mjs <https://hostname> [tag]` does the same through the public path against the
   tag pinned in the prod overlay. Rollback is a `git revert` of the bump commit:
   [../runbooks/rollback.md](../runbooks/rollback.md).
5. **Staging gate (built, wiz-war-czh.2):** every main image deploys to `wizwar-staging` first, and promote refuses
   an image without a green `staging/e2e` status: [Staging](#staging).
6. **Post-promote watch and automatic rollback (wiz-war-czh.4):** promote's `watch` job (30 min, `watch_minutes`)
   and `auto-rollback` job (calls `rollback.yml`): [rollback runbook](../runbooks/rollback.md#automatic-rollback).
   `ci.yml`'s `deploy-bump` passes `secrets: inherit`, so a `v*` promote has the deploy key too.
7. **Change safety:** what each of these steps proves and doesn't, the promote checklist (including Owyn's manual
   checks) and the gap list: [change-safety.md](change-safety.md).

### Staging

Staging (`wiz-war-czh.2`) is the same base in the **`wizwar-staging`** namespace on the same k3s cluster, so every
main image runs once on real k8s (NetworkPolicies, Traefik, Longhorn, Argo CD hooks) before Owyn promotes it.

```mermaid
flowchart LR
  main["push to main<br/>(PR merged)"] --> image["ci: image job<br/>GHCR :version"]
  image --> bump["ci: staging-bump<br/>force-push staging-deploy<br/>(main + tag commit)"]
  bump --> argo["Argo CD app<br/>wizwar-staging"]
  bump --> actions["ci: staging-e2e<br/>waits for the rollout, then smoke +<br/>1-turn AI match on the public host"]
  argo --> gate["PostSync gate Job (fallback)<br/>smoke + 1-turn AI match in-cluster"]
  actions -->|"staging/e2e"| commit["image's commit<br/>on GitHub"]
  gate -->|"staging/e2e-cluster"| commit
  commit --> promote["promote.yml<br/>refuses unless success<br/>(skip_staging_gate overrides)"]
  promote --> prod["overlays/prod tag bump<br/>Argo CD wizwar-prod"]
```

- **Overlay** `deploy/k8s/overlays/staging`: the base with `namespace: wizwar-staging`, the game at 50m CPU / 192 Mi
  requested (1 CPU / 512 Mi limits), a **1 Gi Longhorn PVC holding synthetic data only** (whatever the gate and
  testers create; never a prod copy), `RETENTION_DAYS=7`, no backup CronJob, and the **same NetworkPolicies** as prod
  plus one that lets the gate's pods reach public HTTPS.
- **Auto-deploy:** CI's `staging-bump` job runs after every main `image` job (only while the commit is still main
  HEAD) and force-pushes the **`staging-deploy`** branch: main's commit plus one `staging: wizwar <tag> [skip ci]`
  commit setting the image in the overlay. The `wizwar-staging` Application (`deploy/k8s/argocd/wizwar-staging.yaml`)
  tracks that branch with auto-sync, prune and self-heal, so staging runs main's manifests and main's newest image,
  and main gets no bump commits (no deploy key needed: the ruleset only covers `main`, and `GITHUB_TOKEN` pushes
  start no workflows). The tag on main's copy of the overlay is a placeholder (`main`). No sync retries, so a failed
  gate stays failed.
- **Gate:** CI's `staging-e2e` job (after `staging-bump`) marks `staging/e2e` pending on the commit, waits up to
  15 min for `https://wizwar-staging.owynrichen.com/api/version` to report the image, then runs
  `scripts/smoke-deploy.mjs`, checks the robots and staging marking, and plays a 2D match against the AI for one turn
  (`packages/client/e2e/play.mjs`, `TURNS=1`) through Cloudflare and the tunnel; it records **`staging/e2e`**
  (success or failure) with `GITHUB_TOKEN` (`statuses: write`). `promote.yml`'s *Staging gate* step refuses an image
  whose commit's `staging/e2e` isn't success, unless run with `skip_staging_gate` (the job summary and a warning record
  the override). **Fallback:** the PostSync hook Job `wizwar-staging-gate` (`gate-hook.yaml`) runs the same smoke test
  in the deployed game image and the same 1-turn match in the Playwright image (pinned to the repo's version; a test
  checks) against `http://wizwar:3000`, and posts **`staging/e2e-cluster`** when its `GITHUB_STATUS_TOKEN` (a
  fine-grained token: this repo, *Commit statuses: read and write* only; a placeholder today, so it posts nothing) is
  set. Promote reads `staging/e2e-cluster` only when `staging/e2e` is missing. `staging-gate.mjs` fetches `play.mjs` and
  every helper it imports by relative path (including `tools/`) at the image's commit, mirrored at their repo paths.
- **Hostnames:** `https://wizwar-staging.owynrichen.com`, public through the Cloudflare tunnel like prod (cloudflared
  forwards plain HTTP to Traefik's `web` entrypoint with this Host; Ingress `wizwar`, mirroring prod's), and
  `https://wizwar-staging.pdx.internal.owynrichen.com` on the LAN / WARP (Ingress `wizwar-lan`, TLS from the
  `letsencrypt-prod` ClusterIssuer like Grafana's; a CNAME to `k3s-ingress.pdx.internal.owynrichen.com`).
  `ALLOWED_ORIGINS` lists both plus the in-cluster `http://wizwar:3000`; `PUBLIC_URL` is the public host.
- **Marked as staging (it's public):** `SITE_ENV=staging` makes the server send `X-Robots-Tag: noindex, nofollow` on
  every response, answer `/robots.txt` with `Disallow: /`, and serve `index.html` (`envIndexHtml`, `no-cache`) with the
  title `STAGING · Wiz-War`, `(staging)` in the share titles, the canonical, `og:url` and share-image links on
  `PUBLIC_URL` instead of prod's host, a robots `noindex` meta, and `<meta name="wizwar-env" content="staging">`, from
  which the client shows a small fixed **STAGING** banner (`EnvBanner.tsx`, `app.stagingBanner`). The abuse limits
  are the base's, the same as prod's. Cloudflare Access in front of it is optional: it would keep strangers and bots
  out, but CI's `staging-e2e` would then need an Access service token (`CF-Access-Client-Id` / `-Secret` headers on
  every request and the WebSocket); without it, staging is as exposed as prod with synthetic data only.
- **Secrets:** its own, never prod's: `secret.enc.yaml` (SOPS, from `secret.example.yaml`) holds `wizwar-secrets`
  (new `ANALYTICS_ID_SECRET`, `ANALYTICS_TOKEN`, `REPORTS_TOKEN`, `PROMETHEUS_METRICS_TOKEN`) and
  `wizwar-staging-gate`; copies are in the macOS Keychain as `wizwar-STAGING-<NAME>`. The observability
  `prometheus-scrape` Secret carries the staging scrape token as `STAGING_PROMETHEUS_METRICS_TOKEN`.
- **Telemetry:** `GITHUB_ISSUES=0` (problem reports stay in staging's store). `OTEL_RESOURCE_ATTRIBUTES` sets
  `deployment.environment` (`prod` in the base, `staging` in the overlay); the server adds it to its traces and logs
  and forces it onto relayed browser telemetry. Prometheus labels both scrape jobs (ours and the ServiceMonitors)
  `deployment_environment`, and promotes the OTLP resource attribute to the same label; Loki indexes it by default.
  Every dashboard has an **Environment** variable (`prod` also matches series from before the label existed).
- **Alerts:** every production rule excludes staging (namespace `wizwar`, or `!= wizwar-staging` on the cluster
  rules). Staging has three `severity: info`, `service: wizwar-staging` rules that never notify
  ([../runbooks/alerts.md](../runbooks/alerts.md#staging-alerts)).
- **DNS and tunnel (done by Owyn, 2026-12-07):** `wizwar-staging.owynrichen.com` is a public hostname on the existing
  tunnel (service `http://<node IP>:80`, HTTP Host header `wizwar-staging.owynrichen.com`, as for prod), and the LAN
  name is a CNAME to `k3s-ingress.pdx.internal.owynrichen.com`.

### Validation

`npm run k8s:validate` (`tools/k8s-validate.mjs`) renders each target in `deploy/k8s` (`overlays/prod`,
`overlays/staging`, `examples/generic`, `observability`, `argocd`, `argocd/root.yaml`, `traefik`, `ops`) with `kustomize build` and validates it with `kubeconform -strict`, using the datreeio
CRDs-catalog for Argo CD, Traefik and k3s' `HelmChartConfig`. Encrypted secrets can't be decrypted there, so in a
temporary copy each target's KSOPS generator (`generators: [secret-generator.yaml]`) is replaced by its plaintext
placeholder template `secret.example.yaml`. The CI `k8s` job runs it whenever the manifests change ([ci.md](ci.md#jobs)).
Install the tools locally from their releases (kustomize v5.7.1, kubeconform v0.7.0) or put them on `PATH` via
`KUSTOMIZE`/`KUBECONFORM`.

### The LXC alternative (reference only)

- Unprivileged Debian 12 LXC, 2 vCPU, 2 GB RAM, 10 GB disk, `DATA_DIR=/var/lib/wizwar`.
- Node 26 from NodeSource; the app from a CI-built release tarball (built output plus production `node_modules`),
  unpacked to `/opt/wizwar/releases/<version>` with a `current` symlink.
- `wizwar.service`: `User=wizwar`, `EnvironmentFile=/etc/wizwar/env` (mode 0600), `ExecStart=/usr/bin/node
  node_modules/.bin/tsx packages/server/src/main.ts`, `Restart=always`, `NoNewPrivileges`, `ProtectSystem=strict`,
  `ReadWritePaths=/var/lib/wizwar`, `PrivateTmp`.
- No cloudflared in this LXC: Owyn's existing cluster-wide cloudflared LXC adds a route for the hostname to
  `http://<wizwar LXC IP>:3000`.
- `update.sh <version>`: download, unpack, flip the symlink, `systemctl restart wizwar`, curl `/api/version`;
  rollback flips the symlink back.
- Backups: Proxmox vzdump (snapshot mode) to the NAS nightly plus a restic copy of `DATA_DIR`. OTLP to the cluster
  collector would need a LAN-exposed collector endpoint.

## Implementation beads

Filed under `wiz-war-s4v` (see `bd show wiz-war-s4v`); dependencies in brackets.

1. `wiz-war-s4v.11` GHCR image publish in CI (version and sha tags, SBOM/provenance). Done.
2. `wiz-war-s4v.12` Production startup guards: `E2E_SCENARIO`, required secrets; update threat T6. Done.
3. `wiz-war-s4v.13` deploy/k8s Kustomize base and prod overlay (Deployment, Service, PVC, NetworkPolicy, ConfigMap) [1]. Done.
4. `wiz-war-s4v.14` Secrets with SOPS + age + KSOPS in Argo CD [3]. Done.
5. `wiz-war-s4v.15` Traefik Ingress for the public hostname, for the cluster-wide cloudflared LXC [3]. Done.
6. `wiz-war-s4v.16` Argo CD Applications and the CI tag-bump promotion [1, 3]. Done.
7. `wiz-war-s4v.17` Observability stack manifests in the cluster [3]. Done.
8. `wiz-war-s4v.18` Backup CronJob (restic to the NAS over SMB) and restore runbook [3, 4]. Done.
9. `wiz-war-s4v.19` Deploy smoke test (PostSync hook, external health check) and rollback doc [6]. Done.
10. `wiz-war-s4v.20` First deploy and cutover checklist [2, 5, 6, 7, 8, 9].

## How to deploy

Production has been live at `https://wizwar.owynrichen.com` since 2026-12-05 (see
[Cutover results](#cutover-results-2026-12-05)); the steps below are the record of the first deploy and the
recipe for a rebuild. Placeholders to replace first: the hostname `wizwar.example.com` (the two patches in
`deploy/k8s/overlays/prod/kustomization.yaml`), the age recipient in `.sops.yaml`, and, if different, the NAS
address/share in the backup manifests ([../runbooks/backup-restore.md](../runbooks/backup-restore.md)).

1. **Storage check.** `kubectl get sc` shows `longhorn (default)` only, and
   `kubectl -n longhorn-system get nodes.longhorn.io` shows both nodes Ready and schedulable. No node labels needed.
2. **Secrets.** Generate the age key and encrypt both secret files (see
   [Secrets workflow](#secrets-workflow-built-wiz-war-s4v14)): `secret.enc.yaml` in `deploy/k8s/overlays/prod` (game
   tokens, `RESTIC_PASSWORD`, NAS user and obscured password) and `secret.enc.yaml` in `deploy/k8s/observability`
   (Grafana admin password, the same metrics token). Commit only the `.enc.yaml` files.
3. **Argo CD.** Install KSOPS (the `sops-age` Secret and the two patches in `deploy/k8s/argocd/setup/`); register
   the repo (`argocd repo add https://github.com/owynrichen/wiz-war.git`, with a read-only token or deploy key if
   the repo is private); then `kubectl -n argocd apply -f deploy/k8s/argocd/root.yaml` (or apply
   `deploy/k8s/argocd` directly with `kubectl apply -k`).
4. **Image pull.** Make the GHCR package public, or add the `ghcr-pull` Secret (see [Image](#image)) and
   `imagePullSecrets` to the Deployment.
5. **Promote.** Actions → promote → Run workflow on `main` with an empty tag (the newest published main image; tick
   `wait` to deploy HEAD once its CI is green), or push a `v*` tag. Argo CD syncs `wizwar-prod` and
   `wizwar-observability`; the `wizwar-smoke` hook checks the version. Argo CD polls git every ~3 min (the git poller, [Fast sync](#fast-sync), refreshes within 15 s); to deploy now,
   hard-refresh and sync:
   `kubectl -n argocd annotate application wizwar-prod argocd.argoproj.io/refresh=hard --overwrite` then
   `kubectl -n argocd patch application wizwar-prod --type merge -p '{"operation":{"sync":{"revision":"main"}}}'`,
   and check `https://<hostname>/api/health`.
6. **Traefik.** Check Traefik's `web` entrypoint timeouts; if `readTimeout` or `idleTimeout` is at or under ~100 s,
   `kubectl apply -k deploy/k8s/traefik` (merge with an existing `HelmChartConfig`).
7. **Route.** In the cloudflared LXC, route the hostname to `http://<stable node IP>:80` with `httpHostHeader`
   (see [Ingress](#ingress-traefik-fed-by-the-cluster-wide-cloudflared-lxc)), and test with
   `node scripts/smoke-deploy.mjs https://<hostname>`.
8. **Backups.** Run one now and the restore drill ([../runbooks/backup-restore.md](../runbooks/backup-restore.md)).
9. **Grafana.** `kubectl -n observability port-forward svc/grafana 3000` and open the Wiz-War dashboard.

### Cutover results (2026-12-05)

Checked read-only against the live cluster for `wiz-war-s4v.20` (image `0.1.0-496.4783122`):

- [x] **Argo CD:** `wizwar-apps`, `wizwar-prod`, `wizwar-observability` Synced and Healthy.
- [x] **Ingress and TLS:** `https://wizwar.owynrichen.com` answers through Cloudflare (edge certificate, Google
  Trust Services, `server: cloudflare`); the Ingress host is `wizwar.owynrichen.com`; a `wss://.../ws` connection
  opens.
- [x] **Traefik timeouts:** no `HelmChartConfig` needed; Traefik 2.11 runs with its defaults (no read timeout,
  180 s idle), above the ~100 s threshold, and the game's WebSocket heartbeat keeps connections busy.
- [x] **Storage:** `longhorn` is the only default StorageClass; `wizwar-data` (5 Gi) and the observability PVCs are
  Bound on Longhorn, attached, healthy, 2 replicas.
- [x] **Smoke hook:** the `wizwar-smoke` PostSync Job completed; `node scripts/smoke-deploy.mjs
  https://wizwar.owynrichen.com` passes.
- [x] **Health and version:** `/api/health` and `/api/version` report `0.1.0+496.4783122` (client too).
- [x] **`/metrics`:** 404 without the bearer token (in-cluster and public), 200 with it; our Prometheus' `wizwar-server`
  target is up.
- [x] **Analytics token:** `/api/analytics` is 404 without the token and 200 with it.
- [x] **OTel collector:** receiving the game's logs and traces and the relayed browser metrics
  (`wizwar_client_*` series in Prometheus).
- [x] **Grafana:** admin login with the `grafana-admin` Secret works; the dashboards are provisioned.
- [x] **`AI_WORKERS`:** `1` in the ConfigMap (nodes have 4 cores; raise it if `WizwarAiPoolSaturated` fires).
- [ ] **Backups:** the `wizwar-backup` CronJob is deployed **suspended**; NAS backups and the restore drill are
  deferred by Owyn (`wiz-war-s4v.22`).

### Alerting and logs test (2026-12-06)

wiz-war-s4v.21.7/.3/.5. A temporary `PrometheusRule` `wizwar-test` (always-true copies of the new alerts, severity
`info`, `test="true"`) was pushed through git; `WizwarClientErrorSpike`, `WizwarProblemReport`, the six
`WizwarSlo*Burn` alerts and `WizwarSyntheticFailing` all reached the Alertmanager with `service="wizwar"`, then the
rule was removed. Loki received the collector's logs (`service_name` `wizwar-server`, `severity_text` and
`trace_id` as structured metadata), and the first synthetic CronJob run passed in 7 s.

### Load test results (2026-12-06)

Local only (production needs Owyn's go-ahead): see
[../perf/live-telemetry-2026-12-06.md](../perf/live-telemetry-2026-12-06.md#capacity-local-load-test).

### What Owyn does himself (cutover, `wiz-war-s4v.20`)

Things that need his accounts, keys or hardware, never done from the repo:

- **age key:** `age-keygen`, the private key in his password manager and in Argo CD (`sops-age` Secret), the public
  key in `.sops.yaml`; then encrypt both `secret.enc.yaml` files.
- **Argo CD:** register the repo, apply the KSOPS repo-server and `argocd-cm` patches, apply `root.yaml`.
- **GHCR pull access:** make the package public (if the licensing review allows) or create the `read:packages`
  token and pull Secret.
- **NAS:** create the `backups` share (folder `wizwar`) and a backup user on the UNAS; put the user and the
  `rclone obscure`d password in the prod secret, and the restic password in his password manager.
- **cloudflared LXC:** the public hostname route to a stable k3s node IP (DHCP reservation, VIP or LAN DNS name)
  on port 80 with `httpHostHeader`, plus the Cloudflare DNS record for the hostname.
- **Hostname:** replace `wizwar.example.com` in the prod overlay (`ALLOWED_ORIGINS` and the Ingress host).
- **Branch protection:** if `main` is protected, allow `github-actions[bot]` to push the promote commit.
- **Alert delivery:** done via ntfy ([Alerting](#alerting)); subscribe to the topic in the ntfy app.
- **Grafana DNS:** an A record `wizwar-grafana.pdx.internal.owynrichen.com` to 192.168.1.218 and 192.168.1.73 (or a
  CNAME to `k3s-ingress.pdx.internal.owynrichen.com`, like the other hosts).

### Argo CD root app project (wiz-war-lteu)

`wizwar-apps` (`argocd/root.yaml`) runs in the restricted `wizwar-root` AppProject (`argocd/project-root.yaml`), not
`default`: source repo is this repo only, destination only the `argocd` namespace, no cluster-scoped kinds, and only
the kinds in `deploy/k8s/argocd` (Application, AppProject, ServiceAccount, ConfigMap, Role, RoleBinding, Deployment,
NetworkPolicy). The git-poller's Role no longer covers `wizwar-apps`, so a compromised poller can't repoint the root.
`root.yaml` isn't managed by Argo CD, so after merging, apply it once by hand (`kubectl -n argocd apply -f
deploy/k8s/argocd/root.yaml`); the new project arrives through the root app's own sync first.
