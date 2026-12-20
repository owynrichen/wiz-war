# Card creator (draft)

Last reviewed: 2026-12-20

**Status: phases 0 to 5 are built (phase 4: [phase-4-plan.md](../../specs/012-card-creator/phase-4-plan.md), with its results).** Spec and plan:
[specs/012-card-creator/](../../specs/012-card-creator/spec.md) (bead `wiz-war-830.7.11`).

## Built so far

| Piece | Where |
|---|---|
| Schema `wizwar-card@1` / `wizwar-pack@1`, limits, `validateCustomCard`, `validatePack`, `cloneCard`, `installCustomCards` | `packages/engine/src/custom/schema.ts` |
| Changeable numbers of sealed clones (`BUILTIN_PARAMS`) read by base code through `num()` | `packages/engine/src/custom/params.ts`, `cards/*.ts` |
| Match config `customCards` (host's deck mode), deck building, id-keyed `implKey` | `state.ts`, `registry.ts`, `types.ts` |
| Card faces of custom cards: author's text or generated text, "Custom" or violet "Variant" badge, per-content cache | `packages/client/src/cardRender.ts`, `i18n.ts` (`setCustomCardText`) |
| Card Workshop screen (`/workshop`, main menu): drafts, clone browser, editor, live preview, validation, phone tabs | `packages/client/src/workshop/Workshop.tsx`, `workshop.css`, `data/locales/en.workshop.json` |
| Drafts in IndexedDB `wizwar-workshop` (memory without it) | `packages/client/src/workshop/drafts.ts` |
| "Write it for me": the original's text in the reader's language with the changed numbers | `packages/client/src/workshop/customCards.ts` |
| Sandbox: a local match (`sandboxConfig`: the card added to the deck, two in hand with energy, first turn) on the normal game screen; the AI in a Web Worker that rebuilds the match from config + actions. An AI move the engine refuses (or none) falls back to its last legal action, like the server's AI seats; a worker that fails to load, errors or stays silent for 60 s stops the sandbox with its message shown (wiz-war-6hqg). Test bench (specs/016-workshop-improvements WS-1): set-ups place the wizard next to, in sight of, far from or behind a wall from the opponent and deal energy and the Speedstone, and a calm opponent that starts holding only energy so it can't counter the first spell (`SandboxSetup.tsx`, `calm`, lazy; the `workshopBlocks` e2e suites use it to stay deterministic); "What your card did" diffs the match from a snapshot before the cast and highlights the Chronicle lines since (`castResult.ts`, `SandboxResult.tsx`, lazy); Reset and Cast again rebuild from config + the moves before the cast; the AI has 400 ms a move and "Skip their turn" makes it pass and end its turn | `packages/client/src/workshop/Sandbox.tsx`, `sandboxGame.ts`, `sandbox.worker.ts`, `SandboxSetup.tsx`, `SandboxResult.tsx`, `castResult.ts`, `snapshot.ts` |
| Building blocks: schema and validation (target, up to 8 steps, `if` depth 2, formulas, limits). Format v2 (`INTERPRETER` 2, phase 4.6): items (modifiers, up to two uses), area targets, the wider statuses with tokens, damage over time; a pack using them must declare interpreter 2, so a server on interpreter 1 refuses it (`needsV2`). Format v3 (`INTERPRETER` 3, specs/013-malefic-curses MC-1.3): the steps `discard`, `moveTarget` (the caster moves the target, one choice per square), `drop`, `endPhase` and `rollTable` (up to 4 rows picked by a die), the `roll` formula (1 or 2 dice, plus or minus, halved) and the `cardsInTargetHand` count; a pack using them must declare interpreter 3 (`needsV3`). Format v4 (`INTERPRETER` 4, wiz-war-pjh.5): `createHex` etches one of Hexcraft's four hexes; its code is the expansion's (`EXPANSION_STEP_RUNNERS`), and `packUsesExpansions` tells the client to load it before running such a pack. Format v6 (`INTERPRETER` 6, wiz-war-hyq5): the expansions' and Classic Grimoire's mechanics - `teleportTarget` (one variant per landing square, `params.to`, so the board's destination picker shows them), `drag` (a foe in a straight line in sight), `lifeForMove` (Power Run), the `sector` target with `rotateSector` and `swapSectors` (`params.with`), the `seam` target with `closeSeam` (`params.seam`) and `openSeams` on the board, `summon` (Bestial Forces' plain creatures, adjacent squares only), the `shrunk` status, and the counter steps `reflect` (frame `targetsMe` only) and `healInstead`. Expansion steps run the expansion's code (`EXPANSION_STEP_RUNNERS`, `EXPANSION_STEP_SQUARES`, `BLOCK_EFFECT_END` in `hooks.ts`); `packUsesExpansions` lists `malefic-curses`, `bestial-forces` and `classic-grimoire`, the client loads their schools (`packSchools`), and `createGame` sets `config.expansions` to `[]` for a pack needing Bestial Forces or the Grimoire so their rule hooks run, with no expansion school added to the deck (base games and hex-only packs are unchanged). The Workshop preview names the expansions a card uses (`packUsesExpansions`: the steps, the Relic trait, creature attacks, random and flash energy); the power score values each step; the AI caps a custom card's landings and swaps as it does Teleport Foe's and Swap Sectors'. From v7 (wiz-war-bf9s) each later step names the interpreter it came with (`STEP_SINCE`, checked through `requiredInterpreter`). v7 adds the walls and doors: `shadowWall` (an open border line), `waterWave` (self), `unlockDoor`/`lockDoor` (base rules: `Edge.unlocked`; only doors that fit are offered) and `tradeLairs` (an enemy whose home or yours is in sight). v8 adds statuses and items: `ugly` (self), `toughen` (self: `effect.data.reduce`, read by `rules.ts` `damageWizard`, as the Bear spirit), the item modifier `lifesteal` (`itemStat`, healed in `damageWizard`, as Shadowstone) and the `Relic` trait for items (`CUSTOM_EXTRA_TRAITS`; a pack with a relic needs Bestial Forces, whose one-relic rule then applies). v9 adds board pieces: `createMist` (Chaos's Prismatic Mist on a square that could take a hex) and the objects `boneyard` and `skull-servant` for `createObject` (`EXPANSION_OBJECTS`, Necromancy's hooks). The engine now names the exact school chunks a pack needs (`packUsesSchools`, used by matches, replays and the sandbox instead of the client's old `packSchools`); `createGame` turns the expansion rules on for any pack needing a school other than Hexcraft. v10 adds creatures: an attack card may also be a `creatureAttack` (`CUSTOM_EXTRA_TYPES`: cast through a creature you control, `creatures.ts` `castVia`), the Totem Spirit as a summon, and the six Totem spirits as `createObject` objects placed next to the caster (Totem's hooks). v11 adds energy and range: an energy card's `energyKind` (`random`: a die plus a printed bonus of up to 4, Chaos's roll; `flash`: never boosts speed), copied to `CardData.energyKind`, and the same-sector range (`CUSTOM_RANGES`) for a card and its targets; `packTurnsRulesOn` (used by `createGame`) also turns the expansion rules on for flash energy. Every Classic Grimoire card is re-expressed as blocks in `packages/engine/test/custom/grimoireParity.test.ts`, which plays both on the same board and compares the result. v12 adds what the Dagger needed: the item stat `punchDamage` (the higher of it and the fist, `engine.ts` punch) and the item-use step `throwSelf` (the item lands on the target's square) | `packages/engine/src/custom/blocks.ts` |
| Look in play (`INTERPRETER` 5, specs/016-workshop-improvements WS-2): optional `CustomCard.fx` with the effect (12 general effects), colour (school, a 16-colour palette or a `#rrggbb`), cast and impact sounds (from the library; impact may be silent), the board marker and a global effect's wash; closed lists and `validateFx` in the engine, a pack with `fx` must declare interpreter 5 (older servers refuse it, older clients ignore the field and play the defaults). `toCardData` copies it to `CardData.fx`, so replays and other players see it. The client's `playsAs` maps a card to the base card whose animation it borrows (a bolt by its colour: fire, water or lightning); a clone without `fx` plays its base card's; `spellCues`, `fxFor`, `fx2dFor`, `castSound` and `effectCues` read it. The board marker (`cardMarkers`) also marks what the v6-v11 blocks leave (wiz-war-bf9s): each square of a mist, a curtain's border line, a summoned creature, a lasting status on a wizard, and a closed seam over the board; `fxLeaves` lets authors pick a marker for those cards | `packages/engine/src/custom/fx.ts`, `packages/client/src/cardFx.ts` |
| Look-in-play editor (specs/016-workshop-improvements WS-3): the "In play" section (lazy `FxPicker-*.js`, its text in `en.fx.json`) picks the effect, a colour (the school's, 16 palette colours checked readable and colour-blind safe in `fxChoices.test.ts`, or any colour with low-contrast and colour-blind warnings from `colorWarnings`), the cast and impact sounds with a Play button, and plays the card on a small 2D board. The 3D option of the preview picker (WS-3.2, `wiz-war-1ve4.8`) swaps in `FxStage3D.tsx`, a lazy chunk of its own (`FxStage3D-*.js`, budget 3 KB, so the Workshop chunk is unchanged): a caster and a target on a small stage playing the card's cast event through the board's own `fxFor`/`FxView`; it is offered only when WebGL works and reduced motion is off (the still 2D board otherwise), and falls back to 2D if the 3D stage throws. e2e: `workshop3d`. The art picker (`ArtPicker`, same chunk) groups paintings by effect (`ILLUSTRATIONS_BY_EFFECT`) and puts the chosen effect's first; picking an effect offers its paintings. Each effect lists two generic caster paintings first (`wiz-war-1ve4.1`: new casters, no card shows them, named by `fx.art.<key>`, and in the Library's Spell effects section as "Workshop paintings"), then base cards' paintings | `packages/client/src/workshop/FxPicker.tsx`, `fxChoices.ts`, `FxStage3D.tsx` |
| Board markers (WS-4): `cardMarkers` lists the objects and hexes a player-made card left (by their effect) and its global effect, with the author's rune (`fx.marker`, a cell of the painted `fx-runes` sheet) in the card's colour and a global effect's wash (`fx.wash`); `CardMarkers2D` (Fx2D.tsx) and `CardMarkers` (Board3D.tsx) draw them, still | `packages/client/src/cardFx.ts`, `Fx2D.tsx`, `Board3D.tsx` |
| Interpreter: blocks → `CardImpl` with the hand-written cards' helpers; v2 (phase 4.7): items (modifiers read by `itemStat` through `CardData.itemMods`, uses as `itemUses`/`resolveUse`), area targets (`area: true`, the wizards fixed in `f.mods.targets` as it is cast, steps run once per wizard), statuses with tokens (`effect.data.status` = the base effect key), damage over time (`effect.data.dot`, dealt in `startTurn` like Acid Bath); runtime step budget 64; registered by id on install (`registry.ts` `setBlockImpl`); statuses tag their effect (`effect.data.status`, read by `rules.ts` `effectKey`) | `packages/engine/src/custom/interpret.ts` |
| Generated rules text as engine messages (`custom.text.*` in `data/locales/engine/en.custom.json`) | `packages/engine/src/custom/text.ts` |
| Power score and band (from the reference cards), warnings in the editor | `packages/engine/src/custom/power.ts` |
| 14 base cards re-expressed as blocks; parity test: identical legal actions and state after every action over seeded random games | `packages/engine/src/custom/reference.ts`, `packages/engine/test/custom/parity.test.ts` |
| Workshop redesign (specs/020-workshop-redesign, built: WR-1 to WR-7): the editor is its own lazy chunk (`Editor.tsx`, with `cardEdit.ts` and `issueText.ts` shared with the screen, text in `en.workshopui.json`) so `Workshop-*.js` stays under its 15 KB budget; the controls (`workshopControls.tsx`/`.css`) are toggle chips (`aria-pressed`), a radio-group `Choice` (segmented or chips; one tab stop, arrows follow the reading direction) and a `Switch` (a native checkbox with `role=switch`, painted by `controls.css`); traits are chips (five common, "+ N more"), creature attack and the Try it set-up options are switches. The shell (WR-2): the card list has a + menu (New card, Clone a card, Import cards), the editor a bottom dock with Try it and a ⋯ menu (Duplicate, Share, Delete with a confirm dialog), and "Generate a painting" is gone until it works; on phones the tabs are replaced by a sticky mini card strip (name, status, Preview) and bottom sheets on the native `dialog` for the card list and the preview. The editor (WR-3) is numbered, collapsible sections on native `details` (Basics, Target and range, What it does, Traits, Rules text, Painting, In play), each with a one-line summary while closed and a problem count when a field in it is invalid; Basics, Target, What it does and Rules text start open. Type, duration, range, the formula mode and energy kind are segmented controls (`Choice`, buttons carry `data-value` for tests); "Write it for me" is a switch (on: the text is generated and read-only; off: the author's own, starting from the generated text); "Add a step" opens a list of the steps the target allows (`StepPicker`). WR-4: the art picker (`ArtPicker` in `FxPicker`) is a thumbnail grid (`Choice` variant `grid`, images from `paintingUrl`) with filter chips (Suggested for the chosen effect, each effect, Other, All) and the chosen painting always shown; In play uses effect chips, colour swatches (named by tooltip, accessible name and a line under them; custom colour keeps its picker and warnings) and keeps sounds (with ▶ icon buttons) and the board marker under one disclosure. WR-5: the preview is its own lazy chunk (`Preview.tsx`, which now holds the 2D board and the 3D stage hookup that were in `FxPicker`): the card, a Card · 2D · 3D picker (3D only where WebGL works and motion is welcome) and a round Play icon button (Play from the card switches to 2D), then a status badge or the problem list (a polite live region) and the power and expansion notes; the duplicate rules text under the card is now screen-reader-only. WR-6: the Try it set-up options are switches, the sandbox's floating bar is a text "Back to the editor" button and icon buttons (Reset ↺, Cast again ⟳, Set-up ⚙, Skip ⏭, named by labels and tooltips; the phone's Menu panel keeps text buttons), and the Share dialog picks cards with toggle chips instead of checkboxes. WR-7: a card just made focuses its name field; the mini strip's status is a polite live region (the preview's problem list is one too); chevrons turn only when motion is welcome; `workshop-i18n` (suites `workshopPseudo`, `workshopPseudoRtl` and their phone runs) opens every section, menu and the preview in pseudo and pseudo-RTL and fails on English left on screen, clipped text, a page wider than the screen or a wrong direction; `workshop` checks keyboard use (one tab stop per choice, arrows, Home and End, Space on chips) and axe with every section open. WR fix (wiz-war-t9cf): never put an `overflow` clip on `.workshop` or any ancestor of a `select`: where the browser paints selects itself (Chromium's customizable select, `controls.css`) the open list is clipped with it and the dropdowns "don't drop down"; the wide screen's side padding and the phone's hidden corner ornaments keep the page from scrolling sideways instead, and `workshop` opens and chooses from every "What it does" list and hit-tests every list in the editor. Budget (Editor, controls, Preview and the effects text) 10 KB | `packages/client/src/workshop/Editor.tsx`, `workshopControls.tsx`, `workshopControls.css` |
| Block editor (lazy `BlockEditor` chunk): target, steps with move/remove buttons, formulas, conditions, else; New card. Format v2 (phase 4.9): Item type (stats while carried, up to two uses), area targets, every status with its turns, damage over time, the whole-board target with the global effect editor (rules, effects as it starts; the card becomes temporary and Global) | `packages/client/src/workshop/BlockEditor.tsx`, `blankBehavior.ts` |
| Per-match card ids: a pack embedded in a match gets ids made from the match id (`scopePack`), installed by `newGame`, released an hour after the match ends or when it is abandoned (`releaseCustomCards`, `MatchManager.forget`/`releaseIdle`), installed again on demand (`ensureCards`); the AI worker installs them from the state's config | `packages/engine/src/custom/scope.ts`, `packages/host/src/matchHost.ts`, `aiWorker.ts` |
| Global effect blocks (phase 4.7g): a `board` target with one `global` step: up to two rules (sight limit 1 to 3 squares, no pick-ups, a blocked trait, ±2 to a stat for every wizard) and up to two one-off effects (everyone drops everything, a trait's spells end and its items are lost); temporary and `Global` only, one of a card at a time; read live by the global rule table (`globals.ts`), so ending the effect (tokens, its caster, Dispel) ends its rules; stacks with the base globals (the tighter sight wins). Visuals: a sight limit borrows the 3D fog, a blocked Fire or Water trait the flood; on the 2D board a wash in the shade of its first rule | `custom/blocks.ts`, `custom/interpret.ts`, `globals.ts`, `Board.tsx`, `Spells3D.tsx` |
| Text filter (links, handles, addresses, blocked words), shared by editor and server | `packages/engine/src/custom/textFilter.ts` |
| Pack store: immutable `WW-XXXX-XXXX` codes, dedupe by content, author pseudonym (HMAC), soft deletes with a log (author or moderator restores), hide, promote, retention 180 days after last use unless a stored match uses it or it is promoted | `packages/server/src/packs.ts` (`DATA_DIR/packs`, `PACKS=0` off, `PACKS_RETENTION_DAYS`) |
| API: `POST /api/packs`, `GET /api/packs/:code`, `DELETE /api/packs/:code`, `POST /api/packs/:code/restore`, `POST /api/packs/:code/report`, `GET /api/matches/:id/cards`, moderators `GET /api/admin/packs` and `POST /api/admin/packs/:code/{hide,unhide,delete,restore,promote,unpromote}` (reports token) | `packages/server/src/packRoutes.ts` ([auth.md](auth.md#input-validation-and-abuse-limits) limits) |
| Host option `settings.customCards = { code, mode, replaces? }`; the server embeds its scoped copy (`Match.custom`, `StoredMatch.customCards`, `MatchConfig.customCards`); a pack removed before the start refuses the start; lobby summary `custom` (name, count, author, warnings, mode) | `packages/host/src/matchHost.ts` |
| Client: Share and Import dialogs (code, link `/?cards=CODE`, file), the waiting room's Custom cards field, the lobby badge and pre-join preview with Report, matches and replays install the pack before drawing | `packages/client/src/packs/`, `data/locales/en.packs.json` |
| Moderation screen: `/?reports` → **Card packs** (reports token): packs by reports, age or last use; one pack's cards, author id, matches and audit log; hide, unhide, delete, restore, keep for good. `GET /api/admin/packs/:code` returns any pack whatever its state | `packages/client/src/report/PackModeration.tsx`, `packRoutes.ts` |
| Retention job, in the server process: at start and every 6 hours, packs unused 180 days with no stored match and not promoted are soft-deleted (`expired`, by `system`, restorable), and any pack deleted over 30 days ago is purged (`PACK_PURGE_DAYS`) | `packs.ts` `startPackRetention`, `sweep` |
| Metrics `wizwar.packs` (by state), `wizwar.packs.size`, `wizwar.pack.reports`, `wizwar.packs.expired`; alerts `WizwarPackReported`, `WizwarPackStoreLarge` ([runbook](../runbooks/alerts.md#wizwarpackreported)) | `metrics.ts`, `deploy/k8s/observability/alerting/prometheusrules.yaml` |
| Fuzzing (spec 021 WS2): hostile packs through the validator, estimator, engine, AI and `POST /api/packs`, nightly ([card-creator-fuzz.md](card-creator-fuzz.md)); a queued discard-to-limit is clamped to the hand after every action (`applyActionMut`), `cleanPack` no longer coerces fields, the text filter folds width and zero-width characters | `tools/card-fuzz*`, `packages/server/test/cardFuzz.test.ts` |
| Tests | `packages/engine/test/custom/{schema,blocks,parity,v2,interpret2,global,properties}.test.ts`, `packages/engine/test/{golden,modifiers,globals}.test.ts`, `packages/server/test/packs.test.ts`, `restoreCompat.test.ts` (custom-pack match fixture), e2e `packages/client/e2e/packs.mjs` (CI `2d-a11y`, `2d-phone`), `pack-moderation.mjs` (CI `2d-tutorial`), `packages/client/test/workshop.test.ts`, e2e `packages/client/e2e/workshop.mjs` (CI `2d-a11y`, `2d-phone`; screenshots in `review/ui/card-creator/`) |

Players clone or create cards in a **Card Workshop**, try them in a local sandbox, publish packs under share codes,
and hosts use a pack in a match. Card behaviour is data (a target spec and steps from a closed set of building
blocks) run by a deterministic interpreter inside the engine.

## Components

```mermaid
flowchart LR
  subgraph Browser
    ws["Workshop (lazy chunk)<br/>editor, art picker, preview"]
    idb[("IndexedDB<br/>drafts and packs")]
    sbx["Sandbox worker<br/>engine + AI"]
  end
  subgraph Engine["@wizwar/engine"]
    schema["custom/schema, validate,<br/>limits, textFilter"]
    interp["custom/interpret<br/>Behavior to CardImpl"]
    resolver["cardDef / implFor<br/>per-match resolver"]
  end
  subgraph Server
    api["/api/packs routes"]
    store[("pack store<br/>JSON files")]
    match["MatchManager<br/>embeds pack in config"]
    reports[("report store")]
  end
  ws --> idb
  ws --> schema
  ws --> sbx
  sbx --> interp
  ws -- "publish, fetch" --> api
  api --> schema
  api --> store
  api -- "report" --> reports
  match -- "resolve code" --> store
  match --> resolver
  resolver --> interp
```

## Host flow

```mermaid
sequenceDiagram
  participant H as Host client
  participant S as Server
  participant P as Pack store
  participant J as Joining player
  H->>S: configure settings.customCards = code, mode
  S->>P: load pack by code
  P-->>S: pack (or 404 hidden)
  S->>S: validate, embed pack and hash in match
  S-->>J: lobby matches with custom cards badge
  J->>S: GET /api/matches/:id/cards
  S-->>J: embedded pack (preview)
  J->>S: join (after confirming)
  H->>S: start
  S->>S: newGameFromConfig(config with customCards)
```

## Key rules

- **Deck mode**: the host chooses to replace one of the three schools or add the pack to the deck.
- **Sealed clones** keep the original card's code with only its numbers editable, and draw with a variant tint and
  badge.
- **Retention**: 180 days after last use or while a replay uses the pack; moderators can promote a pack to keep it
  indefinitely; author deletes are soft, logged and restorable.
- **Stats**: custom-card matches are tagged in analytics so they can be filtered out.
- **Brand-new cards only**: custom ids are `u-…`, keyed by id (never by name slug); base data is never written.
- **Versioned**: cards `wizwar-card@1`, packs `wizwar-pack@1` with `interpreter: n`; old interpreter semantics are kept
  so replays stay exact.
- **Replays and restore** need nothing but the config: the full pack is embedded in `MatchConfig.customCards`.
- **No packs over the WebSocket** from clients (16 KiB payload limit and tampering): the host sends a code.
- **AI** plays custom cards through `listActions`/`applyActionMut`; custom card value comes from the power score.
- **Limits**: pack ≤ 64 KiB and 40 cards; publish 10/hour and 30/day per guest; steps ≤ 8 per ability, runtime step
  budget per resolve; text filter (word list, no links). See [contracts](../../specs/012-card-creator/contracts/api.md).
- **Extension point**: `behavior.kind = 'script'` is reserved for a later sandboxed, fuel-limited language.

## Security

Threats and mitigations are in [plan.md#security-threat-model-additions](../../specs/012-card-creator/plan.md#security-threat-model-additions);
they will move into [threat-model.md](threat-model.md) with phase 3. A public gallery is out of scope until reports,
admin hide and accounts exist.
