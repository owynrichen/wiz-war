#!/usr/bin/env sh
# Build and (re)start the production stack on the VM.
#   DOMAIN=wizwar.example.com ./deploy/deploy.sh
# Re-run after `git pull` to deploy a new version. Data lives in the wizwar-data volume.
set -eu
cd "$(dirname "$0")"

: "${DOMAIN:?Set DOMAIN to the public hostname, e.g. DOMAIN=wizwar.example.com}"

# Version: <package.json version>+<commit count>.<short sha> (same as scripts/version.mjs)
base=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' ../package.json | head -n 1)
APP_VERSION="${APP_VERSION:-${base:-0.0.0}+$(git rev-list --count HEAD).$(git rev-parse --short HEAD)}"
export DOMAIN APP_VERSION

echo "Deploying Wiz-War ${APP_VERSION} to https://${DOMAIN}"
docker compose up -d --build
docker image prune -f >/dev/null

# Wait for the health check and report the running version.
i=0
until docker compose exec -T game node -e "fetch('http://127.0.0.1:3000/api/version').then(r=>r.json()).then(v=>{console.log('Running', v.version)})" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "Game server did not become healthy; check: docker compose logs game" >&2
    exit 1
  fi
  sleep 2
done
