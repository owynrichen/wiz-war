# syntax=docker/dockerfile:1
# Wiz-War game server + web client.
# Build:  docker build --build-arg APP_VERSION="$(node scripts/version.mjs)" -t wizwar .
# Run:    docker run -p 3000:3000 -v wizwar-data:/data wizwar

# the base is pinned by digest so Dependabot (weekly) refreshes it with Debian's security fixes
FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/ai/package.json packages/ai/
COPY packages/host/package.json packages/host/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY scripts scripts
COPY data data
COPY packages packages
# the art the client build bundles as content-hashed files (the UI kit from CSS, the card icons, the rules' table pictures)
COPY assets/ui assets/ui
COPY assets/cards/icons assets/cards/icons
COPY assets/rules assets/rules
ARG APP_VERSION=0.0.0+docker
ENV APP_VERSION=${APP_VERSION}
RUN npm run build \
  && npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
  && rm -rf packages/*/test packages/client/e2e packages/client/src

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data
WORKDIR /app
# Card and board images first: they rarely change, so this large layer stays cached across code changes.
# (Scans: private/dev use only, see docs/release/licensing-review.md)
COPY assets assets
# the server runs with node and tsx: npm, npx and corepack are dropped (smaller attack surface; the image scan,
# docs/architecture/ci.md#image-scan, flagged npm's bundled packages)
# Debian security updates on top of the base (docs/architecture/ci.md#image-scan)
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get clean && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data && chown node:node /data \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/package.json /app/tsconfig.base.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/scripts scripts
COPY --from=build /app/data data
COPY --from=build /app/packages packages
# the version changes every commit, so it is set last
ARG APP_VERSION=0.0.0+docker
ENV APP_VERSION=${APP_VERSION}
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "packages/server/src/main.ts"]
