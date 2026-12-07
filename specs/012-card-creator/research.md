# Research: Card Creator

Engine inventory done 2026-12-07 on `main` at `62e703c`. Paths are relative to the repo root.

## R1. How cards are defined today

- **Printed data**: `data/cards/schools/*.json` (`CardData`: id, name, school, type/types, range/ranges, traits,
  duration, energyValue, text, copies, images, illustration). Checked by `validateCard` in
  `packages/engine/src/cardSchema.ts` (closed lists `CARD_TYPES`, `RANGES`, `DURATIONS`, `TRAITS`, `SCHOOLS`,
  `INLINE_ICONS`).
- **Global lookup**: `packages/engine/src/data.ts` builds `CARD_DEFS` (a module-level map) from the JSON at import;
  `cardDef(s, cardId)` in `state.ts` reads `CARD_DEFS[s.cards[id].defId]`. **There is no per-match definition table**:
  custom cards need one (`s.defs` or a lookup that checks `s.config.customCards` first). This is the first refactor.
- **Behaviour**: `packages/engine/src/cards/{attacks,counters,neutral,items,movement}.ts` call
  `register(slug, CardImpl)` (`registry.ts`); `implKey(defId)` maps a def to the slug of its **name**, so all copies of
  "Fireball" in any school share code. Custom cards must not be found by name (a custom "Fireball" would inherit the
  real one): key them by id.
- `CardImpl` hooks: `variants`, `counterVariants`, `isAttack`, `los`, `area`, `mundane`, `uncancelable`, `onCast`,
  `resolve`, `onEnd`, `onAcquire`, `onLose`, `itemUses`, `itemCounterUses`, `resolveUse`, `useIsAttack`.
- **Rule queries keyed by card slug** in `rules.ts`/`engine.ts`: `speedstone` (speed), `brainstone` (hand limit),
  `bloodshard` (damage), `fire-cloak`, and `effectsOn(s, pid, key)` for `adrenaline, disease, extra-arms,
  featherweight, golem-form, gravity, homunculus, invisible, pain-link, shatter, slow-death, strength`. Passive
  effects are therefore **bespoke if-statements**, not data. Making them composable means a modifier table
  (`modifiers: [{ stat: 'speed', add: 1 }]`) that these queries sum, with the existing cards registered as data.
- **Multi-step choices**: `registerChoice` (17 uses) for Thought Steal, Brain Burn, Fire Darts split, etc. These are
  bespoke; the block model offers a generic `choose` step only later (phase 4).
- **Cues/FX**: `registerCue` maps cards to visual cues; custom cards need a generic cue chosen from their first
  damaging/moving step (and the element), so 3D and 2D FX still play.

## R2. Building-block inventory (77 registered behaviours)

Estimated mapping, to be confirmed by the phase-3 parity test (each mapped card replays identically through the
interpreter):

| Class | Cards (slugs) | Blocks needed |
|---|---|---|
| Maps cleanly | fireball, powerthrust, zot, ka-bong, stone-dead, waterbolt, lightning-bolt, create-wall, destroy-wall, create-door, seal-door, pick-lock, rosebush, thornbush, stone-block, dust-cloud, handful-of-tacks, large-rock, teleport, mad-dash, meditate, shield, full-shield, negate-neutral, absorb-spell, ward | target, damage (expr, element, physical/magical, unevadable), stun, heal, draw, move/teleport, create/destroy edge, create object, cancel frame, gain energy/cards |
| Needs a small refactor | strength, shatter, invisible, adrenaline, featherweight, homunculus, extra-arms, speedstone*, brainstone, bloodshard, fire-cloak, wall-of-fire, wall-of-earth, acid-bath, slow-death, disease, glue, pass-through-wall, wallivore, booby-trap, master-key, wizardblade, null-powder, universal-solvent, boomstone, fool-s-gold, globe-of-pain, psychic-storm, heave-ho, swap, yoink, drop-object, share-life, pain-link | modifiers table (stats and damage hooks), status effects with tokens/duration and per-turn triggers, area targets, push/pull, item hooks |
| Stays bespoke (sealed built-in) | thought-steal, brain-burn, fire-darts (split), mental-force, dispel, anti-anti, backlash, the forms (big-man, golem, werewolf, slime, gnome, mist-body), windrider, stretch, rotate-sector | multi-step choices, form rules, board rotation |

*Speedstone is a passive in `rules.ts`, not a registered behaviour.

Roughly 26 clean + 34 refactor = 60/77 ≈ 78% composable after phase 3-4 (target SC-002 ≥ 60%).

## R3. Art assets

- 91 illustrations in `assets/cards/illustrations/` keyed by `CardData.illustration`; icons in
  `assets/cards/icons/` (types, ranges, durations, traits, schools, energy badge, card back); frames and typesetting
  in `packages/client/src/cardRender.ts` (`CardFace.tsx` draws a data URL; Library and hand use it).
- `cardRender` takes `CardData` today by `defId` through `CARD_DEFS`: needs a `renderCard(def)` entry that accepts a
  draft definition (no lookup), and a "custom" mark in the frame.
- No school icon for custom packs: proposal, packs pick one of the 7 school badges as their *look*, the frame adds a
  small custom seal; a new "Workshop" badge is an art task (wiz-war-830.7 epic).

## R4. Match config, replays and determinism

- `MatchConfig { seed, players, side, schools?, victoryPoints?, options?, scenario? }` in `types.ts`;
  `newGameFromConfig` builds the deck from `schools`. `GameState.config` is kept; replays (`replay.ts`,
  `ReplayRecord` v1) are `config + actions`, rebuilt by `replayMatch`. All randomness is `s.rng` (`rng.ts`).
- So embedding `config.customCards` (the full pack) makes replays self-contained with no format bump of
  `ReplayRecord` (the field is optional). The risk is **behavioural drift**: a later interpreter change alters what an
  old pack does. Mitigation: the pack records `interpreter: 1`; the interpreter keeps old versions' semantics behind
  that number (like a schema migration), tested by golden replays.
- Views (`viewFor`) redact hands; custom defs are public (everyone saw the pack), so views may carry them by reference
  (`view.customCards` sent once per match, not per state, to keep the compressed state message small).

## R5. Server stores and abuse limits

- `packages/server/src/store.ts`: JSON file store for guests and matches; `reports.ts`: report store with count and
  byte caps (500 / 200 MB), oldest evicted; `security.ts`: `validateAction`, `cleanName` (24 chars, control/bidi
  stripped), message rate 20/s burst 40, payload 16 KiB; match creates 10/min per IP and guest; AI-match caps.
  Documented in `docs/architecture/auth.md#input-validation-and-abuse-limits`.
- The 16 KiB WebSocket payload means packs must **not** travel over the socket in `configure`; the host sends the
  share code (or uploads the pack over HTTP first) and the server resolves it.
- There is no profanity filter yet; a small word list plus URL/handle detection is new (shared with the future
  gallery and possibly display names).

## R6. Library renderer and preview

- `Library.tsx` (+ `libraryData.ts`, `libraryText.ts`, `LibraryPreview3D.tsx`) lists cards by school with
  `CardFace lazy`, and `CardInspect.tsx` shows one large. The workshop's browser for cloning can reuse the Library's
  list and filters; the preview reuses `CardFace` given a def instead of a `defId`.
- Card text localization: base card text comes from `data/locales/*` per `defId`; custom text is shown verbatim
  (with `[LOS]` inline icons allowed), or generated from blocks through `m()` messages.

## R7. AI

- `@wizwar/ai` `chooseAction` searches over `listActions` and `applyActionMut` (beam search, not MCTS) with
  state-evaluation weights; it is card-agnostic except `cardValue` (by `def.type`) and object costs by kind. So custom
  cards **work generically** as long as their variants and resolve go through the engine. Weaknesses: card value
  of unknown cards in hand (estimate from the power score), and belief-state dealing must include custom cards in the
  unseen pool (it does if they are in the deck like any card).
- The AI runs in a worker pool on the server; the sandbox needs it in a browser worker (lazy), which is new.

## R8. Sharing options compared

| | Server code (`WW-XXXX-XXXX`) | URL-encoded (`#c=<deflate+base64url>`) | File export |
|---|---|---|---|
| Length | short, typeable | 1-3 KB per card, packs too long | n/a |
| Takedown after report | yes (hide) | no | no |
| Rate limiting, size checks | server-side | none (client only) | client only |
| Works offline / no server | no | yes | yes |
| Storage cost and retention | yes | none | none |
| Use in a hosted match | direct | must upload first | must upload first |

Decision proposed: server codes for sharing and hosting; file export/import for backup and offline; URL-encoded
links not in v1 (open question 2).
