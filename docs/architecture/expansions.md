# Expansions

Last reviewed: 2026-12-18

How the Malefic Curses and Bestial Forces expansions plug into the engine, server and client. Specs:
[013-malefic-curses](../../specs/013-malefic-curses/spec.md), [014-bestial-forces](../../specs/014-bestial-forces/spec.md),
[015-black-cantrip-custom-spellbook](../../specs/015-black-cantrip-custom-spellbook/spec.md).

## Status

- **Built**: the foundations (match option, ready-school gate, lobby, protocol 2), Hexcraft (hexes, the teleportation
  rule, the same-sector range, flash energy), Chaos (random energy, Prismatic Mist, the expansion hooks) and Necromancy
  (Boneyard and Skull Servant objects, Bone Armor, Cloak of Shadows, Ghost Shield). Malefic Curses' 41 entries are all
  playable.
- **Built for player-made cards**: the block steps of format v3 (card-creator.md).
- **Built (wiz-war-pjh.3)**: the rules reference's Malefic Curses section with figures, the Library's own Malefic
  Curses section, and the Expansions: Malefic Curses tutorial lesson ([tutorial.md](tutorial.md#expansion-lessons-wiz-war-pjh3)).
- **Built (wiz-war-pjh.1.8)**: the Bestial Forces creature core (below; design approved 2026-12-11 in
  [creatures-design.md](../../specs/014-bestial-forces/creatures-design.md)), protocol 4. No Bestial Forces school is
  ready yet, so no match has creatures until the Mythology MVP (wiz-war-pjh.1.9).
- **Built (wiz-war-pjh.1.9)**: Mythology (`packages/engine/src/cards/mythology.ts`): Grendel, Genie, Boggart and
  Minotaur, Planar Call, the four relics and the relic carry rule, Embrace of Jorogumo, Medusa's Gaze, Mercy of
  Quetzalcoatl, Phoenix Flames, Siren Song, Wrath of Quetzalcoatl and Zeus' Fury. Creature and relic art came
  later from the art workflow and is approved (Owyn, 2026-12-16).
- **Built (wiz-war-pjh.1.10)**: Totem (`packages/engine/src/cards/totem.ts`): the six spirits are board objects
  (`spirit-of-the-<animal>`; any damage destroys one: `FRAGILE_OBJECTS`, `DAMAGEABLE_OBJECTS`) whose effects use the
  hooks `DAMAGE_TAKEN` (Bear), `AFTER_MOVE` (Cat), `SEES` (Owl), `KEEP_TOKENS` (Raven), `SECTOR_ENTER` and
  `TURN_START` (Serpent) and `AFTER_HIT` (Wolf); `totemsInPlay` and `maintainedTotems` feed Spiritual Infusion
  (`ENERGY_OF.totem`), Primal Scream, Feral Strike (`f.mods.uncancelable`), Wrath of the Ancestors and the Totem Spirit.
  The client draws each spirit with its model, `spirit-of-the-<animal>` (by the object's kind, `objectModelId`), a
  carved stake banded in the owner's colour with the translucent spirit on it, hovering in its `idle` loop
  (`tools/blender/bf_rig.py`). Totem's card colour is `#8a5a3c` and effect colour `#d9b38c`; Draconic's `#7a1f3d` and
  `#ffb43d`. Their seals (`school-totem`, `school-draconic`), illustrations and sounds (sheet `sfx-bestial`) are approved.
  The six spirit models and the Totem Spirit creature model are approved and shipped (`assets/models/spirit-of-the-*.glb`).
- **Built (wiz-war-pjh.1.11)**: Draconic (`packages/engine/src/cards/draconic.ts`): the Drake (guards the treasure in its
  square through `CARRY_BLOCKED`; summoned as a counter on a pick-up in your home sector), the creature attack spells
  (Fearsome Bite through `SPEED` and `ROOTED`, Flame Breath, Raking Talons, Tail Slap, Winged Strike; cast through a
  creature they come from its square and move it), Dragon Scales, Regeneration (`TOKEN_REMOVED`), Treasure Lust
  (`FRAME_PUSHED` asks the target before anyone responds), Magic Resistance (the attacker is asked). Creature edge cases
  (wiz-war-pjh.1.22): Big Man Form on a creature fills its square (`CREATURE_RULES.bigAt`), creatures can't enter a Big
  Man's square, slimes hurt what they ooze into, Waterbolt and Screaming Skull push creatures.
- **Built (epic wiz-war-420k, all 18 children done)**; designed in 420k.6 and plumbed in 420k.7: the Classic Grimoire, a third expansion entry
  (`classic-grimoire`) with one 16-card school, Grimoire ([019-classic-grimoire](../../specs/019-classic-grimoire/spec.md)).
  Its data is `data/cards/expansions/grimoire.json` (24 copies, our own wording), its code
  `packages/engine/src/cards/grimoire.ts` (loaded on demand through `expansions/schools/grimoire.ts`, chunk
  `engine-grimoire`), its messages `data/locales/engine/en.grimoire.json`. The school marks itself ready only when every
  card has rules code (`GRIMOIRE_MISSING` empty), so until then the lobby doesn't offer it and a match naming the
  expansion is the base game. Base hooks it uses, all absent in base games: `board.closedSeams` (checked in `step()`,
  so movement, LOS and the teleportation rule all stop at a closed seam; `seamOf` names the seam), `Edge.unlocked`
  (`doorUnlockedFor`) and the `'shadow'` edge overlay (blocks LOS through `edgeBlocksLos`, doesn't burn). Matches
  with it need protocol 6 (`protocolFor`).
- **Built (wiz-war-420k.8)**: the Grimoire's board cards in `cards/grimoire.ts`. Swap Sectors (`swapSectors`: interior
  edges and contents move, borders reset through `resetSectorBorders` shared with Rotate Sector, then `SQUARES_MOVED`
  for creatures and hexes; the placements trade origins and the squares their sector index), Trade Lairs
  (`tradeLairs`: homes and door owners swap, what lies on the two squares goes along, `checkWin`), Abolish Portals (a
  permanent, unmaintained Global effect holding one seam in `board.closedSeams`; ending it, by Dispel or Renew,
  reopens the seam) and Renew Portals (ends them all, or counters an Abolish). Seam portals: in matches with the
  Grimoire school, every open wrap edge shows a portal marker (`packages/client/src/seamPortals.ts`, 2D and 3D),
  blue for west-east and gold for north-south, dark while closed.
- **Built (wiz-war-420k.9)**: Wall of Water (`wave`: forced pushes through `moveOne` and, for creatures,
  `CREATURE_RULES.push`; crush damage per square not moved; a counter to Fire attacks), Wall of Shadow (the `'shadow'`
  overlay as a Creation; its counter form shadows a border of the wizard's square that breaks the attacker's LOS and
  marks the attack evaded; the new `FIRE_IN` hook, called for fire damage to wizards and objects, burns it away, and a
  Wall of Fire cast on its line replaces it), Remove Lock (`Edge.unlocked`), Shrink (the `'shrunk'` status: `SPEED`
  -1, `CARRY_BLOCKED` for treasures, an evade roll on 3-4 in `evades`, ended by a Transformation through
  `AFTER_FRAME`) and Ugly (`uglyRoute`: a breadth-first search of up to 4 legal steps to the first square out of the
  caster's LOS, then forced moves). Grimoire hooks run last (`HOOK_ORDER`).
- **Built (wiz-war-420k.10)**: Dagger (the new `PUNCH_DAMAGE` hook: a fist's base damage is the highest offered, 3 with
  a Dagger; thrown like Large Rock for 3 and left in the target's square), Teleport Foe (`teleportFoeSquares`: up to
  the spell's energy in steps that ignore walls but not closed seams, never into a square-filling object or a Big
  Man; creatures through `CREATURE_RULES.place`), Drag (a straight line in LOS; wizards are pulled with forced moves,
  creatures with `CREATURE_RULES.push`, items and lying treasures slide until a wall, closed door or filled square;
  `checkWin` after a treasure moves, so one pulled into the caster's home scores at once; a Drake's treasure can't be
  pulled) and Shadowstone (the new `AFTER_DAMAGE` hook, called for wizards in `damageWizard` and for creatures in
  `damageCreature`: physical damage its carrier deals heals them).
- **Art (wiz-war-420k.11, in review)**: Grimoire's card colour is `#6b6a2e` and effect colour `#e8d48a`
  (`SCHOOL_COLOUR`, `SCHOOL_FX`); its seal is `school-grimoire` in `data/art/card-icons.json` (approved). A first pass of effects:
  `cardSlug` (`packages/client/src/spellFxData.ts`) strips `grimoire-`, so a Grimoire card plays the base effect its
  name is listed under in `SPELL_EFFECTS` (Shrink `featherweight`, Dagger `rock-throw`, Shadowstone `gem-pulse`). The
  bespoke effects of spec 019 §6 (wiz-war-420k.18, in review) replace the rest: `sector-slide` (Swap Sectors),
  `lair-swirl` (Trade Lairs), `seam-close` / `seam-open` (Abolish / Renew Portals: a rune band along the board edge at
  each seam portal marker, and the markers shrink and spring back; `SeamMarker` in `Board3D.tsx`, `.portal.seam` in
  `play.css`), `wave-ring`, `shadow-veil`, `hasp-decal`, `spectral-chain`, `mirror-flash`, `face-flash`, `speed-trail`
  and `foe-tint`. The slide, swirl and seam bands play when the card resolves, from its `swapSectors`, `tradeLairs` and
  `global` log events (`spellCues`); the rest at the cast. 3D in `SpellFx.tsx`, 2D in `Fx2DGrimoire.tsx`, both in the
  school's olive and gold, each fading under reduced motion. Its sounds are the `sfx-grimoire` sheet (`docs/architecture/audio.md`). Its models (`tools/blender/gr_bake.py`): the Dagger and
  Shadowstone as dropped items (`item-grimoire-dagger`, `item-grimoire-shadowstone`, named by `objectModelId` from the
  card id) and the Wall of Shadow's veil, `edge-shadow`, which `EdgePiece` (`packages/client/src/Board3D.tsx`) draws on
  an edge whose `overlay` is `'shadow'` (turned for a vertical edge; a dark sheet until it loads). The 2D board draws it
  as a band in `--shadow-veil`.
- **Built (wiz-war-420k.14)**: Reflection (a counter on an attack spell aimed only at its caster: the frame's target
  becomes the attacker, `f.mods.reflectedBy` makes the reflector the damage's source, so a kill scores for them, and
  the frame's respond queue is rebuilt with `respondentsFor` so the attacker may answer), Heal (marks the frame
  `f.mods.healFor`; a `BEFORE_HIT` hook, which now also gets `{ magical }`, turns magical damage after Shield into
  life) and Power Run (1-4 life, never the last, for as many movement points; life lost, not damage). With all 16
  cards built, Grimoire is in `PLAYABLE_EXPANSION_SCHOOLS` and readies itself, so the lobby offers Classic Grimoire.
- **Built (wiz-war-420k.13)**: the Library's Classic Grimoire section (`grimoireEntries`: the school, its cards and five
  rules notes from `rules.classicGrimoire.pN`), its expansion filter, the rules reference section `classicGrimoire`,
  and a waiting-room check in the `houseRules` e2e. Card illustrations, 3D models and sounds came with `420k.11`.
- **Built (wiz-war-420k.16)**: the 9th edition deck match option (spec §7). `MatchConfig.deck = 'ninth-edition'` makes
  `newGame` build one shared deck from `data/cards/decks/ninth-edition.json` (87 cards: our 8th edition cards that match
  9th edition ones, at the 9th's copy counts, plus the Grimoire) instead of choosing schools; `s.schools` lists the
  schools those cards come from, so the Grimoire's code loads. The host's `MatchSettings.deck` brings
  `expansions: ['classic-grimoire']` into the engine config, drops Custom Spellbook and needs protocol 6. The waiting
  room offers it as a fourth school mode (expansions and Custom Spellbook off while it's chosen, a hint to add the 9th
  edition feel preset); the Library's card filter has a "9th edition deck" choice, and each of its cards says "In the
  9th edition deck (×N)" (`LibEntry.notes`). The lobby list shows a "9th edition deck" badge, and the setup log line
  names the deck instead of listing schools (`log.setupNinthDeck`).
- **Planned**: the Bestial Forces Library, rules and tutorial (wiz-war-pjh.1.12); the rules section is a stub.

## Data and loading

```mermaid
flowchart LR
  J["data/cards/expansions/school.json"] -->|"imported by the school's code"| R["readyExpansionSchool(school, cards)"]
  R --> E["EXPANSION_CARDS"]
  R --> D["CARD_DEFS"]
  C["MatchConfig.expansions"] --> P["selectableSchools()"]
  D --> P
  P --> S["chooseSchools() and the deck (state.ts)"]
```

- Every transcribed card is in `data/cards/expansions/<school>.json`.
- A school's code imports its file and calls `readyExpansionSchool` when every card in it is implemented
  (`packages/engine/src/cards/hexcraft.ts`); only then do its cards join `EXPANSION_CARDS`, `CARD_DEFS`, the client
  bundles (unbuilt schools cost nothing), the English card text (`playableCards`, `tools/locale-extract.ts`) and the
  lobby.
- `MatchConfig.expansions` (absent: the base game) lets a match choose the ready schools of its expansions
  (`selectableSchools`, used by `chooseSchools` for chosen and random schools). With no ready school, or the field
  absent, setup and the RNG sequence are exactly the base game's, so golden games, replays and stored matches are
  unchanged.

## Loading on demand (wiz-war-pjh.5, pjh.7)

```mermaid
flowchart LR
  I["index.ts (Node: server, AI, tools, tests)"] --> C["core.ts"]
  I --> X["expansions/index.ts"]
  X --> MC["expansions/malefic.ts"]
  X --> BF["expansions/bestial.ts"]
  MC --> SM["schools/hexcraft, chaos, necromancy"]
  BF --> SB["schools/mythology, totem, draconic"]
  SM --> HX["hexDefs.ts (engine-malefic)"]
  SB --> BC["bestialCore.ts (engine-bestial)"]
  V["client bundle (Vite alias)"] --> C
  E["ensureSchools(schools)"] -->|"dynamic import, per school"| SM
  E -->|"dynamic import, per school"| SB
  M["match, replay, sandbox, pack, Library"] --> E
```

- `packages/engine/src/core.ts` is the engine without the expansion schools; `packages/engine/src/index.ts` adds
  `packages/engine/src/expansions/index.ts`, which imports every school in the fixed order. Each school has its own
  entry, `expansions/schools/<school>.ts`, and its own client chunk (`engine-hexcraft`, `engine-chaos`,
  `engine-necromancy`, `engine-mythology`, `engine-totem`, `engine-draconic`), which brings its expansion's shared code:
  `engine-malefic` (`hexDefs.ts`, the hexes' effects) or `engine-bestial` (`bestialCore.ts`: `creatures.ts`,
  `creatureCards.ts` and their messages). Budgets per chunk in `tools/check-bundle.mjs`. Creature rules for Malefic
  Curses cards wait for those cards with `extendImpl` (`registry.ts`), so either may load first.
- `packages/client/src/expansions.ts` `ensureSchools(schools)` loads the given schools' chunks once (base schools need
  none); `ensureExpansions(ids)` all the schools of those expansions (no ids: all, for the Library, rules and card
  checks). `App.tsx` loads the match's schools from the waiting room on (the chosen ones, or every school of its
  expansions when they're random; the view's `schools` once it starts) and waits for them before showing the match;
  `Replay.tsx` and the sandbox worker load `matchSchools(config)`; a pack whose cards use expansion steps
  loads exactly the school chunks they run (`packUsesSchools`: Hexcraft for hexes, Chaos for mists, Necromancy for its
  objects, Mythology or Draconic for summons and relics, Grimoire for its steps).
- Load order doesn't matter: expansion cards join the deck and hooks run in the `PLAYABLE_EXPANSION_SCHOOLS` order
  (`readyExpansionSchool`, `addHook`), the order Node loads them. A school not in a match never acts (its hooks look for
  its own cards, objects or creatures): `packages/client/test/schoolLoading.test.ts` replays every Malefic and Bestial
  fixture with only its own schools loaded, in reverse order.
- `createGame` refuses to build a match whose expansion schools aren't loaded, so a client can never diverge from the
  server. `PLAYABLE_EXPANSION_SCHOOLS` lists the built schools for the lobby before the code is in.
- The expansion cards' English text comes from their data when the code loads (`i18n.ts`), not from `en.json`; the base
  cards' text and the engine's messages load after the first screen too (`engine-text`, `ensureEngineText`).
- Evaluation and latency numbers: [plan](../../specs/013-malefic-curses/plan.md#per-school-loading-and-the-first-screen-wiz-war-pjh7-owyn-2026-12-12-option-b).

## Server, lobby and protocol

- `MatchSettings.expansions` (`packages/host/src/matchHost.ts`): unknown ids are dropped; chosen schools must belong to
  the match's expansions (`fitSchools`), else the match falls back to random schools; Giant Book of Spells stays the six
  base schools.
- Protocol 4 (Bestial Forces' creature actions and targets): a match with Bestial Forces needs a protocol-4 client
  (`protocolFor` in `packages/host/src/matchHost.ts`); older ones get `server.update-for-rules`. Fixture:
  `packages/server/test/fixtures/protocol/client-v4.json`.
- Protocol 2 (`packages/engine/src/protocol.ts`): the server records each guest's protocol at `auth` (`Guest.protocol`,
  in memory) and refuses to let a protocol-1 client create, configure or join an expansion match
  (`server.update-for-expansions`). Fixture: `packages/server/test/fixtures/protocol/client-v2.json`.
- The waiting room (`packages/client/src/WaitingRoom.tsx`) shows an Expansions fieldset only for expansions with a ready
  school, and adds their schools to the school picker. The lobby list shows an "Expansions: …" badge on expansion
  matches (`Lobby.tsx`). E2E: `packages/client/e2e/expansions.mjs` (suites `expansions`, `expansionsPhone`).

## Creatures (Bestial Forces)

Rulings BF-R4..R16 and R-A1..R-A20 ([rulings.md](../../specs/014-bestial-forces/rulings.md)). A creature is its own
entity in `GameState.creatures` (absent in older states), not a board object: id, kind, controller, summoner, square,
life (at most 12), stun, the summon card's effect (`effectId`), a carried treasure (the Boggart) and per-turn flags.
Its rules are expansion code, `packages/engine/src/creatures.ts`, in the client's `engine-bestial` chunk; the core
reaches them through `CREATURE_RULES` (`packages/engine/src/hooks.ts`) and only when `s.creatures` or
`s.turn.activation` is set, so base and Malefic Curses matches never run them.

```mermaid
stateDiagram-v2
  [*] --> WizardActs
  WizardActs --> Activation: activateCreature (2 movement)
  Activation --> Activation: creatureMove (its own speed)
  Activation --> Activation: creatureAttack or cast with via (once)
  Activation --> WizardActs: endActivation, or the creature dies
  WizardActs --> [*]: endMoveCast
```

- **Summoning** (`summonImpl`, `summonCreature`): the card targets an adjacent square in view with no creature; the
  summoner suffers a die roll less one (unreducible) and the creature's life is its printed life plus the roll. The
  summon card stays in play as a permanent effect on the creature; ending it (by its owner, Dispel, or the owner's
  death) kills the creature, and the creature's death discards it.
- **Activation** (`TurnState.activation`): `activateCreature` costs 2 of the wizard's movement; meanwhile the wizard
  may only respond to counters, and `listActions` lists the creature's actions only: steps (`creatureStep`: walls
  stop it, only its controller's doors let it through, one creature per square), its printed attacks
  (`CREATURES[kind].attacks`, a `creature` frame resolved through `CREATURE_RULES.resolve`), creature attack spells
  cast through it (`cast` with `via`: from its square, using its attack, not the wizard's), treasure ops and
  `endActivation`. No attacks in the first round; a creature whose stun was removed this turn moves or attacks.
- **Being targeted**: `owcTargets` ("object, wizard, or creature") and `creatureVariants` add creatures to the
  base and Malefic Curses cards that name them (Fireball, Powerthrust, Ka-Bong!, Fire Darts, Zot!, the thrown items,
  Drain Life, Wraith Strike); `damageTarget` routes to `hitCreature`; wizards may punch creatures.
- **Logs** use their own types (`creatureDamage`, `creatureDeath`, `creatureEvade`, `creatureStun`, `creatureMove`,
  `creatureAttack`), so the wizard animations and kill counts never mistake them for a wizard's.
- **School rules** plug in through `CREATURES`, `CREATURE_HOOKS` (evade, damage, dying), `TREASURE_OPS` and
  `VIA_EXTRA`. Its English messages (`data/locales/engine/en.creatures.json`) load with the expansion code
  (`EXPANSION_MESSAGES`, registered by `packages/client/src/expansions.ts`).
- **Client**: the 2D board draws a stand-in token per creature (a diamond in its controller's colour, its life, stun),
  focusable with a screen-reader name (`packages/client/src/creatureLabel.ts`); the 3D board a stand-in figure
  (`Creatures` in `packages/client/src/Board3D.tsx`) playing the stand-in clips; both switch to `creature-<kind>`
  models (approved; clips in `data/art/clips.json` `creature`). Tap the creature to activate it, then squares to
  move it (`moveSquaresFor`) and foes to attack; keys: arrows step it, X lists its attacks, Escape ends the
  activation.
- **Base and Malefic Curses cards on creatures** (wiz-war-pjh.1.19): `packages/engine/src/creatureCards.ts` wraps each
  card that names creatures (`extend`): creature variants are added only while creatures are on the board, a creature
  target gets the card's effect on it, and area and line cards (Psychic Storm, Lightning Bolt, Chaos Shards, Prismatic
  Storm, Destroy Wall, Gravity) then reach the creatures in their area. `creatureEnter` gives creatures the bushes,
  tacks, Booby Trap, Boneyard, Bone Armor, hexes and Wall of Fire; Mutation forms on a creature set its speed, give it a
  punch (`attacksOf`), and Gnome and Golem Form's evasion and armour. In the core, `DamageInfo.sourceCreature` lets
  Fire Cloak and Pain Link strike back at the creature, `CREATURE_RULES.strong` is a creature's Strength, Disease and
  Extra Arms reach creatures, and Acid Bath burns a creature. The match option `minotaurCharge` (always, ask, never;
  wiz-war-pjh.1.20) sets whether the Minotaur's charge asks.
- **Mythology hooks** (`packages/engine/src/hooks.ts`, only with expansions): `DAMAGE_IMMUNE` (Eye of Horus,
  Thor's Hammer), `HAND_LIMIT` (Genie), `MAINTAINED_FREE` (Astrolabe), `ROOTED` (Medusa's Gaze), `DYING` (Phoenix
  Flames puts a death off while its holder decides), `CARRY_BLOCKED` (one relic or one treasure), `TURN_START`, and
  `ROLL_HOOKS` in `rng.ts` (the Astrolabe's reroll). `DamageInfo.exact` is damage nothing changes (Siren Song, Zeus'
  Fury). The Minotaur's charge is a `choice` for its controller when a wizard enters its sight.
- **Bestial golden, restore and soak** (BF-5.2): five `bf-*` games in `packages/engine/test/golden.test.ts`; restore
  fixtures `match-bf-totem.json`/`replay-bf-totem.json` (Totem and Draconic, spirits on the board, a creature acting;
  `generate-bestial-2.ts`), also replayed on the client's on-demand path (`expansionRestore.test.ts`);
  `tools/expansion-soak.ts --expansion bestial-forces [--schools ...]`; `perf3dCreatures` with
  `Scenario.creatures` ([bestial-forces-2026-12-12.md](../perf/bestial-forces-2026-12-12.md)).
- **Restore and e2e**: `packages/server/test/fixtures/stored/generate-bestial.ts` (a match stopped mid-activation),
  `packages/client/e2e/creatures.mjs` (suites `creatures`, `creaturesPhone`, and in 3D `creatures3d` and
  `creatures3dPhone`, which tap the creature's body through `__wizwar3d.cam.creature`; scenario `creature-scenario.json`).
- **AI** (`packages/ai/src/creatures.ts`): an activation is one compound action in the search (`simulate` plays a
  greedy plan after `activateCreature`), creatures add to `evaluate` (`creatureValue`), and Casual activates them
  without search.

## Engine concepts

| Concept | Where | Notes |
|---|---|---|
| Hexes | `packages/engine/src/hexes.ts` (`HEXES`, `triggerHexes`, `canHexAt`) | A permanent effect on a square with `data.hex`; triggered from `enterSquare` through `setEnterHook` (rules.ts) and only when the match has expansions; Dispel ends it like any effect |
| Teleportation rule | `teleportWizard` in `hexes.ts` | Ignores edges and objects on the way, wraps at map edges and portals (`step`), 1 damage per Stone Block end square; used by Hex of Teleportation and Dematerialize; the base Teleport uses it only with the `teleportRule` match option (straight lines, `packages/engine/src/cards/neutral.ts`) |
| Same-sector range | `Range` `'sector'`, `inRange` (`targeting.ts`) | Target square on the caster's sector board |
| Flash energy | `canBoostSpeedWith` (`engine.ts`, `legal.ts`) | `energyKind: 'flash'` cards boost spells only; Curse of Ice blocks speed boosts too |
| Curse trait spells | `cards/hexcraft.ts`, `startTurn` (Curse of Fire's burn), `baseSpeed` (Curse of Ice), `hitWizard` (Fire ends Curse of Ice) | As the base Acid Bath |
| Counter Curse | `counterCursed` (`hexes.ts`), `castRestricted` | The cursed caster can't cast counter spells while its tokens last |
| Beguile | `beguiledFrom` (`hexes.ts`), `castVariants` and `cast` (`engine.ts`) | The caster's next neutral or extra attack spell is cast from the target's square; cleared by that cast or a move |

| Random energy | `energyValueOf`, `committedEnergy` (`engine.ts`) | `energyKind: 'random'` and `randomEnergy` cards list as bonus + 2 and roll one die (logged) when spent on a cast, use, counter or boost |
| Prismatic Mist | `mistAt`, `MISTS` (`hexes.ts`) | One effect over several squares (`data.mist`, `data.squares`), triggered like a hex; drawn by `MistMarkers.tsx` |
| Hooks | `packages/engine/src/hooks.ts` | `AFTER_FRAME` (Dematerialize's teleport, Yank!), `BEFORE_HIT` (Dematerialize halves), `AFTER_HIT` (Nevermind; `f.mods.dealt` records damage per wizard), `PUNCH` (Chaos Claws), `SEES` (Second Sight), `DAMAGE_TAKEN` and `ENTER` (Bone Armor, Boneyard), `OBJECT_GONE` (Boneyard shatters), `STEP_THROUGH` (Cloak of Shadows, in `checkStep`), `CAST_ORIGINS` (Skull Servant: `castFrom` variants in `castVariants`), `SQUARES_MOVED` (Rotate Sector carries creatures, hexes and Prismatic Mist on the turned sector, wiz-war-g57v; called from `cards/neutral.ts` with a `SquareMove` that Swap Sectors and Trade Lairs, specs/019, reuse), each called from `engine.ts`, `rules.ts`, `targeting.ts` or `hexes.ts` |

Every expansion check is behind `s.config.expansions`, so base matches never take these paths.

## Client

Prismatic Mist draws the `prismatic-mist` model on each of its squares: in 3D through
`packages/client/src/MistMarkers3D.tsx` (kept out of the 2D app's bundle), on the 2D board from above over the rounded
squares of `packages/client/src/MistMarkers.tsx` (tokens `--mist-*`), which are its stand-in. Boneyard and Skull Servant
are board objects drawn by their models (`boneyard`, `skull-servant`; the servant's witchfire ring is `team`, tinted
with its owner's colour). All three come from `tools/blender/mc_props.py`. Chaos's card colour is `#4a4f9c` and effect
colour `#9fa8ff`; Necromancy's `#3f5f55` and `#9cf0d0`. Each school casts with its own swell (`cast-hexcraft`,
`cast-chaos`, `cast-necromancy`) and the Chaos and Necromancy spells add their own sound just after it (`CARD_SOUND` in
`packages/client/src/sfx.ts`, sheet `sfx-curses`). The Chaos and Necromancy art is in review (wiz-war-pjh.1.18).
Mythology's card colour is `#2c6e8f` and effect colour `#7fd4ff`; its creatures and relics have their own sounds
(sheet `sfx-creatures`), and a creature plays its `summon-in` clip when summoned (`useCreatureActions` in
`packages/client/src/Board3D.tsx`). The Genie's attack adds a light flash at its impact frame (frame 10, `flash` in
`packages/client/src/Fx3D.tsx`). A creature leaves the view as it dies, so its `death` clip doesn't play yet
(wiz-war-fgsk).
Each hex draws as its own marker model (`hex-of-<name>`, built by `tools/blender/hex.py`): a slate hexagon inlaid
in the square, a ring in the caster's colour (`team` material) and a glowing rune that tells the hexes apart by shape
and colour (Amnesia a spiral, Lethargy a crescent moon, Pain a ring of thorns, Teleportation three swirling arrows).
`HexMarkers` (`packages/client/src/Board3D.tsx`) places it in 3D; the 2D board (`packages/client/src/Board.tsx`) draws
the same model from above. The runic ring (`.hex-marker`, tokens `--hex-*`) is the stand-in while the model loads.
Placing a hex plays `hex-place` at its square and a hex springing plays `hex-trigger` at the wizard
(`packages/client/src/sfx.ts`, sheet `sfx-effects`). Hexcraft's card colour is `#9c2f7a` and its effect colour
`#e05aa8`; its seal and the same-sector range icon are painted like the base icons (`data/art/card-icons.json`),
with vector fallbacks in `cardRender.ts`. Owyn approved all of it on 2026-12-10.

## Library and rules

The Library lists every playable card (`playableCards`) with its school and expansion as the group, and a Game filter
(all, base, Malefic Curses) in `packages/client/src/Library.tsx`; inline icons in rules text read as words in the
summary. The base sections stay as they were.

- **Library section** (wiz-war-pjh.3): `malefic-curses` (`/library/malefic-curses`, `maleficCursesEntries` in
  `packages/client/src/libraryData.ts`) groups the expansion's schools (painted seal where there is one, their cards
  as links), its cards by school (each linking to the same card in Cards and to its marker), the hexes and markers
  (the hex markers' 3D models from Tokens & objects; Prismatic Mist, Boneyard and Skull Servant until their models
  exist) and rules notes, each a paragraph of the rules section (preview type `note`). Text: `library.mc.*` in
  `data/locales/en.library.json`. One section per expansion as each becomes playable.
- **Rules reference**: `maleficCurses` (16 paragraphs: hexes placed, triggered and removed, same sector, flash and
  random energy, the die, teleporting and wrapping, the base Teleport match option, several targets, Boneyard, Skull
  Servant, Prismatic Mist, other terms) with figures (`RULES_FIGURES`: six example cards and two board snippets drawn
  from a real game, `hexes` and `teleport` in `RulesFigures.tsx`), and `bestialForces` (15 paragraphs: summoning,
  activating, creature movement and attacks, targeting, life and death, stun, carrying, transforming, Totem spirits,
  counting Totems, relics, the Drake, rulings) with six example cards and the `creatures` and `spirits` board snippets.
- **Bestial Forces Library section** (wiz-war-pjh.1.12): `bestial-forces` (`bestialForcesEntries`): schools, cards by
  school (relics grouped as Relics), the six creatures with a 3D preview (`creature-<kind>`: the approved model, with
  `CreatureStandIn` only while it loads), the six Totem spirits and rules notes. Text: `library.bf.*`.
- **Left out section** (wiz-war-420k.15): `left-out` (`leftOutEntries`) lists the 9th and 5th edition cards and the
  rules-level ideas we chose not to add, grouped by reason (overlap, energy or turn clash, feel, interface cost,
  duplicate, rules level), each linking to the 8th edition cards that cover the idea. One data file,
  `data/library/left-out.json`; names and reasons in our own words under `library.leftOut.*`.
  `packages/client/test/leftOut.test.ts` keeps it in sync with the dropped cards of
  [spec 018](../../specs/018-ninth-edition-review/spec.md) §3.2 and the skips in §4.
- Tests: `packages/client/test/rules.test.ts`, `library.test.ts`; e2e `e2e/rules.mjs`, `e2e/library.mjs`.
The longest card text (Prismatic Mist) may shrink to 16 px in the longer test languages (`RULES_SIZES`).

## AI

The beam search plays expansion cards through `listActions`. Hexes add a path cost for every wizard and the AI values
its own hexes by how well they guard its home and treasures (`HEX_COST`, `hexValue`, docs/architecture/ai.md).
`packages/ai/test/ai-expansions.test.ts` is the expansion seed set in `npm run test:ai-slow`. `tools/soak.ts` takes `SOAK_EXPANSIONS` and `SOAK_SCHOOLS` for expansion
soaks.
