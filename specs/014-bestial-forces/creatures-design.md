# Design review: creatures, Totem spirits and relics (Bestial Forces)

**Status**: proposed, awaiting Owyn's approval (BF-1.1, bead `wiz-war-pjh.1.8`). Nothing here is built. ·
**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Rulings**: [rulings.md](rulings.md) ·
**Tasks**: [tasks.md](tasks.md)

Sources: the Bestial Forces rulebook (BF p.N), the Draconic, Totem and Mythology scans and the transcription in
`data/cards/expansions/{draconic,totem,mythology}.json`. Rules are paraphrased; nothing from the reference folder is
committed.

## Open questions for Owyn

Each has a recommendation; approving this review approves the recommendations unless you say otherwise.

| # | Question | Recommendation |
|---|---|---|
| Q1 | Turn flow: how is a creature directed? | **Option A, activation mode** (below): tapping your creature starts its activation (2 movement points, shown before you confirm); then tap squares to move it and a target to attack; tapping your wizard or "Done" ends it. |
| Q2 | May creatures ship with placeholder models until the art is approved? | Yes, behind the art manifest's `placeholder` state (as the wizards were), never in a tagged release once art exists. |
| Q3 | Can two creatures share a square? Do creatures block wizards? | One creature per square; creatures never block movement or line of sight (like wizards); a creature may share a square with wizards, treasures and passable objects (R-A6). |
| Q4 | "Creatures can't attack during the first turn of the game": which turn? | The first round: until every player has had one turn (R-A10). |
| Q5 | The Minotaur's reactive attack (and the Drake's counter-summon) happen on another player's turn: prompt or automatic? | Prompt the controller in the existing counter window (`pending` decision with the turn timer), with a per-match "always / ask / never" setting for the Minotaur. |
| Q6 | Protocol: bump for everyone, or only for Bestial matches? | Bump `PROTOCOL_VERSION` 3 → 4 for everyone (one rule, like protocol 2); old clients are refused with the update banner. |
| Q7 | AI: should Casual use creatures? | Yes, greedily (one plan per creature, no search); Tactical and Competitive search compound creature plans. |
| Q8 | Optional rules More Summons and Specializations | Not in the first release (BF-L6); a follow-up bead after phase 5. |
| Q9 | MVP scope | Mythology (4 summons, Planar Call, 4 relics, its bespoke cards) on the creature core, as the spec says; Totem and Draconic follow. |

## 1. The model

### 1.1 Creatures as board entities

A creature is a new first-class entity, not a `BoardObject`: objects don't move, act, take turns or score, and
treating creatures as objects would spread `kind === 'creature'` checks through every object path. Skull Servant
(Necromancy) stays an object: it never moves or acts.

```ts
// types.ts: GameState gains (absent in every state that predates it, so restore is unchanged)
creatures?: Creature[];

interface Creature {
  id: string;              // newId(s, 'c')
  kind: CreatureKind;      // 'drake' | 'totem-spirit' | 'boggart' | 'genie' | 'grendel' | 'minotaur'
  controller: PlayerId;    // changes with Phoenix Flames
  summoner: PlayerId;      // who cast the summon card (for logs and the Library)
  pos: Pos;
  life: number;            // starting life = printed life + summoning roll; heals cap at 12 (BF-R12)
  stun: number;
  effectId: string;        // the summon card's permanent effect: discarding it kills the creature (BF-R13)
  carrying?: string;       // treasure id (Boggart only, BF-R10)
  form?: string;           // Mutation form defId while transformed (BF-R15)
  turnFlags?: { activated?: boolean; stunLimited?: boolean; reacted?: Record<PlayerId, number> };
}

type Target = ... | { kind: 'creature'; creatureId: string };
```

`CREATURES: Record<CreatureKind, CreatureDef>` is a data table (speed, life, attacks, traits, rule keys), filled from
the transcription's `creature` field (`speed: null` for the Minotaur, BF-L7). Bespoke behaviour hangs off `hooks.ts`
(new hook lists, one per rule key) so the core stays generic.

| Aspect | Rule | Engine |
|---|---|---|
| Ownership | The summoner controls it; Phoenix Flames can take control of a dying creature | `controller`; every "your creature" check reads it |
| Life | Printed + roll; damage, heal (≤ 12) | `damageTarget`, `heal` accept a creature target; the life dial in the view |
| Movement and speed | Base speed movement points per activation, moves like a wizard, never boosts (BF-R9) | `stepCreature` reuses wizard step legality (walls, the controller's doors, BF-R11; walls and doors are passable for the Totem Spirit); speed modifiers apply through `statOf(creature)` |
| Attacks | One per activation: a printed attack or a creature attack spell cast through it (BF-R6) | `creatureAttack` and `cast` with `via` (§3.1) |
| Being targeted | Only by cards whose text says creature (BF-L2), punches (BF-R14), area effects that say creature | A per-variant flag: `owcTargets` and the area helpers already say "object, wizard, or creature" in `cards/common.ts`; they gain creature targets |
| Spells on it | Maintained spells can target it (Dragon Scales, Regeneration, Adrenaline, Mutation forms) | Effects with `target.kind === 'creature'`; discarded when it dies |
| Stun | Removed at the controller's Remove Stun step; that activation is move or attack (BF-R16) | `stunLimited` flag for the turn |
| Death | Life ≤ 0, controller dies, or summon card discarded (BF-R13) | `killCreature` removes it, discards its summon card and the maintained spells on it, drops a carried treasure; one `creatureDied` hook |
| Scoring | A creature's attack that kills a wizard scores for its controller (BF-R7) | Frames record `via`; kill credit resolves to the creature's controller |
| Leaving play | Death, or Phoenix Flames moving it | No other exit; teleport-style cards move it only if they say creature |
| Carrying | No treasure or items; picked up or stolen ones drop in its square; the Boggart carries one treasure (BF-R10) | `carrying`; the Boggart's base shows the treasure marker |

### 1.2 Totem spirits

The six Spirits (Bear, Cat, Owl, Raven, Serpent, Wolf) are created **board objects**, as the scans say ("create 1
Spirit in target empty square; 1 damage or 1 crack destroys it"). They reuse the object path built for Boneyard and
Skull Servant: `BoardObject { kind: 'spirit-bear', effectId, ownerId }`, a permanent maintained effect, destroyed by
1 damage or 1 crack (the object's `cracksToDestroy: 1`, `damageToDestroy: 1`).

Auras are rows in a `TOTEM_AURAS` table applied by the existing modifier and global-rule tables while the owner
maintains the spirit and stands in its sector (BF-L5):

| Spirit | Aura | Table |
|---|---|---|
| Bear | −2 damage taken | modifier `damageTaken` |
| Cat | +1 free square after spending a movement point into the sector | movement hook |
| Owl | LOS to everything in the sector when casting | `losSector` targeting rule |
| Raven | Keep energy on temporary spells at Time Passes | global rule `keepTokens` |
| Serpent | Other wizards entering or starting in the sector: −1 base speed, 1 unreducible damage | enter-sector hook |
| Wolf | +2 damage when your attack damages a wizard | modifier `attackBonus` |

`totemsInPlay(s)` (every Totem card on the board: the spirits and the Totem Spirit creature, BF-L4) and
`maintainedTotems(s, pid)` (Feral Strike's comparison) feed Spiritual Infusion, Primal Scream, Feral Strike, Summon
Totem Spirit's attack and Wrath of the Ancestors.

### 1.3 Relics

A relic is an item card with `traits: ['relic']`. The carry rule (BF-R17) is one predicate,
`carriesRelicOrTreasure(s, pid)`, checked by pick-up, steals (Raking Talons, Treasure Lust), the treasure path and a
post-action "drop extras" step. A carried relic shows its marker in the wizard's base like a treasure (2D and 3D);
dropping it leaves the marker in the square. A relic is not a treasure for Deadly Treasures or scoring.

| Relic | Passive | Engine |
|---|---|---|
| Eye of Horus | No magical damage | item modifier `noMagicalDamage` |
| Hermes' Sandals | Once per turn: base speed +1 + d6 | `useItem` with a once-per-turn flag |
| Ilmarinen's Astrolabe | Reroll one die once per turn; maintained spells don't count toward hand size | `rollDie` reroll hook (a `pending` choice for its carrier); hand-size modifier |
| Thor's Hammer | No lightning damage; throw for 3 (destroys a cracked wall or door), returns | modifier + `useItem` attack |

### 1.4 Every card that creates or affects them

| Card | School | Creates / affects | Notes |
|---|---|---|---|
| Summon Drake | Draconic | creates Drake | guard: other wizards can't pick up a treasure in its square; counter-summon in the pick-up window anywhere in your home sector |
| Summon Totem Spirit | Totem | creates Totem Spirit | moves through walls and doors; attack = Totems in play |
| Summon Boggart / Genie / Grendel / Minotaur | Mythology | create creatures | Boggart carries and evades (1-2); Genie +2 hand size and casts from its square; Grendel damage or cracks; Minotaur LOS move and reactive attack |
| Planar Call ×4 | all three | draws a creature card, or 2d6 to a creature | deck search from the bottom; "not an attack" (no VP, no Mist Body interaction) |
| Phoenix Flames | Mythology | takes control of a dying creature | post-damage window (MC-3.3) |
| Embrace of Jorogumo, Medusa's Gaze, Zeus' Fury | Mythology | target creatures | `placeAtCaster`, `rooted`, multi-target |
| Dragon Scales, Regeneration, Adrenaline | Draconic | buff a creature | effects on a creature target |
| Fearsome Bite, Flame Breath, Raking Talons, Tail Slap, Winged Strike | Draconic | creature attack spells (CA) | castable by a wizard or through a creature |
| Magic Resistance | Draconic | counter for you or your creature | |
| Feral Strike, Primal Scream, Wrath of the Ancestors, Spiritual Infusion | Totem | count Totems | |
| Spirits ×6 | Totem | Totem objects | §1.2 |
| Eye of Horus, Hermes' Sandals, Astrolabe, Thor's Hammer | Mythology | relics | §1.3 |
| Base and Malefic cards that say "object, wizard, or creature" (Ka-Bong!, Fireball, Lightning Bolt, Zot!, Destroy Wall, Fire Darts, Wizardblade, Mental Force, Psychic Storm, Acid Bath, Hex of Pain, Drain Life, Chaos Shards, …, ≈ 45 entries) | base + MC | hit creatures | already printed; the helpers gain the creature target, one scenario test per helper family, not per card |
| Mutation forms (Big Man, Golem, Werewolf, Gnome, Slime), Adrenaline, Strength, Disease | Mutation | transform or buff a creature | form text overrides conflicting abilities; Big Man, Werewolf and Golem give it a punch (BF-R15) |

## 2. Turn flow: how players direct creatures

The rule (BF-R5): activating a creature costs **2 of the wizard's movement points**; each creature once per turn;
while it acts the wizard can't move and casts only counters; it may move (its own speed) and make one attack; then
the wizard's turn resumes.

### Options

| | A. Activation mode (recommended) | B. Free interleaving | C. Creature phase after Move and Cast |
|---|---|---|---|
| How | `activateCreature` (−2 MP) opens an activation; `creatureMove` / `creatureAttack` / `endActivation`; then the wizard continues | creature steps and attacks mixed freely with the wizard's, 2 MP charged on the creature's first action | each creature acts once after the wizard's phase, cost taken from leftover MP |
| Rules fidelity | exact | breaks "wizard can't move while it acts" | breaks "the wizard's turn resumes"; wrong for moving, activating, moving on |
| UI | tap creature (shows "−2 movement"), tap squares, tap target; clear modal state | no mode, but ambiguous whose step an arrow key makes | simple but rigid |
| Engine | one `turn.activation` field; legal moves switch on it | per-creature partial state everywhere | a new phase |
| AI | an activation is a natural compound action | huge interleaving branching | smallest branching |
| Replays and logs | one bracketed block per activation | interleaved noise | clean |

**Recommendation: A.** It is the rulebook's model and it maps to the UI working assumption ("tap the creature, then a
square"). The activation is a small state machine:

```mermaid
stateDiagram-v2
  [*] --> WizardActs
  WizardActs --> Activation: activateCreature (2 MP, not yet activated this turn)
  Activation --> Activation: creatureMove (its own points)
  Activation --> Activation: creatureAttack or cast via the creature (once)
  Activation --> WizardActs: endActivation, or nothing left to do
  Activation --> WizardActs: the creature dies
  WizardActs --> [*]: endMoveCast
```

Interactions:

- **Energy and speed cards.** A creature never boosts (BF-R9), but the wizard's boosted movement pays the 2-point
  activation cost: boosting your speed to activate more creatures is legal (R-A1). Energy for a creature attack spell
  cast through a creature comes from the wizard's hand as normal; flash energy works as for any spell.
- **Ka-Bong-style and attack counts.** A creature's attack (printed or spell) doesn't use the wizard's attack for the
  turn (`turn.attacked` untouched); the Genie's cast says so explicitly. Adrenaline on a creature gives it two attacks
  per activation. A wizard casting a CA spell himself uses his own attack.
- **Stun.** A stunned wizard who chose "attack" has 0 movement, so he can't activate; one who chose "move" can.
  A creature whose stun token was removed this turn may move or attack, not both.
- **Counters during an activation.** Other players' counters answer creature attacks as they answer wizard attacks;
  the controller may cast counters only (the existing response window).
- **Off-turn creature actions.** The Minotaur's reactive attack and the Drake's counter-summon are `pending` decisions
  for the controller in the existing response window (Q5), not activations.
- **Turn timer.** An activation runs on the wizard's turn timer; on timeout the server ends the activation, then the
  turn, as today.

## 3. Engine and protocol

### 3.1 Actions

```ts
| { type: 'activateCreature'; creatureId: string }
| { type: 'creatureMove'; creatureId: string; dir?: Dir; to?: Pos }   // `to`: the Minotaur's LOS move along the most direct path
| { type: 'creatureAttack'; creatureId: string; attack: number; target: Target; params?: Record<string, any> }
| { type: 'creatureTreasure'; creatureId: string; op: 'pickUp' | 'drop' }   // Boggart
| { type: 'endActivation' }
// cast gains `via?: string` (creature id): the creature is the caster for range, LOS and kill credit
```

`creatureId` is repeated in each action (not only implied by `turn.activation`) so logs and replays are readable and
the server can reject stale taps. `TurnState` gains `activation?: { creatureId; movement; attacks; stunLimited }`.

### 3.2 Legal-move generation

`listActions` (`legal.ts`) adds, outside an activation, one `activateCreature` per own creature not yet activated when
movement ≥ 2 (BF-L1) and not the first round for its attack (it may still move). Inside an activation it lists only
the creature's steps, its attack variants (printed attacks plus CA spells in hand with `via`), Boggart treasure ops,
counters and `endActivation`. The Minotaur's `to` targets are the squares in its LOS (bounded by the board, ≤ ≈ 30).
Variants reuse the targeting helpers with an `origin` (the creature's square); `CAST_ORIGINS` (Skull Servant) is the
precedent.

### 3.3 View

`viewFor` adds `creatures` (all public: kind, controller, position, life, stun, carried treasure, form, effects on it)
and `turn.activation`. Nothing about creatures is hidden. Totem spirits and relic markers already travel as objects
and items.

### 3.4 Protocol, replay and restore

- `PROTOCOL_VERSION` 3 → 4 (new actions, the `creatures` view field, the `creature` target kind). Old clients are
  refused with the update banner (Q6).
- `RULES_VERSION` stays 1: no existing action log can create a creature, and every new field is optional.
- Replays record the new actions like any other; the replay viewer renders activations as one grouped log entry.
- Restore: a stored-match fixture with creatures mid-activation (`packages/server/test/fixtures/stored`), and the
  existing fixtures must load unchanged.

### 3.5 Golden and parity strategy

- **Base golden hashes unchanged** (no Bestial school selected ⇒ identical setup, RNG and actions); CI already checks.
- **Expansion golden set**: 20 seeded AI games with Bestial schools, hashed; any intended change regenerates them in
  the same PR with the reason in the commit.
- **Client/server parity**: the client's highlights come from `listActions`; a parity test asserts every highlighted
  square or creature maps to exactly one legal action, and vice versa, for fixtures in and out of an activation.
- **Property tests**: a dead creature never acts; a creature never acts twice per turn; life ≤ 12; one creature per
  square; the controller's death removes all its creatures; activations always end before `endMoveCast`.
- **Scenario tests**: one per card and ruling (spec success criteria).

## 4. The AI

Creatures add actions: up to six creatures, each with ≈ 4–8 steps of movement and a few attacks, plus the Minotaur's
LOS moves and the Genie's spell casts.

- **Compound creature plans.** The beam search doesn't expand single creature steps. A plan generator turns one
  activation into ≤ 3 candidate plans per creature (attack the best reachable target, take or guard a treasure, retreat
  out of danger), each a fixed sequence of `activateCreature`, moves, an attack and `endActivation`, scored as one
  candidate. Search depth stays the same.
- **Pruning.** Plans compete with wizard actions under the existing `MAX_CANDIDATES` (70) and `PER_CARD` (6) caps;
  plans whose reach touches no enemy, treasure or threat are cut before simulation.
- **Evaluation.** Own creatures: life × threat to enemies in reach; enemy creatures: negative, plus their reach in
  the danger map; Totems through their modifier value; relics through `statOf`; the Drake's guarded treasure as held.
- **Reactive decisions.** Minotaur and Drake prompts use a one-ply check (attack if it damages an enemy).
- **Difficulty.** Casual: the best greedy plan per creature, no search. Tactical and Competitive: plans in the beam.
- **Perf risks and mitigations.**

| Risk | Mitigation |
|---|---|
| Branching from six creatures | plans, not steps; ≤ 3 per creature; reachability cut |
| Minotaur LOS moves | only squares adjacent to a target or treasure |
| Genie casts (nested spell choice) | reuse the card pruner with the Genie square as origin; one best cast |
| Simulation cost per plan | plans simulated as one batch with the existing `SIM_BUDGET` and the server's `budgetMs` |
| Regression | `test:ai-slow` with a Bestial seed set; `tools/engine-bench.ts` creature-heavy positions; gate: within 15 % of base latency |

## 5. Rendering

- **3D models.** `Creature3D` per creature: one shared GLTF per kind (cloned skeleton), its own `AnimationMixer`.
  At most six creatures can exist (each summon card is a single copy), so instancing isn't needed for skinned
  meshes; static parts (spirits, relic markers) go through `GltfInstances`.
- **Clips.** `data/art/clips.json` gains a `creature` section like `guide`: required `idle`, `walk`, `attack`, `hit`,
  `death`, `summon-in`; optional `stunned`, `special` (Minotaur charge, Boggart pick-up, Genie cast, Totem Spirit
  phase). Missing optional clips fall back (`special` → `attack`, `stunned` → `idle`).
- **Placeholders.** Until a model is approved: a school-coloured primitive (capsule body, kind glyph on a floating
  plate), the team ring and the life dial, behind the manifest's `placeholder` state (Q2).
- **2D tokens.** Live top-down renders of the models, as the wizards and other modelled pieces are drawn on the 2D
  board (wizwar-2d-render skill), with the controller's team ring, a life pip and a stun badge.
- **Phone performance.** Budget per creature ≈ 4–6k triangles, one 1k texture set, ≤ 30 bones. Animation updates
  throttled to 30 fps (15 fps for idle creatures off the camera focus); mixers paused when the board is not visible;
  frame budget gate: six animated creatures on the reference phone stay within `docs/perf` targets.
- **Camera and selection.** Tapping your creature selects it (highlight ring, reachable squares tinted like wizard
  moves, the "−2 movement" chip); the camera follows the active creature softly during an activation and returns to
  the wizard after. Enemy creatures show a reach overlay on long-press or hover.
- **Accessibility.** Each creature is a focusable board entity with a localized name, e.g. "Grendel, Ana's
  creature, 7 life, stunned, square D4" (`t('creature.label', …)`, names in `engine/en.creatures.json`). Keyboard:
  `Tab` cycles your creatures, `Enter` activates, arrow keys move the active creature, `A` opens its attacks, `Esc`
  ends the activation. Activation start and end are announced in the live region. RTL: the HUD uses start/end.

## 6. Art and audio list

GPU work runs one job at a time on the art PC; Blender time is agent time through blendermcp.

| Piece | Kind | Clips / effects | Sounds | Estimate |
|---|---|---|---|---|
| Drake | creature | idle, walk, attack (fire breath), hit, death, summon-in, special (guard) | roar, breath, hurt, death | 1.5 d |
| Totem Spirit | creature (translucent) | idle, walk, attack, hit, death, summon-in, special (phase through wall) | howl, strike, hurt, fade | 1.5 d |
| Boggart | creature | idle, walk, walk-carrying, hit, death, summon-in, special (pick up, blink-evade) | cackle, pick-up, evade, death | 1.5 d |
| Genie | creature (floating) | idle, walk (drift), attack (cast), hit, death, summon-in | whoosh, cast, hurt, vanish | 1.5 d |
| Grendel | creature | idle, walk, attack (claw), special (smash wall), hit, death, summon-in | growl, claw, smash, death | 1.5 d |
| Minotaur | creature | idle, walk, special (charge), attack, hit, death, summon-in | snort, charge, impact, death | 1.5 d |
| Spirits ×6 | objects | idle loop, appear, shatter | appear, shatter (shared), one aura sting each | 0.5 d each → 3 d |
| Relics ×4 | items + markers | static; Thor's Hammer throw and return FX | pick-up chime, hammer throw/return, sandals whoosh, reroll | 0.5 d each → 2 d |
| 2D tokens | renders | 6 creatures, 6 spirits, 4 relic markers | — | < 1 h GPU, with the models |
| FX | shaders/particles | summon portal, petrify (Medusa), web pull (Jorogumo), flame breath, tail slap, lightning chain | — | 2 d |
| Sounds | audio GPU | ≈ 30 clips above | | ≈ 1 h GPU |

Each model goes through blockout, textured and animated approvals (wizwar-art-review); total ≈ 18 days of Blender and
agent time and ≈ 2 h GPU, in line with plan.md.

## 7. Rulebook ambiguities and recommended rulings

Adds to [rulings.md](rulings.md) once approved (as BF-L8 onwards).

| # | Case | Recommended ruling |
|---|---|---|
| R-A1 | Boosting speed to pay for activations | Allowed: activation spends the wizard's movement points, however he got them |
| R-A2 | Wizard moves, activates, moves again | Allowed ("the wizard's turn resumes") |
| R-A3 | Activating after the wizard's own attack | Allowed; creature attacks are separate from the wizard's |
| R-A4 | Range and LOS of a CA spell cast through a creature | Measured from the creature; energy and cards from the wizard's hand |
| R-A5 | Counters against a creature's attack (Mist Body, Shield, Magic Resistance) | Work as against any attack; "the attacker" is the controller (he gives the energy card) |
| R-A6 | Creatures and movement | One creature per square; creatures don't block wizards, other creatures' paths or LOS; they share squares with wizards |
| R-A7 | Creatures entering traps and objects (Booby Trap, Rosebush, Wall of Fire) | Affected only where the object's text says creature; otherwise like a passable object for wizards |
| R-A8 | Teleport, Swap, Heave-Ho on creatures | Only cards whose text names creatures |
| R-A9 | Summon placement | An adjacent square reachable without passing a wall or closed door, with no creature; no legal square ⇒ the card can't be cast |
| R-A10 | "First turn of the game" | The first round (until every player has had one turn); creatures may still move |
| R-A11 | Summoner dies to the summoning roll | No creature is placed; the card is discarded |
| R-A12 | Minotaur's reactive attack | Enemy wizards only; any entry into its LOS including teleports; once per wizard's turn; not in the first round |
| R-A13 | Stun on creatures | A creature from which a token was removed this turn may move or attack, not both; one with tokens left but none removed acts normally |
| R-A14 | Kill credit | Printed attack and CA spells through a creature score for its controller; Planar Call's damage is not an attack and scores as the caster's non-attack kill rules say |
| R-A15 | Creature killing a creature | No victory point |
| R-A16 | A dying Boggart's treasure | Drops in its square |
| R-A17 | Controller concedes or leaves | His creatures die (as death) |
| R-A18 | Feral Strike's "maintained Totem spells" vs "Totems in play" | Feral Strike compares maintained Totem cards (spirits and Totem Spirit) per wizard; the others count all Totem cards on the board (BF-L4) |
| R-A19 | Fearsome Bite or speed modifiers on the Minotaur (no speed) | No effect on its movement; rooted still stops it |
| R-A20 | Phoenix Flames on a creature | Placed in the caster's square (must be legal, else the nearest legal adjacent one), life = energy, control passes; the old summon effect moves to the new controller |

## 8. Phased plan

| Phase | Bead | Content | Estimate |
|---|---|---|---|
| 1. Creature core | `wiz-war-pjh.1.8` | this review; engine (`creatures.ts`, activation, actions, targeting, death, view, protocol 4, restore fixture, property and parity tests); client (placeholders, tokens, activation UI, keyboard, a11y, e2e); AI plans | 1 + 3 + 3 + 3 = 10 d |
| 2. MVP: Mythology | `wiz-war-pjh.1.9` | Boggart, Genie, Grendel, Minotaur, Planar Call; relic rule and the 4 relics; Jorogumo, Medusa, Zeus' Fury, Energy; Mercy, Phoenix Flames, Siren Song, Wrath of Quetzalcoatl; 4 models with clips, 4 relics, 13 illustrations, sounds | ≈ 8 d engine/client + ≈ 8 d art |
| 3. Totem | `wiz-war-pjh.1.10` | spirits, auras, Totem counts, Totem Spirit; models and art | ≈ 3 d + ≈ 6 d art |
| 4. Draconic | `wiz-war-pjh.1.11` | CA spells, Drake (guard, counter-summon), Magic Resistance, Treasure Lust; art | ≈ 3 d + ≈ 4 d art |
| 5. Learning and release | `wiz-war-pjh.1.12` | Library, rules reference, Creatures lesson, golden, soak, phone perf | ≈ 4 d |

MVP (phases 1 and 2) ≈ 26 working days, with art running beside the engine work.

## 9. Architecture docs

On approval, BF-1.2 adds a Creatures section to [expansions.md](../../docs/architecture/expansions.md) (state,
activation diagram, actions, protocol 4) and updates [ai.md](../../docs/architecture/ai.md) and
[rendering-3d.md](../../docs/architecture/rendering-3d.md) with the creature plans and `Creature3D`.
