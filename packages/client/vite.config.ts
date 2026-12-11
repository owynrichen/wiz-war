import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { getVersion } from '../../scripts/version.mjs';

const CLIENT_VERSION = getVersion();
const ASSETS_DIR = fileURLToPath(new URL('../../assets', import.meta.url));
// the publisher's scans for private comparison (?cards=scans): git-ignored, filled by npm run art:fetch-reference
const PRIVATE_ASSETS_DIR = fileURLToPath(new URL('../../assets-private', import.meta.url));
const ASSET_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.webm': 'audio/webm',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.json': 'application/json',
};

/**
 * Dev only: serve /assets straight from the repo, so art (models, boards, cards) keeps loading while the game
 * server restarts (tsx watch), and freshly synced files show at once (no caching). Production serves them
 * from the game server (packages/server/src/server.ts).
 */
function devAssets(): Plugin {
  return {
    name: 'wizwar-dev-assets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/assets', (req, res) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        const file = [ASSETS_DIR, PRIVATE_ASSETS_DIR]
          .map((d) => normalize(join(d, rel)))
          .find((f, i) => f.startsWith([ASSETS_DIR, PRIVATE_ASSETS_DIR][i] + sep) && existsSync(f) && statSync(f).isFile());
        if (!file) {
          // a real 404, not the app's index page, so a wrong art path shows up as an error
          res.statusCode = 404;
          return res.end('not found');
        }
        res.writeHead(200, { 'Content-Type': ASSET_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
        createReadStream(file).pipe(res);
      });
    },
  };
}

/**
 * The art manifest ships with the first screen (engine-core) and the sandbox worker: the client never reads an
 * approval's review checklist or notes, or an entry's licence (the credits page has its own data), so they are left
 * out of the bundles (the server and tools read the full file).
 */
function slimArtManifest(): Plugin {
  return {
    name: 'wizwar-slim-art-manifest',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/data/art/manifest.json')) return null;
      const manifest = JSON.parse(code) as { entries: { approval?: { checklist?: string; notes?: string } | null; licence?: string }[] };
      for (const e of manifest.entries) {
        if (e.approval) e.approval = { ...e.approval, checklist: undefined, notes: undefined };
        delete e.licence;
      }
      return { code: JSON.stringify(manifest), map: null };
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    devAssets(),
    slimArtManifest(),
    {
      // dist/version.json: lets the server report which client build it is serving
      name: 'wizwar-version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: CLIENT_VERSION }) });
      },
    },
  ],
  build: {
    assetsDir: 'static',
    // art bundled from CSS (the UI kit) stays a separate cacheable file, never inlined into the first-screen styles
    assetsInlineLimit: (file) => (file.startsWith(ASSETS_DIR + sep) ? false : undefined),
    rollupOptions: {
      output: {
        // the lobby needs only the engine's messages, card data, looks, art manifest and protocol (engine-core, preloaded);
        // the rules engine itself loads with the game. Left alone, Rollup pulls the whole engine (its modules import
        // each other in cycles) into the entry chunk.
        manualChunks(id) {
          // the expansion schools' code and cards load on demand (wiz-war-pjh.5: packages/client/src/expansions.ts)
          if (/packages\/engine\/src\/(expansions\/|cards\/(hexcraft|chaos|necromancy)\.ts$)|data\/cards\/expansions\//.test(id)) return 'engine-expansions';
          if (/packages\/engine\/src\/(msg|data|look|art|protocol|locale|cardSchema)\.ts$|data\/(cards|boards|art|locales\/engine)\//.test(id)) return 'engine-core';
          if (/packages\/engine\/src\//.test(id)) return 'engine';
        },
      },
    },
  },
  // Dev: the 3D libraries are only imported by the lazily loaded 3D board, so Vite used to discover them late and
  // re-optimise mid-session, leaving modules on two copies of react-three-fiber ("R3F: Hooks can only be used
  // within the Canvas component!", and the board fell back to 2D). Pre-bundle them up front, one copy each.
  optimizeDeps: {
    include: ['three', '@react-three/fiber', '@react-three/drei', 'three/examples/jsm/utils/SkeletonUtils.js', 'three/examples/jsm/environments/RoomEnvironment.js'],
  },
  resolve: {
    dedupe: ['react', 'react-dom', 'three', '@react-three/fiber'],
    // CSS url('/assets/...') (the painted UI kit, the card back): bundled from the repo's assets/ as content-hashed
    // /static/ files, so updated art gets a new URL and the server can cache it forever (wiz-war-830.7.5.13)
    alias: [
      { find: /^\/assets\//, replacement: ASSETS_DIR + '/' },
      // the engine without the expansion schools: they load on demand (wiz-war-pjh.5)
      { find: /^@wizwar\/engine$/, replacement: fileURLToPath(new URL('../engine/src/core.ts', import.meta.url)) },
    ],
  },
  // module workers (both are created with type: 'module'): the sandbox worker loads the expansion code on demand
  worker: { format: 'es', plugins: () => [slimArtManifest()] },
  define: { __APP_VERSION__: JSON.stringify(CLIENT_VERSION) },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
