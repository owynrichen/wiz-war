# Deploying Wiz-War on a VM

> **Self-hosted on k3s (recommended for Owyn's homelab):** the manifests in `deploy/k8s/` run the CI-built
> GHCR image under Argo CD, behind Traefik and the cluster-wide cloudflared LXC, with SOPS secrets, an in-cluster
> observability stack, nightly restic backups to the NAS and a post-sync smoke test. See the walkthrough in
> [architecture/deploy-selfhosted.md](architecture/deploy-selfhosted.md#how-to-deploy) and the runbooks
> [backup and restore](runbooks/backup-restore.md) and [smoke test and rollback](runbooks/rollback.md).
> Validate manifest changes with `npm run k8s:validate`. The rest of this page is the single-VM Docker Compose
> deploy.

The production stack is two containers, defined in `deploy/docker-compose.yml`:

- **`game`:** the Node server, which serves the web client, card art, the API,
  and WebSockets. Matches and guests persist in the `wizwar-data` volume.
- **`caddy`:** a reverse proxy that obtains and renews HTTPS certificates
  automatically (Let's Encrypt) and forwards WebSockets.

One small VM handles many concurrent matches, since all game logic runs in
memory. 1 vCPU and 1–2 GB RAM is enough to start.

## 1. Provision

1. Create an Ubuntu 24.04 VM. Any provider works: Hetzner, DigitalOcean,
   Lightsail, or your own box.
2. In the provider firewall, open ports **22**, **80**, and **443** (TCP), plus
   **443/UDP** for HTTP/3.
3. Point a DNS **A record** (and AAAA for IPv6) for your hostname, such as
   `wizwar.example.com`, at the VM's IP.
4. Install Docker:

   ```sh
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker "$USER"   # log out and back in
   ```

## 2. Deploy

```sh
git clone https://github.com/owynrichen/wiz-war.git
cd wiz-war
DOMAIN=wizwar.example.com ./deploy/deploy.sh
```

The script:

1. Computes the version from git.
2. Builds the image.
3. Starts both containers.
4. Waits for the health check and prints the running version.

Open `https://wizwar.example.com`. Caddy fetches the certificate on the first
request, which takes a few seconds.

> The repository includes about 650 MB of card and board scans, so the first
> clone and build take a while. Those scans are for private use only; see
> `docs/release/licensing-review.md` before making the site public.

## 3. Update

```sh
cd wiz-war
git pull
DOMAIN=wizwar.example.com ./deploy/deploy.sh
```

Running matches survive the restart. They are restored from the
`wizwar-data` volume, and players reconnect automatically. Every browser tab
with an older client version shows a **Reload** banner.

## 4. Configuration

Set these variables in the shell, or in a `deploy/.env` file that
`docker compose` reads:

| Variable | Default | Purpose |
|----------|---------|---------|
| `DOMAIN` | *(required)* | Public hostname for HTTPS |
| `RETENTION_DAYS` | `30` | Delete finished matches and idle guests after this many days |
| `AI_DELAY` | `600` | Milliseconds before each AI move |
| `AI_WORKERS` | one per spare core, at most 4 | Worker threads that run AI decisions off the event loop; `0` runs them inline |
| `ALLOWED_ORIGINS` | *(none)* | Extra origins allowed to open WebSockets (the site's own origin is always allowed) |
| `ANALYTICS_ID_SECRET` | *(required unless `ANALYTICS=0`)* | Secret for pseudonymous analytics ids, e.g. `openssl rand -hex 32` |
| `ANALYTICS_TOKEN` | *(none)* | Bearer token for `GET /api/analytics` (16+ characters); unset disables it |

The image runs with `NODE_ENV=production`, so the server refuses to start (exit code 1, `ERROR production config:`
in the log) when a required secret is missing or `E2E_SCENARIO` is set, and logs `WARN production config:` for risky
settings. See [architecture/deploy-selfhosted.md](architecture/deploy-selfhosted.md#production-startup-guards).

`TRUST_PROXY=1` is set automatically, so per-IP abuse limits use the real
client address from Caddy. See `docs/security.md` for all limits.

## 5. Operations

```sh
cd wiz-war/deploy
docker compose ps                       # status + health
docker compose logs -f game             # server logs
curl -s https://$DOMAIN/api/version     # running version

# Back up match data
docker run --rm -v deploy_wizwar-data:/data -v "$PWD":/backup busybox \
  tar czf /backup/wizwar-data-$(date +%F).tgz -C /data .

# Restore it (stop the game first)
docker compose stop game
docker run --rm -v deploy_wizwar-data:/data -v "$PWD":/backup busybox \
  sh -c 'rm -rf /data/* && tar xzf /backup/wizwar-data-YYYY-MM-DD.tgz -C /data'
docker compose start game
```

The volume name is prefixed with the compose project name, which defaults to
`deploy`. Check it with `docker volume ls`.

## Running without Caddy

To use your own proxy or a local test, run the container directly:

```sh
docker build --build-arg APP_VERSION="$(node scripts/version.mjs)" -t wizwar .
docker run -d --name wizwar -p 3000:3000 -v wizwar-data:/data wizwar
```

Behind your own reverse proxy:

- Forward WebSocket upgrades on `/ws`.
- Preserve the `Host` header.
- Set `-e TRUST_PROXY=1`.
