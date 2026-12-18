# Self-hosting Wiz-War

Last reviewed: 2026-12-15

A generic guide to running Wiz-War on your own server: one container, Docker Compose with automatic HTTPS, or
Kubernetes. It uses placeholders (`example.com`) throughout and needs no particular hardware or network. The
maintainer's own home deployment is documented separately in
[architecture/deploy-selfhosted.md](architecture/deploy-selfhosted.md); you don't need it. A shorter VM-only walkthrough
is in [deploy.md](deploy.md).

## Requirements

| | |
| --- | --- |
| Node (no Docker) | 26 or newer (`engines` in `package.json`); the Docker image bundles it |
| CPU and memory | 1 vCPU and 1 GB RAM is enough to start. A load test of 12 AI players and 2 human pairs for 15 minutes used about 0.2 cores and 270 MB at peak ([perf/](perf/README.md)); the Kubernetes base requests 250m / 384 Mi and limits 2 CPU / 1 Gi |
| Disk | A few GB for the data volume (matches, guests, problem reports, analytics; all pruned by retention settings) |
| Network | One public HTTPS hostname. The game uses plain HTTP plus a WebSocket on `/ws`, so any proxy in front must pass WebSocket upgrades |
| One instance only | The JSON store has a single writer. Run exactly one replica; don't share the data directory between two servers |

## Quickest path: one container

The image is published publicly to GitHub Container Registry as `ghcr.io/owynrichen/wiz-war`; no login is needed to
pull it. Run it. The image sets `NODE_ENV=production`, which makes the server **refuse to start** unless
`ANALYTICS_ID_SECRET` is set (or `ANALYTICS=0`), so generate one:

```sh
docker volume create wizwar-data
docker run -d --name wizwar --restart unless-stopped \
  -p 127.0.0.1:8080:3000 \
  -v wizwar-data:/data \
  -e ANALYTICS_ID_SECRET="$(openssl rand -hex 32)" \
  -e TRUST_PROXY=1 \
  -e ALLOWED_ORIGINS=https://wizwar.example.com \
  ghcr.io/owynrichen/wiz-war:<tag>
curl http://127.0.0.1:8080/api/health
```

**Picking a tag.** CI publishes an image for every commit that passes on `main`, with these tags:

| Tag | Meaning |
| --- | --- |
| `<sha7>` (for example `0f6c656`) | One exact commit. Immutable: the best choice for a server you maintain |
| `<version>-<build>.<sha7>` (for example `0.1.0-618.0f6c656`) | The same commit, with the build number so tags sort by age |
| `main` | Moves to the newest passing commit; fine to try out, but a restart can pick up a new version |
| `latest` | Only moves on a `v*` release tag; none has been published yet, so it may not exist |

Pick a specific commit tag from the package page (https://github.com/owynrichen/wiz-war/pkgs/container/wiz-war), pin it,
and upgrade by choosing a newer one (see [Upgrading](#upgrading)). The published image is `linux/amd64` only; on ARM
(Raspberry Pi, Apple silicon without emulation) build locally.

**Or build it yourself** from a checkout, and run the same command with `wizwar` in place of the registry name:

```sh
git clone https://github.com/owynrichen/wiz-war.git && cd wiz-war
docker build --build-arg APP_VERSION="$(node scripts/version.mjs)" -t wizwar .   # or just: docker build -t wizwar .
```

Keep the same `ANALYTICS_ID_SECRET` across restarts (store it in a file or secret manager; it is not required to be
stable for gameplay, only for analytics continuity). The container runs as the unprivileged `node` user and stores
everything under `/data`. For a throwaway local try-out without HTTPS, you can skip `TRUST_PROXY` and
`ALLOWED_ORIGINS`: the server accepts browsers whose `Origin` matches the `Host` they used.

## Docker Compose with a reverse proxy and TLS

The repository's [deploy/docker-compose.yml](../deploy/docker-compose.yml) and [deploy/Caddyfile](../deploy/Caddyfile)
are a ready-made two-service stack: the game plus Caddy, which gets and renews Let's Encrypt certificates and proxies
WebSockets. A minimal version:

```yaml
services:
  game:
    image: ghcr.io/owynrichen/wiz-war:<tag> # or `build: .` to build from a checkout
    restart: unless-stopped
    environment:
      TRUST_PROXY: '1'
      ALLOWED_ORIGINS: https://${DOMAIN}
      ANALYTICS_ID_SECRET: ${ANALYTICS_ID_SECRET:?generate with: openssl rand -hex 32}
    volumes:
      - wizwar-data:/data
    expose: ['3000']
  caddy:
    image: caddy:2
    restart: unless-stopped
    depends_on: [game]
    environment:
      DOMAIN: ${DOMAIN:?set the public hostname}
    ports: ['80:80', '443:443', '443:443/udp']
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
volumes:
  wizwar-data:
  caddy-data:
  caddy-config:
```

with this `Caddyfile` next to it:

```
{$DOMAIN} {
	encode zstd gzip
	reverse_proxy game:3000
}
```

Point a DNS `A`/`AAAA` record for `wizwar.example.com` at the host, open ports 80 and 443, then:

```sh
export DOMAIN=wizwar.example.com ANALYTICS_ID_SECRET="$(openssl rand -hex 32)"
docker compose up -d --build
```

(Run from the repo root with the files above, or use `DOMAIN=... ./deploy/deploy.sh`, which wraps the repository's
compose file.) nginx or Traefik work too if they forward the `Upgrade` and `Connection` headers and set
`X-Forwarded-For`; keep `TRUST_PROXY=1` only when a proxy you control is the sole way to reach the server, otherwise
players can spoof their address for rate limits.

### Client address behind Cloudflare

With `TRUST_PROXY=1` the server uses the address your proxy puts in `X-Forwarded-For`. Behind a Cloudflare Tunnel it
can also use `Cf-Connecting-Ip`, but any client that can reach your proxy directly (the LAN, a second ingress) can
send that header itself and so choose the address that per-address limits apply to. Set one of these so the header is
believed only when the request came through the tunnel:

- `TRUSTED_PROXY_CIDRS=192.168.1.20` (the `cloudflared` host's address, or a CIDR): the header counts only when the
  address your proxy saw connecting (the last `X-Forwarded-For` entry it appended, else the socket) is in the list.
- `CF_EDGE_SECRET=<random>` plus a Cloudflare Transform Rule that sets the request header `X-Wizwar-Edge` to it.

Otherwise the proxy-seen address is used. With `TRUST_PROXY=1` and neither set, the header is still trusted (the old
behaviour) and startup warns. Also strip the headers on any ingress that doesn't come from the tunnel; the k8s staging
overlay does this with a Traefik Middleware (`strip-cf-ip.yaml`).

## Kubernetes (optional)

[deploy/k8s/base/](../deploy/k8s/base/) is a plain Kustomize base: Namespace (pod security `restricted`), ConfigMap,
PVC, Deployment (1 replica, `Recreate`, read-only root filesystem, non-root, health probes on `/api/health`), Service
and Ingress. It is generic: the cluster's default ingress class and StorageClass, no telemetry, no GitHub issues, no
backup job and no NetworkPolicy. The Deployment is single-replica with `Recreate` on purpose (single-writer
store). Start from [deploy/k8s/examples/generic/](../deploy/k8s/examples/generic/) (host `example.com`, default storage
class, no extras; CI renders it) and leave the repository's `overlays/` and `components/` alone; they hold the
maintainer's values.

Copy the example to your own directory (`my-cluster/`) and edit it:

```sh
cp -r deploy/k8s/examples/generic my-cluster
kubectl kustomize my-cluster   # render and check
kubectl apply -k my-cluster
```

Things to set, none of them specific to any one cluster:

- **Hostname and image.** Replace `example.com` (the Ingress host and `ALLOWED_ORIGINS`) and point `images:` at your own
  build, pinned to a tag or digest. The example references `../../base`; from outside the repository use
  `github.com/owynrichen/wiz-war//deploy/k8s/base?ref=<tag>`.
- **Ingress class and TLS (optional).** The base Ingress uses the cluster's default class and has no TLS section (TLS
  is assumed to end upstream). For cert-manager, add `spec.tls` and a `cert-manager.io/cluster-issuer` annotation.
- **Storage class (optional).** The PVC uses the default StorageClass, which must be `ReadWriteOnce` block storage.
  Avoid NFS for the data directory (file locking).
- **Metrics and telemetry (optional).** Off by default. To enable, add `PROMETHEUS_METRICS=1` (production mode then
  also requires `PROMETHEUS_METRICS_TOKEN`) and `OTEL_EXPORTER_OTLP_ENDPOINT` to the `wizwar-env` literals; see
  [Observability](#optional-observability).
- **Problem reports to GitHub (optional).** Off by default; set `GITHUB_ISSUES=1` with a real `GITHUB_ISSUES_TOKEN`
  secret, and `GITHUB_ISSUES_REPO` for your own repository.
- **Secrets.** The example uses a plain generator for brevity; use SOPS, Sealed Secrets or External Secrets so secrets
  stay out of git. The Deployment reads `wizwar-secrets` with `envFrom`.
- **Backups.** The base has no backup job; back up the PVC your own way, see [Backups](#backups-and-restore).
- **Argo CD / Flux** are optional; `kubectl apply -k my-cluster/` is enough. `npm run k8s:validate` checks manifests.

## Configuration

All settings are environment variables. The image defaults are `PORT=3000`, `DATA_DIR=/data`, `NODE_ENV=production`.
Secrets are marked; generate each with `openssl rand -hex 32` (all must be at least 16 characters).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Listen port |
| `DATA_DIR` | `<repo>/var` (`/data` in the image) | Where the JSON store, reports, analytics and packs live |
| `PERSIST` | on | `0` keeps everything in memory: matches and guests vanish on restart |
| `RETENTION_DAYS` | `30` | Days finished matches and idle guests are kept |
| `TRUST_PROXY` | off | `1` reads the client address from `X-Forwarded-For`; set it behind your proxy only |
| `TRUSTED_PROXY_CIDRS` | empty | Comma-separated addresses/CIDRs of the hop allowed to vouch for Cloudflare's `Cf-Connecting-Ip` (your `cloudflared` host). See [below](#client-address-behind-cloudflare) |
| `CF_EDGE_SECRET` | empty | Alternative: a secret your Cloudflare request-header rule sends as `X-Wizwar-Edge`; the server trusts `Cf-Connecting-Ip` only when it matches |
| `ALLOWED_ORIGINS` | empty | Comma-separated extra allowed browser origins (`https://wizwar.example.com`). The origin matching the request's `Host` is always accepted |
| `PUBLIC_URL` | first `ALLOWED_ORIGINS` entry | Public origin used in links inside filed issues |
| `AI_DELAY` | `600` | Milliseconds an AI player "thinks"; under 100 warns |
| `OFFLINE_REPLAY_WORKERS`, `OFFLINE_REPLAY_QUEUE` | `1`, `16` | Worker threads and queue length for checking shared offline results; beyond that the server answers 503 |
| `AI_WORKERS` | one per spare core, max 4 | AI worker threads; `0` runs AI inline. Set it explicitly in a CPU-limited container |
| `NODE_ENV` / `WIZWAR_ENV` | `production` in the image | `production` enables the startup guards below |
| `ANALYTICS` | on | `0` disables gameplay analytics |
| `ANALYTICS_ID_SECRET` **secret** | generated into `DATA_DIR` outside production | **Required in production** unless `ANALYTICS=0`; salts the anonymous ids |
| `ANALYTICS_RETENTION_DAYS` | `30` | Raw analytics data kept this long, then folded into aggregates |
| `ANALYTICS_TOKEN` **secret** | unset | Enables `GET /api/analytics` (Bearer token, 16+ chars); the endpoint is off without it |
| `REPORTS` | on | `0` disables player problem reports |
| `REPORTS_TOKEN` **secret** | unset | Enables the admin report viewer and moderator actions (Bearer, 16+ chars); off without it |
| `REPORTS_RETENTION_DAYS` / `REPORTS_MAX` / `REPORTS_MAX_MB` | `90` / `500` / `200` | Report storage caps |
| `REPORTS_PER_HOUR` | built-in limit | Rate limit for new reports per address |
| `GITHUB_ISSUES` | off | `1` files a GitHub issue per report (needs the token) |
| `GITHUB_ISSUES_TOKEN` **secret** | unset | Fine-grained token with Issues write on `GITHUB_ISSUES_REPO` only |
| `GITHUB_ISSUES_REPO` | upstream repository | **Set this to your own `owner/repo`** if you enable issues |
| `GITHUB_ISSUES_PER_HOUR` / `GITHUB_ISSUES_API` | `20` / GitHub API | Cap, and API base for GitHub Enterprise |
| `PACKS` / `PACKS_RETENTION_DAYS` | on / `180` | Custom card packs (Card Workshop) |
| `NEW_GUESTS_PER_MINUTE`, `CONNECTIONS_PER_IP`, `MATCH_CREATES_PER_MINUTE`, `AI_MATCHES_PER_GUEST`, `AI_MATCHES_PER_IP` | built-in | Abuse limits. Raising one above its default logs a warning; they must be positive numbers |
| `PROMETHEUS_METRICS` | off | `1` serves `GET /metrics` |
| `PROMETHEUS_METRICS_TOKEN` **secret** | unset | **Required in production** when metrics are on; scrapers send it as a Bearer token |
| `CLIENT_TELEMETRY` | on | `0` drops browser telemetry; otherwise it is relayed to the OTLP endpoint (accepted and dropped if none) |
| `OTEL_*` | unset | Standard OpenTelemetry variables, see below |
| `APP_VERSION` | `0.0.0+docker` | Build argument; shown in the UI and used by the update prompt |

**Startup guards.** In production mode the server prints `ERROR production config:` and exits on: a missing
`ANALYTICS_ID_SECRET`, metrics on without a token, a too-short token, an invalid limit, or `E2E_SCENARIO` set. It warns
(and starts) on `TRUST_PROXY` not `1`, `PERSIST=0`, and client telemetry on with no collector. Read the container log
after the first start.

Never put secrets in the image or commit them; pass them as environment, Docker/Compose secrets, or a Kubernetes
Secret.

## Optional: observability

Without configuration the server writes structured JSON log lines to stdout, which is enough for most self-hosters.
For more:

- **Prometheus:** `PROMETHEUS_METRICS=1` plus `PROMETHEUS_METRICS_TOKEN`; scrape `/metrics` directly (not through the
  public proxy; block that path there) with an `authorization` Bearer credential.
- **OpenTelemetry:** set `OTEL_EXPORTER_OTLP_ENDPOINT` (for example `http://otel-collector:4318`) and optionally
  `OTEL_EXPORTER_OTLP_HEADERS` (hosted back ends' API keys), `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`,
  `OTEL_TRACES_SAMPLER`/`OTEL_TRACES_SAMPLER_ARG`, `OTEL_METRICS_EXPORTER=none` (when Prometheus scrapes metrics
  instead). Traces, logs and metrics go over OTLP/HTTP.
- **A local stack:** `docker compose --profile otel up -d` in `deploy/` adds a collector, Tempo, Loki, Prometheus and
  Grafana (bound to `127.0.0.1:3300`; reach it with an SSH tunnel; set `GRAFANA_ADMIN_PASSWORD`). Details:
  [architecture/observability.md](architecture/observability.md).

## Operations

### Backups and restore

Everything stateful is under `DATA_DIR`. Stop the container (or take a volume snapshot) for a consistent copy:

```sh
docker stop wizwar
docker run --rm -v wizwar-data:/data -v "$PWD":/backup busybox tar czf /backup/wizwar-data-$(date +%F).tgz -C /data .
docker start wizwar
```

Restore into an empty volume with the server stopped:

```sh
docker stop wizwar
docker run --rm -v wizwar-data:/data -v "$PWD":/backup busybox sh -c 'rm -rf /data/* && tar xzf /backup/wizwar-data-YYYY-MM-DD.tgz -C /data && chown -R 1000:1000 /data'
docker start wizwar
```

Keep copies off the host, and test a restore occasionally. On Kubernetes use CSI volume snapshots or a restic/Velero job
against the PVC.

### Upgrading

1. `git pull` (if building), pick a newer image tag (or rebuild with a fresh `APP_VERSION`), and recreate the container: `docker rm -f wizwar` and
   the `docker run` again with the new tag, or `docker compose up -d --build`. Back up first.
2. Stored matches keep working across upgrades: each records the **rules version** that produced it, and the protocol
   between browser and server is versioned (`PROTOCOL_VERSION`). Clients and server on different protocol versions are
   not guaranteed to interoperate, which is why the stale-tab reload below matters.
3. **Stale tabs.** Players with the game open during an upgrade keep the old client until they reload. When the build
   changes, the client notices (it compares its own version with the server's) and shows an update prompt; reloading
   fetches the new files. Asset URLs are content-hashed, so nothing is served stale. Upgrade between matches when you
   can; in-progress matches resume from the store after the restart.
4. Roll back by deploying the previous tag/commit; if the newer release changed the stored data, restore the
   pre-upgrade backup as well.

### Offline and installable (PWA)

The client registers a service worker for offline play (vs AI, pass-and-play) and "Add to Home Screen". Browsers only
allow service workers on **HTTPS** (or `localhost`), so serve it over TLS; on plain HTTP the game still works online
but offline play and installation are unavailable. See [architecture/offline.md](architecture/offline.md).

## Licensing and content

- The source code is Apache-2.0 ([LICENSE](../LICENSE), [NOTICE](../NOTICE)). Art, audio, media, the name and the game
  are not covered: see [LICENSING.md](../LICENSING.md) and
  [release/licensing-review.md](release/licensing-review.md) before running a public service.
- **No publisher material is included.** The scanned card and board images and the official rules PDFs of the original
  board game are copyrighted, are never committed, and are not needed to run the server. The build uses only the
  project's own art under `assets/`.
- The "art share" (art-pipeline storage, GPUs, generators) is for producing new art and is **not** needed to
  self-host. You can run, update and back up a server without it.
- Wiz-War is a fan implementation; don't present your instance as official, and respect the original publisher's
  trademarks.

## Check list

```sh
curl -fsS https://wizwar.example.com/api/health      # a JSON health reply
curl -fsS https://wizwar.example.com/api/version
docker logs wizwar 2>&1 | grep -i "production config"  # no ERROR lines
```
