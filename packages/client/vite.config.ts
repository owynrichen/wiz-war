import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { getVersion } from '../../scripts/version.mjs';
import type { ArtManifest } from '../engine/src/art';
import { artManifestView, viewForImport } from './src/artManifestView';

const LAZY_NAMES = [
  'Board3D',
  'Pieces3D',
  'Gltf',
  'GltfInstances',
  'DiceRoll3D',
  'FxStage3D',
  'LibraryPreview3D',
  'topDown',
  'PaintPass',
  'RoomEnvironment',
  'react-three-fiber.esm',
  'three.module',
  'events-e51d7528.esm',
  'd4',
  'compileFor',
  'gltfDecode',
  'Preview',
  'BoardDebug',
  'MenuTour',
  'meshopt.worker',
  'modelPrep',
  'useAnimations',
  'Library',
  'libraryText',
  'art-library',
  'Rules',
  'RulesFigures',
  'rulesData',
  'referenceScreen',
  'en.tutorial',
  'Workshop',
  'BlockEditor',
  'Editor',
  'Gallery',
  'ImportDialog',
  'PackPreview',
  'MatchPackPreview',
  'PackModeration',
  'ReportsAdmin',
  'CustomCardsField',
  'cardCheck',
  'FxPicker',
  'Sandbox',
  'SandboxSetup',
  'sandbox.worker',
  'Replay',
  'GuideWizard',
  'GuidePicker',
  'LookPicker',
];
// retina and portrait variants of the UI art are fetched by the device that uses them (and by the offline download)
const LAZY_ART = '[^/]*(@2x|portrait)[^/]*\\.webp';
const LAZY_CHUNKS = new RegExp(`^(${LAZY_ART})$|^(${LAZY_NAMES.map((n) => n.replace(/\./g, '\\.')).join('|')})-[A-Za-z0-9_-]{8}\\.(js|css)$`);
const LAZY_GLOBS = ['static/*@2x*.webp', 'static/*portrait*.webp'].concat(LAZY_NAMES.map((n) => `static/${n}-????????.{js,css}`));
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

/** The art manifest's bundled views (wiz-war-czh.29, src/artManifestView.ts): never the whole file. */
function artManifestIndex(mode: 'client' | 'worker'): Plugin {
  return {
    name: 'wizwar-art-manifest-index',
    enforce: 'pre',
    transform(code, id) {
      const [file, query] = id.replace(/\\/g, '/').split('?');
      if (!file.endsWith('/data/art/manifest.json')) return null;
      const view = artManifestView(JSON.parse(code) as ArtManifest, viewForImport(query, mode === 'worker'));
      return { code: `export default ${JSON.stringify(view)};`, map: null, moduleType: 'js' };
    },
  };
}

/**
 * The locale files' `_doc` notes are for translators: i18n.ts and msg.ts skip every `_` key, so they are left out of
 * the bundles (wiz-war-czh.29).
 */
function localeDocs(): Plugin {
  return {
    name: 'wizwar-locale-docs',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/data\/locales\/(engine\/)?[^/]+\.json$/.test(id.replace(/\\/g, '/'))) return null;
      const messages = JSON.parse(code) as Record<string, unknown>;
      const kept = Object.fromEntries(Object.entries(messages).filter(([k]) => !k.startsWith('_')));
      return { code: `export default ${JSON.stringify(kept)};`, map: null, moduleType: 'js' };
    },
  };
}

const SCHOOL_RE =
  /packages\/engine\/src\/(?:cards|expansions\/schools)\/(hexcraft|chaos|necromancy|mythology|totem|draconic|grimoire)\.ts$|data\/cards\/expansions\/(hexcraft|chaos|necromancy|mythology|totem|draconic|grimoire)\.json|data\/locales\/engine\/en\.(grimoire)\.json/;

/** [chunk name, test on the module id], first match wins (see the comment in build.rolldownOptions). */
const chunkRules: Array<[string, (id: string) => boolean]> = [
  ['art-library', (id) => /data\/art\/manifest\.json\?library/.test(id)],
  ['art-index', (id) => /data\/art\/manifest\.json\?game/.test(id)],
  // each expansion school's code and cards load on demand, one chunk per school, with its expansion's shared
  // code in one more: the hexes (engine-malefic), the creature system (engine-bestial) (wiz-war-pjh.5:
  // packages/client/src/expansions.ts)
  ...['hexcraft', 'chaos', 'necromancy', 'mythology', 'totem', 'draconic', 'grimoire'].map((school): [string, (id: string) => boolean] => [
    `engine-${school}`,
    (id) => {
      const m = SCHOOL_RE.exec(id);
      return (m?.[1] ?? m?.[2] ?? m?.[3]) === school;
    },
  ]),
  ['engine-bestial', (id) => /packages\/engine\/src\/(creatures|creatureCards|expansions\/(bestial|bestialCore))\.ts$|data\/locales\/engine\/en\.creatures\.json/.test(id)],
  ['engine-malefic', (id) => /packages\/engine\/src\/expansions\//.test(id)],
  // the lobby needs only the engine's school names, looks, art manifest, protocol and server messages (engine-core,
  // preloaded); the cards' data and the engine's messages (engine-text) and the rules engine itself load with the
  // game, so the whole engine (its modules import each other in cycles) stays out of the entry chunk
  ['engine-core', (id) => /packages\/engine\/src\/(msgFormat|schools|look|art|protocol|viewPatch|locale|cardSchema)\.ts$|data\/art\/|data\/locales\/engine\/en\.server\.json/.test(id)],
  ['engine-text', (id) => /packages\/engine\/src\/(msg|data)\.ts$|data\/(cards|boards|locales\/engine)\//.test(id)],
  ['engine-rules', (id) => /packages\/engine\/src\//.test(id)],
];

export default defineConfig({
  plugins: [
    react(),
    devAssets(),
    artManifestIndex('client'),
    localeDocs(),
    {
      // dist/version.json: lets the server report which client build it is serving
      name: 'wizwar-version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: CLIENT_VERSION }) });
      },
    },
    // the service worker (specs/017-offline-play): our src/sw.ts with the app shell's file list injected (Workbox
    // injectManifest), served as /sw.js; registered by src/offline/pwa.ts, the manifest is public/site.webmanifest
    // /static/lazy-chunks.json: the lazy chunks left out of the precache, so "Download for offline" can store them
    {
      name: 'wizwar-lazy-chunks',
      generateBundle(_o, bundle) {
        const files = Object.keys(bundle).filter((f) => LAZY_CHUNKS.test(f.replace(/^static\//, '')));
        this.emitFile({ type: 'asset', fileName: 'static/lazy-chunks.json', source: JSON.stringify(files.map((f) => `/${f}`).sort()) });
      },
    },
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      manifest: false,
      injectManifest: {
        // the Workshop, Library, rules, 3D board and other rarely used chunks are fetched when first opened (runtime cache
        // in sw.ts) or stored by the offline download (src/offline/packs.ts); the host worker's school chunks stay
        globIgnores: ['static/lazy-chunks.json'].concat(LAZY_GLOBS),
        globPatterns: ['index.html', 'site.webmanifest', 'favicon.ico', 'icons/*.png', 'static/**/*.{js,css,woff2,webp,png,svg,json}'],
        // the hashed /static/ files are their own revision
        dontCacheBustURLsMatching: /^static\//,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  build: {
    assetsDir: 'static',
    // art bundled from CSS (the UI kit) stays a separate cacheable file, never inlined into the first-screen styles
    assetsInlineLimit: (file) => (file.startsWith(ASSETS_DIR + sep) ? false : undefined),
    rolldownOptions: {
      output: {
        // the lobby needs only the engine's school names, looks, art manifest, protocol and server messages (engine-core,
        // preloaded); the cards' data and the engine's messages (engine-text) and the rules engine itself load with the
        // game. Left alone, Rollup pulls the whole engine (its modules import each other in cycles) into the entry chunk.
        codeSplitting: {
          groups: [
            // first match wins: each group's test gets the module id, a higher priority is tried first
            ...chunkRules.map(([name, test], i) => ({ name, test, priority: chunkRules.length - i, includeDependenciesRecursively: false })),
          ],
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
  worker: { format: 'es', plugins: () => [artManifestIndex('worker'), localeDocs()] },
  define: { __APP_VERSION__: JSON.stringify(CLIENT_VERSION) },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
