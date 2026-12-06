# Tasks: Treasure Chest Style (beads `wiz-war-8ew.5.2`)

- [x] T001 Engine: optional `chest` in `WizardLook`, `TREASURE_STYLES`, `defaultChest`, validation/sanitize/random (`packages/engine/src/look.ts`)
- [x] T002 Server: save, validate and default the chest on the profile; copied into seats and match config (`packages/server/src/match.ts`, `store.ts`)
- [x] T003 Client: "Treasure chest" group and chest preview in `LookPicker.tsx`; description in `wizardLook.ts`
- [x] T004 Client: `treasureModel` uses the owner's chosen style, default otherwise (`pieceModels.ts`, `treasureKit.ts`); 2D board marks `data-chest`
- [x] T005 Tests: engine and server `look.test.ts`, client `treasureStyle.test.ts`, `e2e/look.mjs`
- [x] T006 Docs: `docs/architecture/components.md`, `settings.md`
