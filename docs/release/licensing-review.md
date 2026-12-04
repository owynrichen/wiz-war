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
| 5 | Card rules text (transcribed) | `data/cards/schools/*.json` (`text` field) | Transcribed from #1 | **Yes**: shown in tooltips and prompts | Verbatim card wording. Decide whether to keep, paraphrase, or license it. |
| 6 | Card names, school names, game terms | `data/cards/...`, client UI | From the game | Yes | Titles and names: check the trademark angle |
| 7 | Board layouts (wall geometry) | `data/boards/sectors.json` | Digitized from #2 | Yes | Layout data, not artwork |
| 8 | Game rules (mechanics) | `packages/engine` | Implemented from #3 | Yes | Implemented in our own code; check whether any wording is copied into the docs |
| 9 | Rules interpretations, examples, and scenarios | `specs/.../rules.md`, `ambiguities.md`, `scenarios/` | Our own writing, citing page numbers | No | Check for quoted passages |
| 10 | "Wiz-War" name, logo-like title | Client header, README, page title | Trademark | Yes | A product name or branding decision is needed |

Our own code depends only on permissively licensed open-source packages:
React, Vite, ws, and Vitest. Run `npx license-checker --summary` at release time
to confirm.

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

## Release gate

- [ ] Decisions on questions 1–5 have been recorded in this file, with the
      owner and date.
- [ ] Runtime material (#1, #2, #5, #6, #10) is licensed, replaced, or
      re-worded according to those decisions.
- [ ] Reference-only material (#3, #4) is removed or confirmed permitted.
- [ ] The open-source dependency licence summary has been checked.
