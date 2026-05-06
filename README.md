# Wiz War

Wiz War is a web-based asset and rules project for a multiplayer version of WizWar.

## Current Work

- Backend API for asset review and metadata persistence
- Vite/React frontend scaffold
- CI with backend tests, coverage enforcement, and frontend build

## Run Locally

### Prepare Assets

Generate the canonical manifest before starting the app:

```sh
python3 tools/asset-import/generate_manifest.py \
  --spec-dir specs/001-wizwar-multiplayer/sources \
  --out assets/manifest.json \
  --assets-list assets/assets_list.txt \
  --cards-json assets/cards.json
```

Generate the full asset metadata after the manifest:

```sh
node tools/generate_asset_metadata.js
```

### Backend

```sh
cd backend
npm install
npm test
npm run coverage
PORT=8081 npm start
```

### Frontend

```sh
cd frontend
npm install
npm run build
npm run dev
```

The frontend dev server runs on `http://localhost:8080` and proxies `/api` to the backend on `http://localhost:8081`.

## Quality Gate

The repository uses a local backend quality gate script and CI coverage checks.

```sh
sh scripts/check-backend-quality.sh
```

This must pass with at least 80% backend line coverage.

## Notes

- Beads tracks implementation work in this repo.
- The current branch focuses on asset review tooling and deployment readiness.
