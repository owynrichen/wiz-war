# Tasks: Main menu tour (bead `wiz-war-hmf`)

- [x] T001 Client: `menuTourState.ts`, `MenuTour.tsx`, `menuTour.css`, `GuideHighlights.tsx`, Lobby host and `data-tour` names, Settings "Replay menu tour"
- [x] T002 Script and text: `data/tutorial/menu-tour.json`, `tutorial.menuTour.*`
- [x] T003 Voice: `voice-gen --set menu-tour`, `stage`, pending list and manifest entries; review copies on the share
- [x] T004 Tests: `menuTourState.test.ts`; e2e `menu-tour.mjs` (desktop + phone; CI `2d-a11y`, `2d-phone`)
- [x] T005 Docs: tutorial, audio-voice, observability, ci
- [x] T006 Owyn approves the 20 voice lines, then `voice-gen import --set menu-tour` for each guide (wiz-war-hmf stays open for this) (done: all 20 voice entries are approved in `data/art/manifest.json`; `wiz-war-hmf` is closed)
