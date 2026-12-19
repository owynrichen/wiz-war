# Asset pipeline

Last reviewed: 2026-12-13

How every non-code asset gets into the game: 3D models, effects, board floors, card art, the UI kit and audio.
All of it is build-time only. Generation runs on the art PC (Blender with the `blendermcp` MCP server, ComfyUI on
an NVIDIA GPU) and moves through the NAS share; the repo receives finished files in `assets/` and entries in
`data/art/manifest.json`, which the server serves as static files. Nothing at runtime talks to the art PC.
Setting the machines up and the art flows step by step: [../art-pipeline.md](../art-pipeline.md). The look:
[../3d-style-guide.md](../3d-style-guide.md). Agents follow the `.opencode/skills/wizwar-*` skills.

Every tool takes the art PC and share addresses from `tools/artpc.mjs` (`COMFY_URL`, `BLENDER_HOST`/`BLENDER_PORT`,
`SHARE_URL`, `SHARE_MOUNT`), overridable by `WIZWAR_*` env vars or an untracked `artpc.local.json` next to it; `npm run art:check-pc`
checks all of them before a job. How the Mac reaches them from anywhere: [remote-access.md](remote-access.md).

```mermaid
flowchart LR
  subgraph artpc[Art PC]
    blender["Blender + blendermcp<br/>tools/blender/*.py"]
    comfy["ComfyUI<br/>card-repaint, Stable Audio,<br/>wizwar_musicgen, ChatterboxTTS nodes"]
  end
  share[("NAS share wiz-war-art/<br/>export/, review/, audio/raw/")]
  subgraph dev[Dev machine]
    sync["npm run art:sync<br/>tools/art-share.mjs"]
    imp["import-illustrations, import-icons,<br/>import-ui-kit.py"]
    audio["tools/audio-process.mjs<br/>tools/audio/music-process.mjs<br/>ffmpeg-static"]
    man["npm run art:manifest"]
  end
  repo[("assets/ models, fx, boards, cards,<br/>tokens, ui, audio<br/>data/art/manifest.json<br/>data/audio/sounds.json")]
  checks{"checks: check-models, check-audio,<br/>check-bundle, art:check,<br/>check-board-floor"}
  blender --> share
  comfy --> share
  share --> sync --> repo
  share --> imp --> repo
  share --> audio --> repo
  repo --> man --> repo
  repo --> checks
  repo -- "docker build, served at /assets" --> game[Game server]
```

## The manifest

`data/art/manifest.json` has one entry per asset with `kind` (`model`, `fx`, `board`, `card`, `illustration`,
`token`, `ui`, `audio`), the file, `source`, `licence`, `status` (placeholder, in-review, approved) and `approval`.
`npm run art:manifest` (`tools/art-manifest.ts`) adds entries for new cards, boards and sounds and keeps the
existing ones' fields. The engine reads it (`artFor` in `engine/src/art.ts`); the client only loads an approved or
in-review model (`modelUrl` in `Model3D.tsx`), otherwise a procedural stand-in. The client never bundles the whole file (wiz-war-czh.29):
`packages/client/src/artManifestView.ts` (applied at build time by `wizwar-art-manifest-index` in
`packages/client/vite.config.ts`) gives the first screen a minimal asset index of the menu's art (ui and non-voice
audio: id, kind, file paths, `from` and `rev`), the rest of that index to a lazy `art-index` chunk that
`packages/client/src/gameArt.ts` adds with `addArt` when the game, board or voice lines load (client code takes
`artFor` and friends from `gameArt.ts`, a test enforces it), every entry without checklists, notes or licences to the
Library and rules (`artLibrary.ts`, the `art-library` chunk), and nothing to the sandbox worker. The `?v=<rev>` URLs
are the same as from the full file. Only the tools and the server read the full manifest. `npm run art:check`
(`tools/art-check.ts --production`) is the release gate: no scanned or unapproved art left. Kits: wizard parts
(`wizard-kit.json`), treasures (`treasure-kit.json`), table artifacts (`artifact-kit.json`), animation clips
(`clips.json`, including the tutorial guide's own clips and visemes under `guide`), board floors and card icons and illustrations.

`tools/credits.mjs` builds `data/credits.json` for the About & Credits screen (`packages/client/src/Credits.tsx`,
wiz-war-d05) from every manifest entry with a `licence` (grouped by credit), the font licences in
`packages/client/src/ui/fonts/` and the runtime packages' licences. Re-run it after adding licensed assets or
dependencies: `packages/client/test/credits.test.ts` fails when the file is out of date or an asset is missing.

## Import safety

wiz-war-czh.13 (an import once deleted 140 voice files, and the checks agreed with the manifest it rewrote).
`tools/asset-guard.mjs` holds the rule: a tool that writes assets or the manifest refuses, before writing anything,
to delete files or drop entries it does not write again, unless run with `--allow-delete`:

- `tools/voice-gen.mjs import` deletes only its own set's files it replaces, and fails if a file or a
  `voice-lines.json` line of its set would go (for example a source folder with lines not voiced).
- `npm run art:manifest` fails when an existing entry would be dropped (its card, sector or sound went away). It
  reads every school in `data/cards/schools/` (Black Cantrip included; `packages/server/test/artManifest.test.ts`
  checks none is missed), and `npx tsx tools/art-manifest.ts --check` reports whether the file is up to date
  without writing it.
- The other writers (`music-gen`, `credits`, `make-share-art`, `art:sync`, icon and illustration imports) only add
  or overwrite files.

In CI the `plan` job runs `node tools/asset-guard.mjs` against the base: removing an approved manifest entry or an
approved asset's file fails unless the PR has the `asset-delete` label or a commit has an `Asset-Delete: <reason>`
trailer. `packages/server/test/assetGuard.test.ts` reproduces the 140-file import and checks every line in
`data/audio/voice-lines.json` has its files.

## Publisher reference material (not in git)

The published card scans, sector board scans and official rules/FAQ PDFs (with their text extracts) are
copyrighted and live only on the art share, in `wiz-war-art/reference/` (`cards/<School>/`, `boards/`, `rules/`);
they were removed from the repo and its history (wiz-war-830.8). `npm run art:fetch-reference`
(`tools/art-fetch-reference.mjs`, share path from `tools/artpc.mjs`) copies them into the git-ignored
`assets-private/` (cards, boards) and `reference-private/rules/`. The game server and the Vite dev server serve
`/assets/*` from `assets/` first, then `assets-private/`, so `?cards=scans` works on a developer's machine; without
them the client falls back to the drawn cards (`drawnCards()` in `CardFace.tsx`). Nothing else (the Library, the
Rules, `npm run art:check`, the tests and CI) needs them.

## Cache-busting

Every served asset URL changes when its file does, so updated art is never served stale:

- Art looked up through the manifest (`artUrl`, and `assetUrl` for files such as audio by path) carries
  `?v=<rev>`, the entry's content hash written by `npm run art:manifest`.
- Art referenced from CSS (the UI kit, the card back) and the card icons (`import.meta.glob` in `cardRender.ts`) are
  bundled by Vite as content-hashed files under `/static/`.
- The server sends `Cache-Control: public, max-age=31536000, immutable` for `/static/` and for `/assets/` URLs with
  `?v=`, and for art whose file name carries its content hash (`name-<10 hex>.ext`, the voice lines), and `no-cache`
  with an `ETag` (304 when unchanged) for everything else, including `index.html` and untagged art URLs such as a bare
  `/assets/models/artifacts.glb` (the client never requests those: `assetUrl` adds `?v=`). A changed model gets a
  new rev, so a new URL; `tools/check-models.mjs` fails when a rev doesn't match its file. Cloudflare caches the
  immutable responses at the edge (`cf-cache-status: HIT` on repeat); `.glb` files are meshopt-compressed and
  served without `Content-Encoding` (gzip saves about 10%). There is no service worker. See
  [overview.md](overview.md#build-and-release).

## Link previews and icons

`packages/client/index.html` carries the Open Graph / Twitter card tags, theme colours, icons and the web app
manifest (wiz-war-op7). They are English only, since crawlers read them before any script runs, and `og:locale`
names the language. The share image (`og-image.jpg`, 1200x630, under 300 KB) and the icons live in
`packages/client/public/`, made by `node tools/make-share-art.mjs` (ImageMagick) from the approved painted title
over the menu background. The manifest tracks the image as `ui:share-image` until Owyn approves it. Vite copies them
to the build root. The server sends them with `public, max-age=86400` so crawlers and Cloudflare can cache them,
and `robots.txt` allows everything. Messaging apps cache a preview per URL, so test a new image with a fresh
query string such as `?v=2`. `packages/client/test/sharePreview.test.ts` checks the tags, sizes and files.

## Flows

| Asset | Made with | Into the repo | Check |
|---|---|---|---|
| Models (pieces, walls, doors, table, props, artifacts) | `tools/blender/*.py` via blendermcp, `gltf-transform optimize` (meshopt) | `npm run art:sync -- models` → `assets/models/` | `tools/check-models.mjs`: exists, glTF binary, per-kind size budget (wizards and table 1.5 MB, artifacts 1 MB, walls, doors, items 256 KB, creatures 512 KB, default 512 KB; 12 MB total), wizards carry every required clip from `clips.json`; the tutorial guide (`guide.glb`, `tools/blender/guide.py` and `guide_bake.py`, 1.5 MB) carries every `clips.json` `guide` clip and a `viseme-<name>` shape key per mouth shape |
| Effects (flipbooks, fx models) | `tools/blender/fx_*.py` | `art:sync -- fx` → `assets/fx/` | `check-models.mjs`; review in the Library ([../fx-audit.md](../fx-audit.md)) |
| Sector board floors | Blender renders (`tools/blender/board_floors.py`, `data/art/board-floors.json`) repainted in ComfyUI | `art:sync -- boards` | `tools/check-board-floor.mjs <sector> <png>`: doors show sills, no wall grew one |
| Card illustrations | staged in Blender (`card_scenes.py`), repainted with `tools/paint-cards.mjs` (ComfyUI `card-repaint`), picked in `npm run art:pick` | `tools/import-illustrations.mjs` → WebP | manifest status; `e2e/cards.mjs` (every card fits, snapshots) |
| Card icons, seals, back | `tools/icon-bases.mjs`, `tools/paint-icons.mjs` | `tools/import-icons.mjs` (cut out with `tools/cutout.py`) | manifest |
| UI kit | ComfyUI `card-repaint` from rough layouts | `tools/import-ui-kit.py` → `assets/ui/` | [ui-design-system.md](ui-design-system.md) |
| Sound effects | Kenney CC0 + procedural ffmpeg + Stable Audio Open in ComfyUI (`tools/audio/stable-audio.mjs`, `sa-pick.mjs`) | `node tools/audio-process.mjs build` → sprite sheets in `assets/audio/`, `data/audio/sounds.json` | `tools/check-audio.mjs` |
| Tutorial voice | Native ChatterboxTTS node in ComfyUI cloning public-domain LibriVox reference clips (`tools/audio/voice-refs.mjs`, `tools/voice-gen.mjs`, see the [voice acting pipeline](audio-voice.md#voice-acting-pipeline): ComfyUI-ChatterboxTTS 2.0.6, `chatterbox-tts.api.json` / `chatterbox-mtl-tts.api.json`) | `voice-gen.mjs run` → Opus, AAC and lip-sync JSON (amplitude envelope) per line on the share (`audio/voice/`); into `assets/` once a voice is chosen | `tools/audio/voice-lines.mjs` tests |
| Music | MusicGen in ComfyUI through `tools/comfyui/wizwar_musicgen` (`tools/audio/music-batch.mjs`, `tools/music-gen.mjs`) | `node tools/audio/music-process.mjs pick` and `build` → loops, tension layers, stingers | `tools/check-audio.mjs` |

Card stagings can run as a batch: `tools/blender/card_job.py` (a timer job, `JOBS = [[card, variant], ...]`) empties
the file on one tick and stages and renders each card on the next. They read and write the share (`Y:`) directly; the art PC maps it with persistent credentials (since 2026-12-11), so
the fallback should rarely be needed. If `Y:` is ever offline, the same scripts can run from a local root (`SHARE` set to a folder inside
ComfyUI's input directory): files go up with ComfyUI's `/upload/image` and come back with `/view?type=input`, then are copied to the share from the Mac.

Other Blender jobs that open a file first use `tools/blender/file_job.py` (`BLEND`, `SCRIPTS`, `ARGS`); the tutors' clip
review renders (stills and front and three-quarter frames joined into MP4s on the Mac) are
`tools/blender/guide_clip_review.py`; `tools/blender/beard_check.py` counts the Star sage's beard vertices behind the robe
(or hands) on every frame of every clip, the check behind the wiz-war-0qpu fix (`beard_reshape.py`, `beard_tune.py`,
`beard_offenders.py`).

Bestial Forces creatures (`creature-<kind>`) are built in stages, each approved by Owyn: `mythology_models.py` (one
connected remeshed body per creature, clothes and props on it), `mythology_bake.py` (the `detail_bake.py` shade and
normal atlas; the Genie's smoke a translucent colour-attribute gradient), `mythology_rig.py` (a small armature, automatic
weights for soft parts and whole-bone binding for rigid ones, the `clips.json` `creature` clips written as rotations
about world axes; secondary bones for follow-through, and the Minotaur's labrys on its own bone held by a keyed
Child Of constraint, which the glTF exporter bakes when it samples the clips) and `relic_export.py` (the relics as `item-mythology-<card>` dropped items). After `optimize`, the
creatures' normal maps are resized to 512² (`gltf-transform resize --pattern "*normal*"`) to stay under the 512 KB cap;
`check-models.mjs` checks each creature carries the required creature clips.

ComfyUI jobs are driven over its HTTP API one at a time (each client waits for an idle `/queue`, so the 8 GB GPU is
never shared): `tools/comfy.mjs` for image workflows (`tools/comfy/workflows/*.api.json`, node ids in
`tools/comfy/comfy.json`), `tools/audio/stable-audio.mjs` for sound, `tools/music-gen.mjs` for music, `tools/voice-gen.mjs` for the tutorial voice. Install scripts for the art PC:
`tools/install-audio-models.ps1`, `install-musicgen.ps1`, `install-musicgen-node.ps1`. The voice uses the registry's
ComfyUI-ChatterboxTTS node (installed with ComfyUI-Manager); our own `wizwar_tts` node was removed on 2026-12-07
([audio-voice.md](audio-voice.md#removed-the-custom-wizwar_tts-node-2026-12-07)).
Seeds are fixed and picks are recorded in the repo (`card-illustrations.json`, `sfx-sa.mjs` `PICKS`,
`sfx-batch2-picks.json`, `music-picks.json`), so results can be rebuilt. Review pages are written to the share's
`review/` folder.

## Audio processing

Details in [audio.md](audio.md); in short:

- `tools/audio-process.mjs [fetch|raw|build|review|sa-review|natural-review|batch2-review]` mixes each sprite from
  its recipe (`tools/audio/sfx-batch1.mjs`, `sfx-batch2.mjs`, Stable Audio picks), masters it (trim, fades, a shared
  room reverb, loudness per recipe, -2 dBFS limiter), packs sheets (mono for positional sounds) and encodes Opus
  `.webm` and AAC `.m4a` with an offsets JSON.
- `tools/audio/music-process.mjs` finds tempo and a seamless whole-bar loop, crossfades the seam, cuts each tension
  layer to its base's length, normalises to -18 LUFS and encodes both formats.
- `tools/check-audio.mjs` (CI): every sheet and track exists with an offsets file and a manifest entry, real sounds
  have both formats, and budgets hold (512 KB a sheet, 3 MB a track, 24 MB in total).
- `tools/voice-gen.mjs` trims each voice line, de-esses, normalises to -16 LUFS, encodes both formats and writes a
  lip-sync JSON ([audio-voice.md](audio-voice.md)).
- Licences: Kenney CC0; Chatterbox, Whisper (MIT) and Parler-TTS (Apache-2.0); Stable Audio Open (Stability AI Community License) and MusicGen weights (CC-BY-NC 4.0) are
  acceptable because the game is never monetised. Each sheet and track records its licence and sources.

## Client-side budgets

The client's own bundle budgets (`tools/check-bundle.mjs`) and the 3D runtime budgets (`e2e/perf3d.mjs`) are in
[overview.md](overview.md#bundles-and-lazy-chunks) and [rendering-3d.md](rendering-3d.md#measurements-and-budgets-wiz-war-8ew47).

## README screenshots

`tools/readme-shots.mjs` regenerates the README's screenshots in `docs/images/` (menu, 3D and 2D game, tutorial,
Library card, model and voice pages, rules, phone, and the Card Workshop on desktop and phone): it starts its own
servers with the fixed `camera-scenario.json` start (and `creature-scenario.json`, seed `creatures`, for the 3D shot,
which turns Bestial Forces on and summons Grendel), drives Playwright at default settings (the 3D shot clicks the
board square through the `?debug3d` camera projection; the Library shots wait for
every image to decode and the page to settle), and encodes each shot as WebP with `cwebp` (at most 1600 px wide, about
150 KB each, under 1 MB in total). Only our own art appears: drawn cards, original illustrations and models, never
`?cards=scans`.
