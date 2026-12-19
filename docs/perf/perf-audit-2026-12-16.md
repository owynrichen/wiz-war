# Performance and download audit, 2026-12-16

Read-only. Production `0.1.0+836.bc2d79f` (https://wizwar.owynrichen.com) measured from this Mac (Seattle edge) with
Playwright Chromium (Metal GPU), a phone-sized viewport (390x844, DPR 2, touch). Each run is one cold context (empty
cache), then the same browser again (warm: HTTP cache and service worker present, guest storage cleared so the lobby
shows). One run per cell, so treat differences under about 30 % as noise. WebKit was not run (the Mac was hot).

## Summary in plain language

- **The first screen is fast and small**: about 0.56 MB on a cold load, usable in 1.3-1.6 s unthrottled and 2.2 s on
  Fast 4G; warm it downloads nothing and is usable in about 1.1 s.
- **The weight is in the game, not the lobby.** Starting a match makes the browser fetch **every 3D model (about
  9.7 MB, 90 files) even in the 2D view**, plus 2-3.5 MB of card art and board images. This runs in the background
  so the 2D board shows after about 1.8 s, but it competes with the game for the phone's connection and data plan.
  The 3D board is not usable until about 5.6-6.9 s (3D chunk, models parsed, shaders compiled), which is the
  slowest thing we measured.
- **Models are already well compressed** (meshopt, quantized, WebP textures). The remaining savings are in *not
  fetching* what the match won't show, in compressing text with brotli, and in audio.
- Rendering telemetry is thin right now (Prometheus lost its history): the last good numbers say frames are fine
  (phones p95 22-33 ms).

## 1. Measurements

### First screen (lobby usable = the Players selector is visible)

| | TTFB | FCP | LCP | usable | bytes |
|---|---|---|---|---|---|
| cold, no throttle | 210-400 ms | 0.44-0.65 s | 1.1-1.3 s | 1.3-1.6 s | 562 KB: JS 192, images 341 (10 files), CSS 13, font 14, HTML 2 |
| warm, no throttle | 115-185 ms | 0.2-0.3 s | 0.76-0.9 s | 1.0-1.1 s | 0 (HTTP cache) + 1.3 KB HTML revalidation |
| cold, Fast 4G + 4x CPU | 160-510 ms | 0.46-1.0 s | 1.4-2.1 s | 1.7-2.2 s | same |
| warm, Fast 4G | 105-150 ms | 0.27-0.29 s | 0.9-1.0 s | 1.2 s | 0 |
| cold, Slow 4G (1.6 Mbps, 300 ms) | 370 ms | 1.28 s | 1.9 s | 2.5 s | JS 124 KB counted by then |

Fast 4G here is 9 Mbps / 150 ms (CDP emulation, 4x CPU slowdown); the numbers are close to unthrottled because
the first screen is small and the service worker plus HTTP cache dominate on warm loads. TTFB is mostly the Cloudflare
edge round trip (HTML is `cf-cache-status: REVALIDATED`, `no-cache`).

### Starting a match against AI (cold unless noted)

| | board shown | fully ready | extra JS | `.glb` | model bytes | image bytes |
|---|---|---|---|---|---|---|
| 2D, no throttle, cold | 1.8 s | 1.8 s | +388 KB (29 files) | 90 requests | 9.74 MB | 2.1 MB (27) |
| 2D, no throttle, warm | 1.9 s | 1.9 s | 0 | 86 (cache) | 0 | 0.9 MB (cards and board art not cached) |
| 2D, Fast 4G, cold | 2.4 s | 2.4 s | 196 KB by then | 13 so far, 0.64 MB (the rest still arriving) | | 0.74 MB so far |
| 2D, Slow 4G, cold | 4.2 s | 4.2 s | 263 KB by then | 10 so far | | 0.36 MB so far |
| 3D, no throttle, cold | 3.4 s (canvas) | **6.9 s** | +558 KB (40 files) | 175 requests | 9.80 MB | 3.5 MB (46) |
| 3D, no throttle, warm | 2.2 s | **5.6 s** | 0 | 175 (cache) | 0 | 1.3 MB |

- The 3D run on Fast 4G hit my 120 s wait limit and was not rerun (heat), so there is **no Fast 4G or Slow 4G number
  for 3D**. Because 2D alone pulls 9.7 MB of models in the background, 3D on a phone connection will take far longer
  than the 6.9 s above; this is the main gap in this audit.
- Throttled "bytes so far" are cut off 1.5 s after the board appears; the background fetch continues after that.
- 3D shows 175 `.glb` requests for 90 files: the 2D/prefetch path and the 3D loader both request each file (the
  second is served from cache, but it is a request each).
- Card illustrations are 90-165 KB each WebP; each opening of a hand pulls several. Board sector art is 580-610 KB
  per sector (about 1.2 MB for two), not cached on the warm run (versioned `?v=` URLs, so they should be: worth a look).

### Headers

- **CDN**: Cloudflare (`server: cloudflare`, `cf-cache-status`). Hashed `/static/*` is `public, max-age=31536000,
  immutable`, a HIT at the edge. HTML, `sw.js`: `no-cache` (revalidated). `site.webmanifest`: 1 day.
- **Compression**: gzip on HTML, JS, CSS, even when the client asks for `br`. The server code has no compression of
  its own, so this is Cloudflare, and brotli is either off for the zone or Cloudflare is not re-compressing the
  origin's output. Models (`.glb`) and audio are sent as-is (already compact).
- **Protocol**: HTTP/2 to the browser (Chromium reports `h2`). HTTP/3 not seen: this Mac's curl has no h3, and
  Chromium didn't upgrade, so Cloudflare's HTTP/3 setting should be checked in the dashboard (not readable here).
- **Models and audio** (`/assets/models/*.glb`, `/assets/audio/*`) are `no-cache` without `?v=`; the game uses the
  `?v=<rev>` form (immutable) and the warm run shows 0 model bytes, so this is fine in practice. Untagged URLs
  (my curl) were a Cloudflare MISS every time.
- **Service worker**: `sw.ts` uses Workbox `precacheAndRoute(self.__WB_MANIFEST)`; I could not read the precache list
  from the built `sw.js` over the wire (no plain `url:` entries), so the precache size is **not measured** here.
- **Document**: `speculation-rules: /cdn-cgi/speculation` header present (Cloudflare's, for prefetch).

### Models inside the files (`assets/models`, 89 files, 10.99 MB)

- 111 textures, **all WebP** (4.41 MB, 40 % of the model bytes); the rest is geometry and animation.
- `EXT_meshopt_compression` on 77 files, `KHR_mesh_quantization` on 89, `EXT_texture_webp` on 59,
  `EXT_mesh_gpu_instancing` on 2. So meshopt is **already done**; Draco is not needed.
- Largest: `wizard.glb` 1.2 MB (fetched per match), `artifacts.glb` 662 KB, `form-werewolf` 560 KB, six `form-*`
  models 390-560 KB, six `creature-*` models 360-500 KB, `guide`/`guide-moon` 400 KB each.
- Budget: 12 MB total (`tools/check-models.mjs`, set 2026-12-11), at 10.99 MB.
- Before the board is usable the 3D plan fetches the essential list (12 board pieces, wizards, objects) first: about
  2 MB (table 217 KB, wizard 1.2 MB, treasure 176 KB, walls and columns about 25-30 KB each); then forms, items and
  the rest while idle (`matchModels.ts`). Essential models p95 was about 240 ms in earlier telemetry.

### Audio and other assets

- `assets/audio`: 28 MB on disk as paired `.m4a` and `.webm` (Opus); one codec is fetched per browser. m4a 8.9 MB and
  webm 6.8 MB for the full set (176 clips, 22 music, 39 sfx, 12 ambience). Bitrates were not inspected (no ffprobe).
- Cards: 20 MB of illustrations (WebP, loaded as shown), boards 5.5 MB, fx 1.6 MB.

## 2. Existing data

- **Bundle budgets** (`tools/check-bundle.mjs`): gzipped, 2D app entry plus preloaded chunks 128 KB (React DOM about
  half), engine core 8 KB, rules engine 66 KB, `Board3D` 110 KB, glTF loader 30 KB; each expansion school is its own
  chunk. The prod first screen sent 192 KB of JS (gzip, all 8 files including the 8 preloaded) of which the entry is
  about 120 KB. Model budget in `check-models.mjs` above.
- **Frames** (live telemetry 2026-12-12, last good): in-game frame p95 phones 22-33 ms; desktop 33-45 ms; long frames
  (over 50 ms) 0.6 % on phones, about 2 % on desktop. LCP p75 0.9-1.9 s. Click-to-board p95 300-470 ms (750 ms for
  `cast`). Phone reply p50 150-190 ms (network), render p50 25-27 ms, p95 32-61 ms (`cast` p95 420 ms).
- **Rendering notes**: a multi-second `Board3D` frame while a hand card is selected in 3D (wiz-war-tk7o, +665);
  WebGL context losses were overcounted (936) before a fix; Loki since 12-08 has 10 context-lost and 3 "3D quality
  dropped to low" logs; auto-drop already exists (adaptive quality, phones start low: no shadows, 1x pixels).
- **Telemetry now** (2026-12-16 re-read): `wizwar_client_*` was empty (Prometheus volume failing); it records again
  since 2026-12-16, so any rendering numbers after this are only hours old. No new frame or phone timings were read
  for this audit. The earlier re-read should happen on or after 2026-12-24.
- Render code already: dpr capped at 2x (1x on low), shadow pass skipped on still boards (`ShadowCache`),
  `frameloop="never"` with its own scheduler, GPU instancing on 2 models, adaptive quality.

## 3. Opportunities, ranked (impact / effort)

Savings are estimates from the numbers above, not measured.

| # | Opportunity | Saves | Effort |
|---|---|---|---|
| 1 | **Stop fetching all 90 models in 2D, and during the lobby.** Fetch only the essential and the match's own models (in 2D these are for the top-down renders: wizards, walls, objects in play); the rest on demand or on Wi-Fi/idle only (check `navigator.connection.saveData` and `effectiveType`). | 6-8 MB of 9.7 MB per match on phones; much less contention for the first board | S-M (`matchModels.ts` already orders them) |
| 2 | **Turn on brotli at Cloudflare** (or serve `.br` from the origin) for HTML, JS, CSS, JSON, SVG. | about 15-20 % of text: 30-40 KB on the first screen, 70-100 KB on a game | S (dashboard) |
| 3 | **Fix the double model request in 3D** (175 requests for 90 files) and make the 3D start parse from one place. | fewer requests, maybe 0.3-0.8 s of 3D readiness (needs a profile) | S-M |
| 4 | **Prefetch the 3D chunk (`Board3D`, `Gltf`, three.js, 558 KB) when the lobby is idle** if the player's setting is 3D, plus the essential models (about 2 MB), once a match is created (waiting room). | 1-3 s of the 3D start on slow links; no bytes saved | S |
| 5 | **Lazy per-school and per-wizard art and models**: forms, creatures, mythology and grimoire models only when the match uses that school or a card in the hand needs it (the plan already ranks them; stop the "rest when idle" tail). | up to 3 MB (forms 2.7 MB, creatures 2.5 MB) | S, rolls into #1 |
| 6 | **Lower the phone's pixel and model cost**: LOD or a "phone" `wizard.glb` (1.2 MB: fewer bones/animations or half-size textures), downsized board and card art at phone width (card art 90-165 KB, board 600 KB). | 0.5-1 MB per match; less GPU memory | M |
| 7 | **Textures to KTX2/Basis (with UASTC/ETC1S)** and merged multi-material props (bead `vv7`). WebP decodes to full RGBA in GPU memory; KTX2 stays compressed, 4-8x smaller on the GPU, but is often *larger* on the wire than WebP. | GPU memory and decode time (maybe 0.2-0.5 s on phones), not download | L (pipeline change) |
| 8 | **Move non-first-screen code out of the entry chunk** (telemetry, diagnostics, PWA registration, install prompt, tutorial hooks) behind a post-paint dynamic import. | 10-25 KB gz, 50-100 ms of main thread on a phone | S-M |
| 9 | **Preact compat** (React DOM is about 60 KB of the 120 KB entry). | about 45 KB gz and 100-150 ms parse on phones; risk with react-three-fiber (it needs React internals, so only for the 2D entry, which is a separate bundle) | L, risky |
| 10 | **Audio: Opus at 48-64 kbps for ambience and music, lazy per school and per scene.** Inspect current bitrates; music-menu and lobby tracks load at start. | 2-4 MB of the 6.8 MB webm set (only if now at 96+ kbps) | S-M |
| 11 | **Fonts and images**: only one font (14 KB) is fetched, so subsetting gives little (about 5 KB). The 10 first-screen images are 341 KB WebP; AVIF could save 20-30 % (70-100 KB) but costs a second encode path. | 70-100 KB | M |
| 12 | **HTTP/3** at Cloudflare (a switch if it's off). | 0-100 ms per connection on lossy mobile links | S |
| 13 | **Service worker**: precache only the shell and first-screen chunks; keep models and art on runtime caching (cache-first, versioned). Read the actual precache size first (not measured here). | depends on the current size (an install on mobile data can dwarf the first load) | S once measured |
| 14 | **Rendering**: dpr cap 1.5 on phones in high quality, `frameloop` on demand when the board is still (the shadow pass already skips), merge multi-material props for fewer draw calls (`vv7`), instance walls and columns. | fewer long frames on mid-range phones; battery | M-L |

Hybrid paint's rendering cost is unknown (no telemetry yet; see the 2026-12-16 live telemetry note).

## 4. Recommended next three

1. **Trim the model fetching (#1, #5, and fix #3).** The biggest, cheapest win: it takes a 2D match from about 12 MB
   to about 4-5 MB, and gives 3D phones the bandwidth for essential models first. Measure with this audit's script
   against Fast 4G for 2D and 3D.
2. **Brotli and HTTP/3 at Cloudflare (#2, #12).** Dashboard settings, no code, immediate and safe to revert.
3. **Prefetch the 3D chunk and essential models during the waiting room, and read the service-worker precache (#4,
   #13).** The 3D board ready time (5.6-6.9 s on a fast link) is the worst number here; most of it is download and
   parse that can overlap the lobby.

Everything else (KTX2, Preact, AVIF) is a second round after these, and after a week of real phone telemetry from
the repaired Prometheus.

## After: models fetched once, only when shown (wiz-war-5aux, kj58, kga7)

Measured the same way (`measure.mjs`, 390x844 DPR 2, one cold then one warm run, no throttle) against a local
production build of the change, so JS and CSS byte counts are uncompressed and **not comparable** with the table above;
the model and request numbers are. Timings were taken on a Mac that was also running other work: noise of 30 % or
more.

| | `.glb` requests | unique files | model bytes | board shown | fully ready |
|---|---|---|---|---|---|
| 2D cold, before | 90 | 90 | 9.74 MB | 1.8 s | 1.8 s |
| **2D cold, after** | **9** | 9 | **1.58 MB** | 6.7 s (local, loaded Mac) | same |
| 2D warm, after | 5 (HTTP cache) | 5 | 0 | 2.1 s | 2.1 s |
| 3D cold, before | 175 | 90 | 9.80 MB | 3.4 s | 6.9 s |
| **3D cold, after** | **46-49** | **46-49** | **3.2 MB** | 3.7 s | 5.2-5.9 s (12.9 s once, machine busy) |
| 3D warm, after | 46-47 | 46-47 | 0 to 6 KB | 2.4 s | 4.1-5.0 s |

- A 2D match now downloads about 1.6 MB of models plus 1.9 MB of card and board images (about 3.5 MB, plus the
  compressed app code of about 0.6 MB): inside the 4-5 MB target (was about 12 MB).
- 3D requests equal the unique files (49 of 49). The 2D board's "6.7 s" is a slow outlier on a hot machine (warm run
  2.1 s) and needs a repeat on a cooler machine before it is compared; the 2D board never waits on model files.
- What changed: the 2D view prefetches nothing (its top-down renders load the models of pieces on the board, one
  promise per URL); the 3D prefetch starts only in 3D, from the waiting room, in idle time, never on Save-Data or 2g,
  and also imports the `Board3D` chunk; the "everything else when idle" tail is gone (`later` is only the match's
  likely pieces); the prefetch and the glTF loader share three's `Cache`, so each file is requested once.
- **Cache versioning was already in place** and is now documented: models and sounds are requested as `?v=<content
  hash>` (art manifest, via `artUrl` and `assetUrl`), served `public, max-age=31536000, immutable`; voice lines have the
  hash in the file name. Untagged URLs stay `no-cache`. The service worker's precache holds only the shell
  (253 entries, 6.2 MB of `/static`, which includes every lazy JS chunk: worth trimming, #13), never models or audio, so
  nothing is cached twice; a changed file gets a new `?v=`, and offline packs list the same `?v=` URLs, so they refresh
  with the release. `check-models` and `check-audio` are unchanged.
- **Cloudflare** (set up by Owyn 2026-12-16; verified `content-encoding: zstd`, `alt-svc: h3`): text is now served
  with zstd (falling back to br, then gzip) over HTTP/3, so opportunities #2 and #12 are done and need no code.

## Method notes and limits

- Playwright with CDP network and 4x CPU throttle only for the "Fast 4G" and "Slow 4G" runs. Slow 4G = 1.6 Mbps down,
  0.75 Mbps up, 300 ms; Fast 4G = 9 Mbps, 150 ms.
- One run per cell, from one machine and one Cloudflare edge; TTFB ranges show the spread of the two to four runs.
- Not measured: WebKit/Safari, 3D on throttled networks, service-worker precache size, audio bitrates, HTTP/3, and
  frames on a real phone. A match was created on prod for each game run (guest, vs AI, nothing else changed).


## After: service-worker precache (#13, wiz-war-vu2z)

Precache before: 257 entries, 6271 KiB. After: 188 entries, 4562 KiB (about 27% smaller). The Workshop, Library, rules,
3D board, Sandbox, reports and similar chunks and the retina/portrait UI art are now runtime-cached (cache-first) and
stored by the core offline pack. The remaining 4.5 MB is mostly the 1 MB shared `textureBudget` chunk (imported by the
2D board and game), the host worker with every school chunk, and the 1x UI art: trimming further means splitting those.
The `offline` e2e (expansions, network cut, resume) passes in Chromium and WebKit.

Follow-up: the "1 MB `textureBudget` chunk" was three.js (about 735 KB, 191 KB gzipped) plus the 3D texture helpers.
The 2D board pulled it in only because `Fx2D.tsx` imported `breathOf` and `BreathShape2D` from `DrakeBreath.tsx`, which
also holds the three.js flame. Those two (and the breath constants) now live in `DrakeBreath2D.tsx`, so the 2D board
and game no longer download any three.js: about 1 MB raw, 190 KB+ gzipped, less on the first 2D match. With three.js,
the glTF decoder, `d4` and `compileFor` also left out of the precache (they are stored by the core offline pack),
the precache is 186 entries and 3540 KiB (from 257 and 6272 KiB). Stale-tab check in Chromium (old build open, new
build deployed): the update prompt appears, Reload lands on the new build, no second prompt.
