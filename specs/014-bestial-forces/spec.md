# Spec: Bestial Forces expansion

**Bead**: `wiz-war-pjh.1` (planning: `wiz-war-1ms`) · **Status**: draft plan, not built · **Plan**: [plan.md](plan.md) ·
**Tasks**: [tasks.md](tasks.md) · **Depends on**: the foundations in [Malefic Curses](../013-malefic-curses/plan.md#foundations-shared-by-all-expansions)
(expansion config, lobby, flash energy, block steps).

## Summary

Add the Bestial Forces expansion (Fantasy Flight Games, 2014): three schools, **Totem**, **Mythology** and
**Necromancy**, 24 copies each (47 unique cards counting each energy value as its own card, 72 copies). Its new
mechanics are **creatures** (summoned monsters that move and fight on their owner's turn), **totem spirits** (one
animal spirit bonded to a wizard) and **mythic artifacts** (items). Rules text is transcribed as printed; all art and
audio is original.

## Sources (never committed)

`reference/cards/{Totem,Mythology,Necromancy}/*.png`, `reference/rules/Wizwar-bestial-forces-rules.pdf`,
`reference/rules/Wizwar_FAQ_errata_v1.1.pdf`. The same planning caveat as Malefic Curses applies: the share was not
mounted, the list comes from scan file names, and the summaries are **unverified**; BF-0.1 and BF-0.2 fix them.

## User stories

1. **As a host**, I enable Bestial Forces and choose its schools, alone or with Malefic Curses and custom packs. (P1)
2. **As a player**, I summon a creature; it appears on the board as a model, acts on my turn (move, attack), can be
   attacked and killed, and its life and owner are clear in 2D and 3D. (P1)
3. **As a player**, I bond a totem spirit; its bonus applies while it lasts, and a new spirit replaces the old as the
   rules say. (P1)
4. **As a player**, I carry mythic artifacts with their passive bonuses and uses. (P1)
5. **As a player against the AI**, the AI summons, directs creatures, attacks enemy creatures and avoids them. (P1)
6. **As a learner**, a Creatures lesson, Library entries for each creature and the rules reference explain them. (P2)
7. **As a replay viewer or after a restart**, matches with creatures replay and restore exactly. (P1)

## Card list (provisional; summaries unverified)

Key as in [Malefic Curses](../013-malefic-curses/spec.md#card-list-provisional-from-scan-names-summaries-unverified),
plus **K** the new totem-bond rule and **I** an item built from item blocks (modifiers and uses).

### Totem (14 unique, 24 copies)

| Card | Copies | What it does (unverified) | Maps to |
|---|---|---|---|
| Anti-Anti | 1 | Reprint of the base card | D |
| Negate Neutral | 1 | Reprint of the base card | D |
| Feral Strike | 2 | Physical attack | B |
| Primal Scream | 2 | Area stun or damage around you | B (area) |
| Spirit of the Bear / Cat / Owl / Raven / Serpent / Wolf | 2 each | Bond an animal spirit: a stat bonus or ability (strength, speed, sight, evasion…) | K + T |
| Spiritual Infusion | 2 | Empower or swap your totem spirit | K |
| Summon Totem Spirit | 1 | Summon the totem spirit as a creature | S |
| Planar Call | 1 | Bring a creature into play (shared with Mythology, Draconic) | S |
| Wrath of the Ancestors | 2 | Attack spell | B |

### Mythology (19 unique, 24 copies)

| Card | Copies | What it does (unverified) | Maps to |
|---|---|---|---|
| Energy 4 / Energy 5 | 2 / 1 | Energy cards | D |
| Eye of Horus | 1 | Artifact: sight / reveal | I + T (`seeThroughWalls`) |
| Hermes' Sandals | 1 | Artifact: extra speed | I + T (`speed`) |
| Thor's Hammer | 1 | Artifact: lightning or physical attack uses | I |
| Ilmarien's Astrolabe | 1 | Artifact with a bespoke ability | N |
| Embrace of Jorogumo | 2 | Webs / binds a wizard | N (or status) |
| Medusa's Gaze | 2 | Petrify: the target can't act | N (new `petrified` status) |
| Mercy of Quetzalcoatl | 1 | Heal | B |
| Wrath of Quetzalcoatl | 1 | Attack | B |
| Phoenix Flames | 1 | Fire attack or return from death | N |
| Siren Song | 1 | Pull a wizard toward you | B+ (`pull`) |
| Spirit Song | 1 | Draw or heal | B |
| Zeus' Fury | 2 | Lightning attack | B |
| Planar Call | 2 | Shared | S |
| Summon Boggart / Genie / Grendel / Minotaur | 1 each | Summon that creature | S |

### Necromancy (14 unique, 24 copies)

| Card | Copies | What it does (unverified) | Maps to |
|---|---|---|---|
| Bone Armor | 2 | Less damage taken | T |
| Boneyard | 2 | Bones on the board that raise undead | S + N |
| Cloak of Shadows | 1 | Invisibility | T (`invisible`) |
| Delay Death | 1 | Survive at 0 life for a time | N |
| Drain Life | 2 | Damage and heal yourself | B |
| Enervate | 2 | Weaken a wizard | T (status / `stat`) |
| Flash Energy 4 / 5 | 2 / 2 | Flash energy (rule from Malefic Curses) | F |
| Ghost Shield | 2 | Counter: block an attack | B |
| Screaming Skull | 2 | Attack / stun | B |
| Skull Servant | 1 | Summon an undead servant | S |
| Spectral Grasp | 2 | Attack through walls | B |
| Wraith Strike | 2 | Attack | B |
| Yank! | 1 | Shared with Chaos | B+ (`pull`) |

## Rules changes and FAQ rulings to capture (BF-0.2)

- **Creatures**: life, speed, attacks, whether they carry treasure or items, whether they block movement and LOS,
  whether they count as wizards for "target wizard" cards (Fireball, Stun, Dispel, Teleport), whether creature kills
  score, what happens when the owner dies, how many per player, maintained or permanent, and whether Permanent
  Creations applies.
- **Totems**: one spirit per wizard?, what ends a bond, interaction with forms (Werewolf, Golem) and Strength.
- **Artifacts**: Magic Stone trait or not, Heavy Items, drop on death, Fire destroying.
- **Undead and Boneyard**: raising from bones; interaction with Disease, Acid Bath and Flood.
- **FAQ errata** touching base cards (a change of base behaviour bumps `RULES_VERSION`).

## Requirements

- **FR-001** to **FR-008** as Malefic Curses (expansion toggle, transcription, replay and restore, custom packs, art,
  localization), plus:
- **FR-009** Creatures are a first-class engine entity with deterministic AI-free behaviour (the owner directs them),
  visible in `viewFor` to all players.
- **FR-010** Each creature has a 3D model with the standard clips and a 2D token (a live top-down render, per the
  `wizwar-2d-render` skill).

## Success criteria

- All 47 cards playable with a scenario test each; every creature and totem FAQ ruling tested.
- 200-game AI soak with Bestial schools: no error, no stuck match, AI decision latency within 15 % of base (creatures
  add actions).
- Base golden hashes unchanged; restore fixture with creatures on the board.
