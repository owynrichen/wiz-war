# Plan: Card Workshop improvements

**Spec**: [spec.md](spec.md) · **Tasks**: [tasks.md](tasks.md) · **Bead**: `wiz-war-1ve4`

## Where things are today

- **Sandbox**: `packages/client/src/workshop/Sandbox.tsx` runs a local match from `sandboxGame.ts` (`sandboxConfig`)
  on the normal game screen; the AI is `sandbox.worker.ts` (rebuilds the match from config + actions, 1.5 s budget).
  `wiz-war-6hqg` fixed the stalled AI turn (an effect cleared its own timeout), added the last-legal-action fallback
  and visible worker errors.
- **Effects**: `spellFxData.ts` maps a cast event to cues by card slug (`BY_CARD`, `OWN_EFFECT`), with colours from
  `SCHOOL_FX`/`COLOR`; `SpellFx.tsx` (3D) and `Fx2D.tsx` (2D) draw them; `sfx.ts` picks sounds (`castSound` by school,
  `EFFECT_SOUND`, projectile families). A custom card's id (`u-…`) matches nothing, so it only gets the cast circle
  and a target mark.
- **Markers**: hexes draw their model from above (`Board.tsx` `hex-marker`), objects their models, a custom global
  effect a fixed wash (`board-global-<rule>`).
- **Pack**: `CustomCard` in `packages/engine/src/custom/schema.ts`; `PACK_SCHEMA = 'wizwar-pack@1'`, `INTERPRETER = 4`
  gates newer features (`needsV2..V4`).

## Data model

```ts
// CustomCard gains one optional field (interpreter 5)
fx?: {
  effect?: FxKind;            // 'projectile-bolt' | 'projectile-orb' | 'projectile-darts' | 'beam' | 'burst' |
                              // 'aura' | 'mark' | 'cloud' | 'edge-flash' | 'shield' | 'drain' | 'none'
  color?: { school: School } | { tint: PaletteId } | { custom: string };   // '#rrggbb'; default: the card's school
  castSound?: SoundId;        // from CAST_SOUNDS (subset of sfx.ts SOUNDS), default: the school's
  impactSound?: SoundId | 'none';
  marker?: MarkerId;          // objects / hexes / global effects only
  wash?: { tint: PaletteId } | { custom: string };   // global effects: the board wash's colour
};
```

- `FxKind`, `PaletteId`, `CAST_SOUNDS`, `IMPACT_SOUNDS` and `MarkerId` are **closed lists in the engine**
  (`packages/engine/src/custom/fx.ts`, data only, ~1 KB) so the server validates without the client's art code.
- Each `FxKind` maps in the client to an existing effect of the toolkit: `projectile-bolt` to the painted projectile
  (Fireball/Lightning family by colour), `beam` to Mental Force's, `burst` to Globe of Pain's, `aura` to Fire
  Cloak/Ward, `drain` to Thought Steal's two-point cue, `cloud` to Dust Cloud, `edge-flash` to Wall Smash, etc. No new
  shaders in phase 1.
- `toCardData` copies `fx` onto the `CardDef` (`def.fx`); `spellCues` and `soundsFor` read `def.fx` first, then the
  base card's (clones, via `clonedFrom`), then today's defaults. One change in each, covered by unit tests.
- **Versioning**: `INTERPRETER` 4 to 5, `needsV5(card) = !!card.fx`; a pack with `fx` and interpreter < 5 is refused.
  Old clients ignore `fx`. `PROTOCOL_VERSION` stays 4. Replays: the pack is in the match config already.

## "Try it"

- **Result panel**: the sandbox diffs the view before and after each of the human's casts (and the counters it
  triggers): life, statuses/effects (`view.effects`), board objects and edges, hands, energy. The engine log events
  since the cast are highlighted in the Chronicle (`data-highlight`). Lines are `t('workshop.result.*', params)`.
  Lazy chunk `SandboxResult-*.js`.
- **Reset / Cast again**: the sandbox already rebuilds from config + moves, so Reset is `moves = []`; "Cast again"
  replays moves up to the cast and puts the card back in hand (re-applies the same scenario with the edited card).
- **Set-ups**: `sandboxConfig(card, names, seed, setup)` places the wizards via the scenario's positions (as the
  tutorial and e2e scenarios do), gives energy cards and a speed status, and `first: HUMAN`. Set-ups are a sandbox-only
  `MatchConfig.scenario`, already supported by the engine.
- **AI**: budget 400 ms per action, 150 ms between actions, "Skip their turn" (the AI ends its turn: `endMoveCast` and
  `draw 0`); the worker stays, with the 20 s watchdog from 6hqg.
- **Errors**: one `SandboxError` surface (toast for rule errors, panel for broken card/worker), with a "Copy details"
  button for bug reports (`/report` already takes text).

## Effect pickers and previews

- **Pickers** in the editor's new **"In play"** section (a lazy `FxPicker-*.js`): radio cards for the effect, a
  swatch radio group for the colour, two sound lists with play buttons (reusing `SoundPreview` from the Library), and
  the marker list (shown only when the card creates an object, hex or global effect).
- **Colour**: the 16 palette swatches first, then a native `<input type="color">`; a custom colour is checked
  against the board's sector tones (WCAG contrast under 3:1 warns) and against the other palette colours under
  simulated protanopia, deuteranopia and tritanopia (too close warns). Warnings are text, not colour only.
- **Art picker grouped by effect** (`wiz-war-1ve4.1`): `ILLUSTRATIONS_BY_EFFECT: Record<FxKind, string[]>` (client
  data) lists each effect's illustrations; until the new paintings land, existing illustrations stand in (for
  example `projectile-bolt`: Fireball, Lightning Bolt, Zot!). The illustration picker shows "Suggested for
  <effect>" first, then the rest grouped by effect, then the other base illustrations. The art agent adds its
  paintings by appending ids to the lists.
- **Preview**: the card preview gets a "Play effect" button that runs the cue on a tiny 2D board (`Fx2D`, already
  lazy; a 3D vignette with the 3D view setting, reusing `LibraryPreview3D`). Reduced motion: a still and a caption.
- **Sandbox**: the real board plays the chosen effect, so nothing extra.

## Constraints

| Constraint | How |
| --- | --- |
| Bundles | New code in lazy chunks (`FxPicker`, `SandboxResult`); engine lists ~1 KB in the worker (71.8/75 KB). Workshop chunk 13.5 KB after WS-1 (decision 8) |
| Phone | Pickers in the Edit tab, preview in the Preview tab; result panel as a bottom sheet over the HUD; e2e at 390 x 844 |
| a11y | Radio groups, named swatches ("Elemental orange"), live region for results, axe in e2e |
| Localization | `en.workshop.json` keys; effect and sound names localized; `soak:i18n` pseudo and RTL |
| Versioning | Interpreter 5; old servers refuse, old clients fall back; golden pack tests |
| Moderation | Closed lists only; no uploads; a custom colour is a validated `#rrggbb`, with contrast and colour-blind warnings in the editor (not a refusal) |
| Docs | `card-creator.md` (data model, sandbox), `audio.md` (sounds by id from packs), Mermaid validated |

## Phases and estimates

| Phase | What | Estimate |
| --- | --- | --- |
| 0 | Done: `wiz-war-6hqg` AI turn fix, visible worker errors, 3-cycle e2e | done |
| 1 | "Try it": result panel, reset/cast again, set-ups, quick AI with skip, error surface | 4-5 d |
| 2 | Data: `fx` schema, closed lists, validation, interpreter 5, clones inherit; `spellCues`/`soundsFor` read it | 2-3 d |
| 3 | Pickers and live preview (effect, colour, sounds), phone and a11y | 3-4 d |
| 4 | Board markers for objects, hexes, global effects (2D and 3D) | 2-3 d |
| 5 | Verification: replays, another player, old client, budgets, `soak:i18n`, docs | 1-2 d |

Total about 12-17 days. Phases 1 and 2 can run in parallel; 3 and 4 need 2.
