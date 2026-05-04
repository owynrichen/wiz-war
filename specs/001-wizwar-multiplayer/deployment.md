# Deployment Notes

This project currently deploys as two Node-based services:

- `backend/` runs the API server
- `frontend/` runs the Vite app that talks to `/api`

## Target Environment

- Linux host or container runtime
- Node.js 18+ installed
- npm available
- writable filesystem for `assets/` and `data/`

## Bootstrap

1. Install dependencies in each app directory.
2. Build the frontend with `npm run build`.
3. Start the backend with `npm start` from `backend/`.
4. Serve the frontend build output from a static host or reverse proxy.

## Runtime Paths

- Backend default port: `8080`
- Frontend dev port: `5173`
- Frontend proxies `/api` to the backend during local development.

## Operational Notes

- Keep `assets/manifest.json` and `data/` on persistent storage.
- Ensure `assets/raw/` is writable if assets are uploaded or generated.
- Run CI before promotion; the workflow validates backend tests, coverage, and frontend build.
