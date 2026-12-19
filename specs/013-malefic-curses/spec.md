# Spec: Malefic Curses expansion

**Bead**: `wiz-war-pjh.1` (planning: `wiz-war-1ms`, verification: `wiz-war-pjh.1.1`) · **Status**: verified against the
scans and rulebook (2026-12-09); built (Hexcraft, Chaos and Necromancy) · **Plan**: [plan.md](plan.md) · **Tasks**: [tasks.md](tasks.md) ·
**Rulings**: [rulings.md](rulings.md) · **Sibling**: [Bestial Forces](../014-bestial-forces/spec.md), which reuses the
foundations built here.

## Summary

Add the Malefic Curses expansion (Fantasy Flight Games, 2013): three schools, **Hexcraft**, **Chaos** and
**Necromancy**, 24 copies each (72 copies; 41 card entries, 13 + 14 + 14, counting each energy value and each school's
own printing of a shared name as its own entry), playable alongside the six base schools (and player-made packs),
chosen per match in the lobby. The box also adds a fifth (purple) wizard and sector board. Rules text is transcribed as
printed (Owyn's licensing decision, `docs/release/licensing-review.md`); all art and audio is original.

**What changed on verification.** The draft plan (PR #119) was written from memory with the scans unreachable. Read
against the scans and the rulebook:

- Malefic Curses is **Hexcraft, Chaos and Necromancy**; Draconic belongs to Bestial Forces (Bestial Forces is Draconic,
  Totem and Mythology).
- Its headline mechanic is **hexes** (runic traps placed on squares, triggered by entering), not wizard-attached curses.
  The **Curse** trait already exists in the base game (Acid Bath): Curse of Fire, Curse of Ice and Counter Curse are
  ordinary temporary spells with that trait, close to Acid Bath.
- Other new rules: **random energy** (a die icon instead of a printed energy value, and Random Energy +2/+3 cards),
  **flash energy** (boosts spells, never speed), the **same-sector range** icon, a **teleportation** rule (random
  direction, wrap-around at map edges and portals, blocked squares), **multiple targets** (one cancel cancels all),
  and stun tokens (already in the engine). No creatures are in this box (cards say "wizard or creature" so they work
  with Bestial Forces).

## Sources (never committed)

`wiz-war-art/reference/` on the art share, or `reference-private/` after `npm run art:fetch-reference`:
`cards/{Hexcraft,Chaos,Necromancy}/*.png`, `rules/Wizwar-malefic-curses-rules.pdf`, `rules/Wizwar_FAQ_errata_v1.1.pdf`.
The transcription is in `data/cards/expansions/{hexcraft,chaos,necromancy}.json` (not loaded by the engine until
MC-1.1).

## User stories

1. **As a host**, I turn on Malefic Curses in the lobby, then pick schools from all nine (or let it pick three at
   random), so a match can use the new schools. (P1)
2. **As a player**, I place a hex in my sector; it is visible to everyone, it triggers when a wizard enters its square
   (each time), and it can be dispelled. (P1)
3. **As a player**, I play random-energy cards (the die is rolled and shown to everyone) and flash energy cards (spells
   only, not speed). (P1)
4. **As a player**, I cast Curse of Fire, Curse of Ice and Counter Curse with the printed effects, ended by the opposite
   element as Acid Bath is. (P1)
5. **As a player against the AI**, the AI places, avoids and dispels hexes and values random energy at every
   difficulty. (P1)
6. **As a learner**, the Library, rules reference and a short tutorial lesson explain hexes, random and flash energy,
   and teleportation in every supported language. (P2)
7. **As a replay viewer or after a server restart**, a Malefic Curses match replays and restores exactly. (P1)

## Card list (verified from the scans)

Icons read from the card frame: type (top left), range (top right), energy (bottom centre: a number, or a die for
random energy), duration (bottom right), trait (italic header). The full printed text is in the data files.

Key for **Maps to**: **D** data only (a reprint, or an energy card); **B** building blocks as they are; **B+** building
blocks with a new step, term or condition (plan.md); **T** the modifier, status or global-rule tables; **H** the new
hex/marker table; **F** the flash-energy rule; **R** the random-energy rule; **P** the teleportation rule; **N** bespoke
engine code. "Rnd" in Energy = the random-energy die icon.

### Hexcraft (13 entries, 24 copies)

| Card | Copies | Type · range · duration · energy | What it does | Maps to |
|---|---|---|---|---|
| Beguile | 1 | attack · anywhere · instant · 3 | Cast 1 neutral or 1 extra attack spell as if standing in the target wizard's square | N (cast-from-square, shared with Skull Servant) |
| Counter Curse | 1 | counter · anywhere · temporary · 3 · *Curse* | Cancel an attack spell on you; tokens = its energy; its caster can't cast counters while it lasts | B (`cancelFrame`) + T (new `noCounters` status on another wizard) |
| Curse of Fire | 2 | attack · LOS · temporary · *Curse, Fire* | 1 + d6 magical fire damage, then 1 fire damage each Time Passes; a Water spell ends it | B+ (`roll`) + B (`dot`) + T (end-on-element, as Acid Bath) |
| Curse of Ice | 2 | attack · LOS · temporary · *Curse, Water* | 2 ice damage; base speed 2 and no speed boosts while it lasts; a Fire spell ends it | B + T (new `speedSet`/`noSpeedBoost` modifier) |
| Flash Energy 6 | 3 | energy · flash | Boosts a spell, not speed | F |
| Flux Shield | 1 | counter · caster · instant · Rnd | Reduce damage from one source by d6 | B+ (`roll`) on the Shield path |
| Hex of Amnesia | 2 | neutral · same sector · permanent · *Creation* | Hex: an entering wizard discards d6 random cards | H + B+ (`discard`) |
| Hex of Lethargy | 2 | neutral · same sector · permanent · *Creation* | Hex: 1 stun token (2 if carrying a treasure); on his own turn his Move and Cast phase ends | H + B (`stun`) + B+ (`endPhase`) |
| Hex of Pain | 2 | neutral · same sector · permanent · *Creation* | Hex: 1 + d6 magical damage | H + B+ (`roll`) |
| Hex of Teleportation | 2 | neutral · same sector · permanent · *Creation* | Hex: teleported 3 squares in a random direction | H + P |
| Scourge | 2 | attack · LOS · instant | Damage = cards in the target's hand | B (new count `cardsInTargetHand`) |
| Stunning Gaze | 2 | attack · LOS · instant · 3 | 2 damage, then 2 stun tokens | B |
| Terrify | 2 | attack · LOS · instant · 3 | Target drops an item or treasure of your choice, then you move it up to 3 squares | B+ (`drop`, `moveTarget`) |

### Chaos (14 entries, 24 copies)

| Card | Copies | Type · range · duration · energy | What it does | Maps to |
|---|---|---|---|---|
| Chaos Claws | 2 | neutral · caster · temporary · Rnd | Punches roll on a table: 4 damage / steal 2 cards / 2 stun / your choice | N (punch hook) + B+ (`roll` table) |
| Chaos Shards | 2 | attack · anywhere · instant · Rnd | 3 damage to every wizard or creature in direct LOS; 3 cracks to each adjacent door, wall and object | B (area `losWizards`) + B+ (`crackAdjacent`) |
| Dematerialize | 2 | counter · caster · instant · Rnd | Take half the attack's damage, then teleport 1 square randomly | N (damage-halving counter) + P |
| Dispelport | 1 | counter · anywhere · instant · Rnd | Cancel an attack spell on you; you and the attacker swap squares, ignoring tokens/obstacles there | B (`cancelFrame`) + N (swap) |
| Flux Shield | 1 | counter · caster · instant · Rnd | As Hexcraft's | B+ (shared implementation by name) |
| Mind Meld | 1 | attack · anywhere · instant · Rnd | Shuffle both hands (not items or maintained spells) and deal them out evenly; you keep the odd card | N |
| Nevermind | 2 | neutral · caster · temporary · Rnd | While it lasts, an attack that deals damage lets you draw a random card from the target's hand, then discard down | T (new on-damage hook) + N |
| Prismatic Bolt | 2 | attack · LOS · instant · Rnd | 1 + d6 damage, then half (down) to another wizard or creature in LOS | B+ (`roll`, second target) |
| Prismatic Mist | 2 | neutral · same sector · permanent · Rnd · *Creation* | Mist in a square and its open neighbours; entering rolls: 2 damage / discard 2 / −2 movement / draw 2 then discard down | H (multi-square marker) + B+ (`roll` table) |
| Prismatic Storm | 2 | attack · same sector · instant · Rnd | 2d6 damage to all other wizards and creatures in your sector; you take half (down) | B (area `sectorWizards`) + B+ (`roll`, self-damage) |
| Random Energy +2 | 3 | energy · random | d6 + 2 energy (speed or spells) | R |
| Random Energy +3 | 1 | energy · random | d6 + 3 energy | R |
| Second Sight | 2 | neutral · caster · temporary · Rnd | LOS to every wizard and creature in your sector | T (new `losSector` status) |
| Yank! | 1 | counter · anywhere · instant · Rnd | After damage from an attack, steal a treasure or carried item from the attacker; it lands in your square | N (post-damage counter window) |

### Necromancy (14 entries, 24 copies)

| Card | Copies | Type · range · duration · energy | What it does | Maps to |
|---|---|---|---|---|
| Bone Armor | 2 | neutral · caster · temporary | −1 damage taken; entering your square deals 1; 1 damage around you when it ends; can't be countered | T (`damageTaken`) + N (enter and end hooks) |
| Boneyard | 2 | neutral · LOS · permanent · 3 · *Creation* | Object (1 crack): blocks LOS, not movement; entering deals d6 physical; when removed, d6 to all in its LOS | H-like object + N (on-removed burst) |
| Cloak of Shadows | 1 | item · caster · permanent · *Trinket* | Move through an adjacent door or cracked wall | T (item movement rule) |
| Delay Death | 1 | counter · caster · instant · 3 | When suffering damage: life can't go below 1, then gain d6 life | N (damage counter window) + B+ (`roll`) |
| Drain Life | 2 | attack · adjacent · instant | Damage = energy; gain half (up) | B |
| Enervate | 2 | neutral · caster · temporary | Your damaging attacks deal +1; gain 1 life when the target loses life | T (`attackDamage` + on-damage heal) |
| Flash Energy 4 | 2 | energy · flash | | F |
| Flash Energy 5 | 2 | energy · flash | | F |
| Ghost Shield | 2 | counter · anywhere · instant | Roll: resolve / cancel / reflect at the caster / cancel and both take 3 | N (reflect) + B+ (`roll` table) |
| Screaming Skull | 2 | attack · same sector · instant · 3 | 2 damage, then you move the target d6 squares | B + B+ (`moveTarget`, `roll`) |
| Skull Servant | 1 | neutral · LOS · permanent · *Creation* | Object (1 crack); you may cast LOS spells from its square | N (cast-from-square, shared with Beguile) |
| Spectral Grasp | 2 | attack · adjacent · instant · 3 | Damage = energy; LOS through adjacent walls and doors for this cast | B + T (cast-time LOS through edge) |
| Wraith Strike | 2 | attack · same sector · instant | 3 damage | B |
| Yank! | 1 | counter · anywhere · instant · 3 | As Chaos's, with a printed energy of 3 | N (shared) |

### Totals

| Bucket | Entries | Cards |
|---|---|---|
| D / F / R: energy cards | 5 | Flash Energy 4, 5, 6; Random Energy +2, +3 |
| B: blocks as they are | 3 | Stunning Gaze, Drain Life, Wraith Strike |
| B+ / T: blocks with a new step, or the tables | 15 | Counter Curse, Curse of Fire, Curse of Ice, Flux Shield ×2, Scourge, Terrify, Chaos Shards, Prismatic Bolt, Prismatic Storm, Second Sight, Cloak of Shadows, Enervate, Screaming Skull, Spectral Grasp |
| H: hexes and markers (new) | 6 | Hex of Amnesia, Lethargy, Pain, Teleportation, Prismatic Mist, Boneyard (an object with a trigger) |
| N: bespoke | 12 | Beguile, Skull Servant, Chaos Claws, Dematerialize, Dispelport, Mind Meld, Nevermind, Yank! ×2, Bone Armor, Delay Death, Ghost Shield |

So about **18 of 41** entries ride on existing systems or small additions, **6** on the new hex table, and **12** need
one-off code (more than the draft's 6: several Chaos and Necromancy counters act at new moments - after damage, or as
damage is dealt).

## Rules and FAQ rulings

Recorded in [rulings.md](rulings.md) (paraphrased with page citations, no verbatim quotes); the summary is:

- **Hexes**: placed in an empty square in the caster's sector, never a home base; not objects (no damage, no pick-up,
  don't block LOS or movement); permanent creations that can be dispelled; triggered on entering, each time.
- **Random energy**: roll one die; a Random Energy card adds its printed bonus; usable for speed or spells.
- **Flash energy**: boosts a spell, never speed (one energy card per action still applies: FAQ).
- **Same-sector range**: the target is on the same sector board as the caster.
- **Teleportation**: ignores walls, doors, objects and hexes on the way; the end square's objects and hexes apply; a
  square that can't be occupied costs 1 physical damage and the wizard carries on one square at a time; wraps at map
  edges (to the matching portal edge, or the opposite side). The rulebook applies this to the base **Teleport** too.
- **Multiple targets**: every wizard or creature affected by an attack is a target; if any one of them cancels it, none
  is affected.
- **Optional rule, Extended Flash Energy** (not with Necromancy or Hexcraft): swap four random energy cards for four
  random flash energy cards.
- The FAQ v1.1 has **no Malefic Curses entries**; its base errata are already in the engine.

## Working assumptions (assumed, pending Owyn)

Owyn has not answered the open questions; these are the plan's recommendations, used as working assumptions and chosen
to be easy to reverse:

1. **Malefic Curses ships first** (no creatures needed; Bestial Forces' creature system comes after).
2. **Player-made cards** get the new steps (`roll`, `discard`, `moveTarget`, ...) under `INTERPRETER` 3, but **no hex or
   summon step yet**.
3. **Creatures** (Bestial Forces) may ship with placeholder models until art is approved.
4. **Directing a creature**: click the creature, then a square.
5. **Where the FAQ is silent, follow the rulebook literally**, and list each such case for Owyn (rulings.md, "Literal
   readings").
6. **Base Teleport: decided by Owyn (2026-12-10, wiz-war-pjh.4).** The expansion's teleport rule for the base Teleport
   card is a match option (`OptionalRules.teleportRule`, "Teleport rule" in the waiting room), off by default, in any
   match. Expansion cards always use the rule.
7. **Giant Book of Spells** stays "all six base schools" (the base rulebook's wording predates the expansions).
8. **Quick match** stays base-only.
9. **The fifth player** (purple sector) is out of scope for the MVP (a separate bead).

## Requirements

- **FR-001** The expansion is off by default; a host enables it per match (`MatchConfig.expansions`).
- **FR-002** Every card's printed data and rules text is in `data/cards/expansions/{hexcraft,chaos,necromancy}.json`;
  rules text is localizable like base cards.
- **FR-003** Hexes are a first-class engine concept (a marker table keyed by behaviour), visible to all players.
- **FR-004** Replays and stored matches created before the expansion replay identically (golden and restore gates);
  expansion matches restore after a server restart.
- **FR-005** Player-made packs work alongside the expansion (`addToDeck`, or replacing an expansion school).
- **FR-006** Building blocks gain a new step only if it is safe for player-made cards; otherwise the code stays bespoke.
- **FR-007** All new art and audio is original and goes through Owyn's approval (art manifest).
- **FR-008** Every new player-visible string is localized (constitution III).
- **FR-009** Every die roll comes from the match RNG and is shown to all players, so replays are exact.

## Success criteria

- All 41 entries playable, each with a scenario test of its printed behaviour; each ruling has a test.
- The AI-vs-AI soak (`tools/soak.ts`) with expansion schools finishes 200 games with no engine error and no stuck
  match; decision latency within 10 % of the base-game budget.
- Golden hashes for base games unchanged by every PR (or a recorded `RULES_VERSION` bump with fixtures).
- Library, rules reference and one tutorial lesson cover hexes and the new energy cards; `npm run soak:i18n` passes.
