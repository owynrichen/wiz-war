# Licensing

Decided by Owyn Richen, 2026-12-15 (wiz-war-7l1r). See also [docs/release/licensing-review.md](docs/release/licensing-review.md).

## Source code: Apache-2.0

The source code is © 2026 Owyn Richen, under the [Apache License 2.0](LICENSE) (permissive, with a patent grant).
This covers `packages/`, `tools/`, `scripts/`, `deploy/`, tests, build config and the docs. Files have no per-file
headers; `LICENSE` and `NOTICE` apply to the whole repository except what is listed below.

## Not covered by Apache-2.0

- **Art, audio and generated media: all rights reserved.** `assets/`, `art-source/`, `data/art/`, sound sheets, music,
  voices, and review media. Some of it also carries third-party terms (for example Kenney CC0 packs; MusicGen
  CC-BY-NC 4.0 output; LibriVox-derived voices), listed per asset in [data/credits.json](data/credits.json). Those
  terms apply in addition. Don't reuse these files without permission.
- **The "Wiz-War" name, trademarks, and the game itself.** Wiz-War was designed by Tom Jolly; the 2012 edition and
  expansions belong to their rights holders (Fantasy Flight Publishing and others). This is an unofficial,
  non-commercial fan project with no endorsement. Card text and game data under `data/cards/` and `data/boards/`
  follow the game and are not licensed by this project; this licence grants no rights to them.
- **Publisher reference material** (card and board scans, rulebook and FAQ PDFs) is never in the repository. It stays
  on the private art share and in git-ignored folders.

## Third-party notices

- Fonts: Cinzel and Cinzel Decorative (Natanael Gama), and Alegreya SC (The Alegreya Project Authors), under the SIL
  Open Font License 1.1. They stay under the OFL: they must keep their copyright and licence notice, and may not be
  sold on their own.
- Audio and other credits: [data/credits.json](data/credits.json), built by `node tools/credits.mjs`, shown on the
  **About & Credits** screen (`/credits`), with the runtime packages and their licences.
