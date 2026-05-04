# Wiz War

Wiz War is a web-based asset and rules project for a multiplayer version of WizWar.

## Current Work

- Backend API for asset review and metadata persistence
- Vite/React frontend scaffold
- CI with backend tests, coverage enforcement, and frontend build

## Run Locally

### Backend

```sh
cd backend
npm install
npm test
npm run coverage
npm start
```

### Frontend

```sh
cd frontend
npm install
npm run build
npm run dev
```

## Quality Gate

The repository uses a local backend quality gate script and CI coverage checks.

```sh
sh scripts/check-backend-quality.sh
```

This must pass with at least 80% backend line coverage.

## Notes

- Beads tracks implementation work in this repo.
- The current branch focuses on asset review tooling and deployment readiness.
