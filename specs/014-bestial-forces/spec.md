# Spec: Bestial Forces expansion

**Bead**: `wiz-war-pjh.1` (planning: `wiz-war-1ms`, verification: `wiz-war-pjh.1.7`) · **Status**: verified against the
scans and rulebook (2026-12-09); built (creatures, Mythology, Totem and Draconic, with approved art) · **Plan**: [plan.md](plan.md) · **Tasks**: [tasks.md](tasks.md) ·
**Rulings**: [rulings.md](rulings.md) · **Depends on**: the foundations in
[Malefic Curses](../013-malefic-curses/plan.md#foundations-shared-by-all-expansions) (expansion config, lobby, flash
energy, block steps).

## Summary

Add the Bestial Forces expansion (Fantasy Flight Games, 2014): three schools, **Draconic**, **Totem** and
**Mythology**, 24 copies each (72 copies; 47 card entries, 15 + 14 + 18). Its new mechanics are **creatures** (summoned
monsters the owner activates for two movement points; each moves and makes one attack), **creature attack spells** (a
new type icon: a wizard or a creature may cast them), **Totems** (a trait on spirit creations; several cards count
Totems), **relics** (items carried in place of a treasure) and **flash energy** (as in Malefic Curses). Rules text is
transcribed as printed; all art and audio is original.

**What changed on verification.** The draft (PR #119) listed Totem, Mythology and Necromancy; the box holds
**Draconic, Totem and Mythology** (Necromancy is in Malefic Curses). Totem spirits are **board objects** you maintain
(each takes 1 damage or crack), not a bond on the wizard. Mythology's artifacts are **Relics** with their own carry
rule. "Spirit Song" is not a card: its scan file is a second Siren Song.

## Sources (never committed)

`reference/cards/{Draconic,Totem,Mythology}/*.png`, `reference/rules/Wizwar-bestial-forces-rules.pdf`,
`reference/rules/Wizwar_FAQ_errata_v1.1.pdf`. Transcription: `data/cards/expansions/{draconic,totem,mythology}.json`.

## User stories

1. **As a host**, I enable Bestial Forces and choose its schools, alone or with Malefic Curses and custom packs. (P1)
2. **As a player**, I summon a creature (paying the summoning damage roll); it appears beside me, I activate it for 2
   movement points to move and attack, it can be attacked, punched and killed, and its life and owner are clear in 2D
   and 3D. (P1)
3. **As a player**, I cast creature attack spells as my own attack or through a creature. (P1)
4. **As a player**, I create Totem spirits; their auras apply in their sector while I maintain them, and Totem-counting
   cards grow stronger. (P1)
5. **As a player**, I carry a relic (one relic or one treasure at a time) with its passive power. (P1)
6. **As a player against the AI**, the AI summons, activates creatures, attacks enemy creatures and avoids them. (P1)
7. **As a learner**, a Creatures lesson, Library entries for each creature and the rules reference explain them. (P2)
8. **As a replay viewer or after a restart**, matches with creatures replay and restore exactly. (P1)

## Card list (verified from the scans)

Key as in [Malefic Curses](../013-malefic-curses/spec.md#card-list-verified-from-the-scans), plus **S** the creature
system, **K** Totems (counting and spirit auras), **L** relics, **CA** the creature-attack type. Creature stats are
speed / printed life (the summoner adds the summoning roll to life).

### Draconic (15 entries, 24 copies)

| Card | Copies | Type · range · duration · energy | What it does | Maps to |
|---|---|---|---|---|
| Adrenaline | 1 | neutral · caster/LOS · temporary | Reprint of Mutation's Adrenaline | D (shares `mutation-adrenaline`) |
| Dragon Scales | 2 | neutral · anywhere/caster · temporary · 3 | Yourself or a creature: no fire damage, −1 damage taken | T |
| Fearsome Bite | 2 | attack + CA · adjacent · instant · 3 | d6 physical; base speed −damage until end of next turn (0: can't leave the square) | B + B+ (`roll`) + T (timed speed) |
| Flame Breath | 2 | attack + CA · LOS · instant · 3 · *Fire* | Energy fire damage to everything in a square, half (down) to everything adjacent | B (new area shape `squareAndAdjacent`) |
| Flash Energy 4 / 5 / 6 | 1 / 2 / 1 | energy · flash | | F |
| Magic Resistance | 2 | counter · anywhere · instant · 2 | The attacker gives you an energy card from hand or the attack is cancelled | N |
| Planar Call | 1 | neutral · caster/LOS · instant · 2 | Draw the first creature from the bottom of the deck, or 2d6 damage to a creature (not an attack) | S + N (deck search) |
| Raking Talons | 2 | attack + CA · adjacent · instant | Energy physical damage, or take a carried treasure or item | B + N (take) |
| Regeneration | 2 | neutral · anywhere/caster · temporary · 3 | Heal 1 now and 1 per token removed at Time Passes | B (`dot` with heal) |
| Summon Drake | 1 | neutral + counter · adjacent · permanent · 2 · *Creature* | Drake 3 / 5: 3 fire damage adjacent; guards treasures in its square; may be summoned onto a wizard picking up a treasure in your home sector | S + N (guard, counter summon) |
| Tail Slap | 2 | attack + CA · anywhere · instant · 3 | Target up to energy squares away around corners; d6 physical; drops an item or treasure | B+ (path range, `drop`) |
| Treasure Lust | 1 | neutral · caster · temporary · 3 | Your attacks: the target may drop a relic or treasure, else +3 damage | T (on-attack hook) + N |
| Winged Strike | 2 | attack + CA · LOS · instant · 3 | Move into the target's square by the most direct path, 3 physical | B+ (`moveTo` path) |

### Totem (14 entries, 24 copies)

| Card | Copies | Type · range · duration · energy | What it does | Maps to |
|---|---|---|---|---|
| Anti-Anti | 1 | counter · anywhere · instant · 3 | Reprint | D |
| Feral Strike | 2 | attack · adjacent · instant | d6 physical; with more Totems than the target, can't be reduced, cancelled or evaded | B + K (count) |
| Negate Neutral | 1 | counter · anywhere · instant | Reprint | D |
| Planar Call | 1 | as Draconic's | | S + N |
| Primal Scream | 2 | attack · anywhere · instant | Every wizard takes damage = Totems in his sector | B (area) + K |
| Spirit of the Bear / Cat / Owl / Raven / Serpent / Wolf | 2 each | neutral · adjacent · permanent · *Totem, Creation* | Spirit object (1 damage or crack); aura in its sector while you maintain it: −2 damage taken / +1 free square / LOS to the sector when casting / keep temporary tokens / enemies −1 speed and 1 damage / +2 damage on your attacks | K (aura table over the object path) |
| Spiritual Infusion | 2 | energy · variable | Energy = 1 + Totems in play | F-like (`energyKind: 'totem'`) |
| Summon Totem Spirit | 1 | neutral · adjacent · permanent · 2 · *Totem, Creature* | Totem Spirit 3 / 4: moves through walls and doors; attack = Totems in play | S + K |
| Wrath of the Ancestors | 2 | counter · anywhere · instant | When a wizard picks up a treasure in your home sector: 2 + your Totems damage | N (pick-up counter window) + K |

### Mythology (18 entries, 24 copies)

| Card | Copies | Type · range · duration · energy | What it does | Maps to |
|---|---|---|---|---|
| Embrace of Jorogumo | 2 | attack · LOS · instant · 3 | Pull the target into your square, 1 damage, 1 stun | B+ (`placeAtCaster`) |
| Energy 4 / 5 | 2 / 1 | energy | | D |
| Eye of Horus | 1 | item · caster · permanent · *Relic* | No magical damage | L + T |
| Hermes' Sandals | 1 | item · caster · permanent · *Relic* | Roll during your turn: base speed +1 + d6 this turn | L + T + B+ (`roll`) |
| Ilmarinen's Astrolabe | 1 | item · caster · permanent · *Relic* | Reroll any die once; maintained spells don't count against hand size | L + N (reroll hook) |
| Medusa's Gaze | 2 | attack · LOS · instant | 1 damage, can't leave the square until the end of the next turn | B + T (`rooted`) |
| Mercy of Quetzalcoatl | 1 | counter · caster · instant · 2 | Reduce one source's damage to 0; gain half (down) | B (Shield path) + N (heal) |
| Phoenix Flames | 1 | counter · caster/LOS · instant · 2 | At 0 life: a wizard survives at home with life = energy; or take control of a dying creature | N |
| Planar Call | 2 | as Draconic's | | S + N |
| Siren Song | 2 | attack · LOS · instant | 4 damage, less 1 per card the target chooses to give you; can't be cancelled, evaded or modified | N |
| Summon Boggart | 1 | neutral · adjacent · permanent · 2 · *Creature* | Boggart 4 / 2: can't attack; carries one treasure; evades attack spells on 1-2 | S + N |
| Summon Genie | 1 | neutral · adjacent · permanent · 2 · *Creature* | Genie 3 / 4: +2 hand size; attack = draw 1 and cast a spell from its square | S + N (cast-from-square, shared with Beguile) |
| Summon Grendel | 1 | neutral · adjacent · permanent · 2 · *Creature* | Grendel 3 / 6: 1 + d6 physical, or 1 + d6 cracks | S |
| Summon Minotaur | 1 | neutral · adjacent · permanent · 2 · *Creature* | Minotaur ~ / 4: moves anywhere in its LOS; attacks a wizard entering its LOS once per turn | S + N |
| Thor's Hammer | 1 | item · LOS · permanent · *Relic, Thrown Weapon* | No lightning damage; throw for 3, destroys cracked walls and doors, returns | L + B (item use) |
| Wrath of Quetzalcoatl | 1 | counter · anywhere · instant | Reflect a copy of an instant attack at its caster, ignoring LOS | N (shared with Ghost Shield's reflect) |
| Zeus' Fury | 2 | attack · anywhere · instant · *Lightning* | Up to energy targets: 1 lightning damage, +1 if carrying a relic or treasure | B (multi-target) + L |

### Totals

| Bucket | Entries |
|---|---|
| D / F: reprints and energy | 9 (Adrenaline, Anti-Anti, Negate Neutral, Energy 4/5, Flash Energy 4/5/6, Spiritual Infusion) |
| B / B+ / T: blocks and tables | 12 |
| K: Totem spirits and Totem counting | 6 spirits (plus K terms on 4 other cards) |
| L: relics | 4 |
| S: creature system | 9 (6 summons, Planar Call ×3) |
| N: bespoke | 7 (Magic Resistance, Treasure Lust, Mercy of Quetzalcoatl's heal, Phoenix Flames, Siren Song, Wrath of Quetzalcoatl, Wrath of the Ancestors) |

## Rules and FAQ rulings

In [rulings.md](rulings.md). Headlines: summoning (roll a die, suffer one less, unpreventable; the creature's life is
its printed life plus the roll; it appears adjacent), activation (2 movement points; while it acts the wizard can't
move and may only cast counters; once per turn; move plus one attack), creature attacks (printed attack or a creature
attack spell; kills score; none on the first turn of the game), creatures can't carry treasure or items (the boggart
can), use their owner's doors, can't hold doors, heal to at most 12, die at 0 life, when the owner dies, or when the
summon card is discarded; can be punched and transformed; stun tokens on creatures; relics (one relic or one treasure);
optional rules Extended Flash Energy, More Summons and Specializations.

## Working assumptions (assumed, pending Owyn)

As [Malefic Curses](../013-malefic-curses/spec.md#working-assumptions-assumed-pending-owyn): Malefic Curses ships
first; no summon step for player-made cards yet; creatures may ship with placeholder models until art is approved;
directing a creature is click the creature, then a square; where the FAQ is silent the rulebook is followed literally
(listed in rulings.md).

## Requirements

- **FR-001** to **FR-009** as Malefic Curses, plus:
- **FR-010** Creatures are a first-class engine entity directed by their owner, visible in `viewFor` to all players.
- **FR-011** Each creature has a 3D model with the standard clips and a 2D token (placeholders allowed until approved).

## Success criteria

- All 47 entries playable with a scenario test each; every creature, Totem and relic ruling tested.
- 200-game AI soak with Bestial schools: no error, no stuck match, AI decision latency within 15 % of base.
- Base golden hashes unchanged; restore fixture with creatures on the board.
