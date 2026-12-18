# Plan: Card Workshop redesign

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-yi6h`

Nothing here is built until Owyn approves the spec (`wiz-war-yi6h.1`). The plan assumes direction A; B reuses the
same components and only changes the shell (`WorkshopShell` gets a step bar instead of open sections).

## Where things are today

- `packages/client/src/workshop/Workshop.tsx`: the screen, card list, clone browser, `Editor` (fields, traits
  checkboxes, built-in params, energy), `Preview` (card, text, power and expansion notes, issues, `FxPreview`).
- `BlockEditor.tsx` (lazy): target, steps, formulas, item editor; native selects and number fields.
- `FxPicker.tsx` (lazy): In play radios, sounds, `FxPreview` (2D board, lazy `FxStage3D`), `ArtPicker` (`<select>`).
- `SandboxSetup.tsx`, `Sandbox.tsx`: Try it; `packs/ShareDialog`, `packs/ImportDialog`.
- `workshop.css`: three-column grid, phone tabs (`usePhone`).
- Budget (`tools/check-bundle.mjs`): Workshop-*.js + Sandbox-*.js ≤ 15 KB (now about 14.4 KB).

## Components (new, `packages/client/src/workshop/controls/`)

| Component | Role | Used by |
| --- | --- | --- |
| `ToggleChip` | button `aria-pressed`, option A chip | traits, add-step chips |
| `ChipRadio` | radiogroup of chip radios, roving tabindex | effect, art filter |
| `Segmented` | radiogroup, pill, wraps on phones | type, lasts, target, range, formula, preview |
| `Switch` | `role=switch` | Write it for me, creature attack, sandbox set-up |
| `Section` | `<details>`-like disclosure with number, title, summary; focuses its heading | editor sections |
| `ArtGrid` | radiogroup of thumbnails, grid arrow keys | Painting |
| `Swatches` | radiogroup of colours with names | In play colour |

Styles in `workshop/controls.css` (Workshop only) on the emerald tokens; the chip look reuses `--ui-ctl-chip-tab`.
If a later screen needs them, they move to `ui/`.

## Layout

- `WorkshopShell`: columns on desktop, editor | preview on tablet with the list in a sheet, phone single column with
  `MiniCard` strip, `Dock` and sheets (`ui/Dialog` for focus handling). Replaces the phone `Tabs`.
- Editor sections per the spec; section open state kept per card in session storage.
- Validation: `issues` mapped to fields (`aria-invalid`, hint id); one `StatusBadges` with a polite live region.

## Bundle split

The Workshop entry keeps only the shell, card list and Basics. Lazy chunks, each loaded when its section first opens:
`sections-what` (target + steps, today's `BlockEditor`), `sections-look` (Painting + In play, today's `FxPicker`),
`preview` (preview and `FxPreview`, already lazy), `controls` (the shared components, loaded with the first section).
The clone browser moves to its own chunk (it is only shown on Clone). Expected entry: about 11–12 KB. `check-bundle`
gets an entry for `workshop-controls` and the section chunks (each ≤ 6 KB); the 15 KB budget is not raised.

## Testing

- Unit: `Segmented`/`ChipRadio` keyboard (arrows, Home/End, RTL arrows flip), `Switch`, `ArtGrid` navigation.
- e2e `workshop.mjs` and `workshop-blocks.mjs` updated to the new labels/roles; phone run (390×844) and RTL; axe at
  each section; keyboard-only path to Try it.
- `npm run soak:i18n` (pseudo, pseudo-rtl), `rawStrings.test.ts`, `check-bundle`.
- Screenshots to `review/ui/workshop-redesign/built/` for Owyn's sign-off.

## Docs

Update `docs/architecture/card-creator.md` (UI section, chunks, budget) and bump its `Last reviewed:` line and the
README table date in the same change as the build.
