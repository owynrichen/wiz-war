# Licensing Review Checklist (wiz-war-830.3)

> This is an engineering inventory to support a legal review. It is **not legal
> advice**. Decisions must be made by the project owner, with counsel where
> appropriate, before any public release.

Wiz-War is © Tom Jolly, and the 8th edition is © 2012 Fantasy Flight Publishing,
Inc. "Wiz-War" is a trademark of Tom Jolly.

## Inventory of third-party material in this repository

| # | Material | Location | Origin | Used at runtime? | Notes |
|---|----------|----------|--------|------------------|-------|
| 1 | Card scans (300 PNGs, 13 schools, ~476 MB) | **Removed** (2026-12-03, wiz-war-830.8): art share `wiz-war-art/reference/cards/` | Downloaded from wizwar.net/public/wizwar/ | No: cards are drawn from data; `?cards=scans` loads them from the git-ignored `assets-private/` for private comparison | Removed from the repo and its history |
| 2 | Sector board scans (10 PNGs, ~177 MB) | **Removed** (wiz-war-830.8): art share `wiz-war-art/reference/boards/` | Same source | No: boards use the original art in `assets/boards/original/` | Removed from the repo and its history |
| 3 | Rulebook and FAQ PDFs | **Removed** (wiz-war-830.8): art share `wiz-war-art/reference/rules/` | Same source | No (reference only) | Removed from the repo and its history |
| 4 | Text extracted from the PDFs | **Removed** (wiz-war-830.8): art share `wiz-war-art/reference/rules/pdf_text/` | Derived from #3 | No | Removed from the repo and its history |
| 5 | Card rules text (transcribed) | `data/cards/schools/*.json`, `data/cards/expansions/*.json` (`text` field) | Transcribed from #1 | **Yes**: shown in tooltips and prompts | Verbatim card wording. Decide whether to keep, paraphrase, or license it. |
| 6 | Card names, school names, game terms | `data/cards/...`, client UI | From the game | Yes | Titles and names: check the trademark angle |
| 7 | Board layouts (wall geometry) | `data/boards/sectors.json` | Digitized from #2 | Yes | Layout data, not artwork |
| 8 | Game rules (mechanics) | `packages/engine` | Implemented from #3 | Yes | Implemented in our own code; check whether any wording is copied into the docs |
| 9 | Rules interpretations, examples, and scenarios | `specs/.../rules.md`, `ambiguities.md`, `scenarios/` | Our own writing, citing page numbers | No | Check for quoted passages |
| 10 | "Wiz-War" name, logo-like title | Client header, README, page title | Trademark | Yes | A product name or branding decision is needed |

### Dependency licence check (2026-12-07)

`npx license-checker --summary --excludePrivatePackages` over the full install (377 packages): MIT 274,
Apache-2.0 44, ISC 24, BlueOak-1.0.0 7, BSD-3-Clause 7, BSD-2-Clause 6, MPL-2.0 2, CC-BY-4.0 1,
GPL-3.0-or-later 1, BSD 1, 0BSD 1, MIT* 1. `--production` lists no third-party runtime package outside these
permissive licences. Flagged, none shipped to players:

| Package | Licence | Where | Assessment |
|---------|---------|-------|------------|
| `ffmpeg-static` | GPL-3.0-or-later | `packages/client` devDependency, used only by `tools/audio-process.mjs` and `tools/audio/sa-pick.mjs` to encode audio | Build tool only; the ffmpeg binary is never bundled or served. Only its output (our audio files) ships. OK. |
| `axe-core`, `@axe-core/playwright` | MPL-2.0 | dev, accessibility tests | Not shipped. OK. |
| `caniuse-lite` | CC-BY-4.0 | dev, browserslist data for the build | Not shipped. OK. |
| `webgl-constants` | MIT* (inferred) | runtime, via `@react-three/drei` → `detect-gpu` | MIT per its repository; permissive. OK. |
| `parse-cache-control` | BSD (unversioned) | dev | Permissive. OK. |

Re-run before each public release.

## Questions for the reviewer

1. Is there permission or a license from the rights holders for:
   - a non-commercial or commercial online adaptation?
   - the use of the "Wiz-War" name?
2. If not, which of these do we need?
   - New art (planned)
   - Re-worded card text
   - A different product name
3. Can the original card wording be shown in-game (#5)? Or must it be
   paraphrased? The game logic doesn't depend on the wording.
4. May the PDFs and OCR text (#3, #4) stay in the repository, or must they be
   removed before the repository is made public? Removing them from history
   would need a history rewrite.
5. Is the repository itself public, or will it become public? GitHub hosting
   of #1–#4 counts as distribution.

## Owner decisions (Owyn Richen, project owner, 2026-12-07)

**Context:** Wiz-War online is a **non-commercial fan project**. It is never monetised (no sales, ads, donations
tied to access, or paid tiers). It credits Tom Jolly as the designer and Fantasy Flight Publishing / the
publishers as the rights holders on the About & Credits screen (wiz-war-d05), and shows the fan-project
disclaimer there (unofficial, not affiliated with or endorsed by the rights holders, trademarks belong to their
owners).

1. **Permission / licence (Q1, Q2):** no licence is held. The project goes ahead as an unofficial,
   non-commercial fan adaptation on the terms above. All art is original (scans replaced: every art manifest
   entry is original and approved, wiz-war-830.7, wiz-war-3ku).
2. **Card rules text (#5, Q3): keep it, fully transcribed as-is.** Not paraphrased.
3. **Name and title (#6, #10, Q2): keep the "Wiz-War" name and title**, with the credit and disclaimer above.
4. **Scans, PDFs and OCR text (#1–#4, Q4, Q5):** removed from the repository *and its history*
   (2026-12-03, wiz-war-830.8). They live only on the private art share (`wiz-war-art/reference/`) and are
   copied into git-ignored folders for private comparison (`npm run art:fetch-reference`); they are never
   committed or served. The repository can therefore be public without distributing them.
5. **Rules interpretations and docs (#8, #9):** our own writing, citing page numbers; kept.

If a rights holder objects, the owner will comply (re-word, rename or take down).

## Code licence (Owyn Richen, 2026-12-15, wiz-war-7l1r)

The source code is licensed under **Apache-2.0** (`LICENSE`, `NOTICE`, `"license"` in every `package.json`). Scope
and exclusions are in [LICENSING.md](../../LICENSING.md): art, audio and generated media stay all rights reserved;
the name, the game, and publisher material are not licensed. Open points for the owner:

- Card text is transcribed verbatim (#5) and `data/cards`, `data/boards` follow the publisher's game; they are
  excluded from the grant, but they sit in a repo whose root licence is Apache-2.0. Keep them excluded, or
  paraphrase/replace them before relying on the grant.
- MusicGen output is CC-BY-NC 4.0, so the music can't be offered commercially by anyone; all rights reserved
  does not change that.
- Apache-2.0 allows commercial reuse of the code, while the project is a non-commercial fan project. That's fine
  for code only.

## Release gate

- [x] Decisions on questions 1–5 have been recorded in this file, with the
      owner and date. (Owyn Richen, 2026-12-07, above.)
- [x] Runtime material (#1, #2, #5, #6, #10) is licensed, replaced, or
      re-worded according to those decisions. (#1, #2 replaced by original art; #5, #6, #10 kept by owner
      decision as a credited, non-commercial fan project.)
- [x] Reference-only material (#3, #4) is removed or confirmed permitted. (Removed from repo and history,
      wiz-war-830.8.)
- [x] The open-source dependency licence summary has been checked. (2026-12-07, above: no non-permissive
      runtime dependency.)
