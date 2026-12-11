# Rulings: Malefic Curses

**Spec**: [spec.md](spec.md) · Sources: `rules/Wizwar-malefic-curses-rules.pdf` (cited as MC p.N),
`rules/Wizwar_FAQ_errata_v1.1.pdf` (FAQ), `rules/Wizwar-base-rules.v1.12.pdf` (Base p.N). Paraphrased; no verbatim
quotes. Each ruling gets a scenario test when its card is built.

## Rulebook

| # | Topic | Ruling (paraphrase) | Source | Engine today |
|---|---|---|---|---|
| MC-R1 | Schools and setup | Hexcraft, Chaos and Necromancy join the selectable schools; a purple wizard and fifth sector board allow five players | MC p.2 | Schools: new. Five players: out of MVP scope |
| MC-R2 | Flash energy | When casting a spell the player may discard one flash energy card to fuel it; flash energy never boosts speed | MC p.2 | New (`energyKind: 'flash'`) |
| MC-R3 | Random energy | A Random Energy card gives one die plus its printed bonus; any Magic card showing the random-energy icon gives one die when used for energy; usable for speed or spells | MC p.2 | New (`energyKind: 'random'`, `randomEnergy: true`) |
| MC-R4 | Random magic | "The result of 1 die" means roll and apply the result as the card says | MC p.3 | `s.rng` dice exist |
| MC-R5 | Same-sector range | A target on the same sector board as the caster | MC p.3 | New range `sector` |
| MC-R6 | Hex placement | A hex goes in an empty square in the caster's sector, never a home base square | MC p.3 | New |
| MC-R7 | Hex nature | Not objects: can't be damaged, picked up or moved; don't block LOS or movement; permanent creations that can be dispelled | MC p.3 | New |
| MC-R8 | Hex trigger | Entering the square triggers it at once; entering again in the same turn triggers it again | MC p.3 | New |
| MC-R9 | Teleportation | Ignores walls, doors, objects and hexes on the way; objects and hexes in the end square apply; an end square that can't be occupied costs 1 physical damage and the wizard moves one more square that way, repeating | MC p.3 | Differs (see MC-L1) |
| MC-R10 | Teleport off the map | Through a portal edge: re-enter on the matching portal's edge as if the two sectors were adjacent; any other outer edge: re-enter on the opposite side | MC p.3 | Differs |
| MC-R11 | Base Teleport | The base spell Teleport follows MC-R9/R10 | MC p.4 | Match option `teleportRule` (Owyn, 2026-12-10), off by default: Teleport then goes 1 to 4 squares in a straight line (MC-L29) |
| MC-R12 | Multiple targets | Every wizard or creature affected by an attack spell is a target; if any one target cancels it, no target is affected | MC p.4 | Area attacks today: check (`area` targets) |
| MC-R13 | Stun | Stun tokens as in the base game (Time Passes, stunned turn) | MC p.4, Base p.6, p.15 | Same |
| MC-R14 | Optional: Extended Flash Energy | Only without Necromancy and Hexcraft: after choosing schools, return four random energy cards and add four random flash energy cards | MC p.4 | New `OptionalRules` flag |

## FAQ v1.1

The FAQ has no Malefic Curses entries. Base rulings that the new cards touch, all already in the engine:

- One energy card per action (Add excepted): applies to flash and random energy.
- Targets and choices are made when the spell is cast: applies to Terrify, Screaming Skull, Prismatic Bolt's second
  target is chosen after the first roll (the card says "Then, you may"), so it is a choice at resolution (MC-L6).
- Only counters and timing-specific spells can be cast while another resolves: Dematerialize, Delay Death, Yank!,
  Ghost Shield and Counter Curse are counters.
- Mundane cards are played, not cast; "not an attack" damage scores no victory point (Hex of Pain, Prismatic Mist,
  Boneyard, Prismatic Storm's self-damage).

## Literal readings (FAQ silent; rulebook followed literally, for Owyn)

| # | Case | Literal reading used |
|---|---|---|
| MC-L1 | Teleport rule vs today's Teleport | Applied to every teleport in expansion matches only (assumption 6) |
| MC-L2 | "Empty square" for hexes | No wizard, object, treasure or other hex in it |
| MC-L3 | Being pushed or teleported into a hex | Counts as entering: it triggers (the teleport rule says end-square hexes apply) |
| MC-L4 | Hex of Lethargy "on his turn" | Ends the Move and Cast phase only when the entering wizard is the active player |
| MC-L5 | Card with the random-energy icon used as an energy card | Gives one die of energy (MC-R3), like a Random Energy card with +0 |
| MC-L6 | Prismatic Bolt's second target | Chosen after the first damage, not at cast |
| MC-L7 | Powerstone (+1 to a spell's energy) with random energy | Added after the roll |
| MC-L8 | Prismatic Mist on a square that already has mist | Not placed (the square is not empty) |
| MC-L9 | "Creature" in Malefic Curses text | Ignored unless Bestial Forces is on |
| MC-L10 | Hexes and Dispel | Dispel can target a hex square and removes the hex (MC-R7); Negate Neutral cancels a hex as it is cast |
| MC-L11 | Counter Curse's "cannot cast counter spells" | Lasts while Counter Curse's energy tokens last (it is temporary), blocking all counters for that wizard, Anti-Anti included |
| MC-L12 | Mind Meld when one hand is empty | Still shuffles and deals: the caster may lose cards |
| MC-L13 | Bone Armor "cannot be countered" | Applies to its end-of-spell damage, which is not an attack |
| MC-L14 | Beguile's window | The caster's next cast (a neutral spell, or an attack that doesn't count against the attack limit) comes from the target's square; a move or any other cast ends the window |
| MC-L15 | Stunning Gaze and Curse of Fire/Ice when evaded | An evaded or Homunculus-stopped attack has no further effect (no stun, no lasting curse) |
| MC-L16 | Terrify's "moves as normal" | One square at a time through open edges and doors he could pass; the caster may stop early |
| MC-L17 | Nevermind's "may draw" | Always taken when the target has a card (one card per target per attack) |
| MC-L18 | Dematerialize's timing | Cast as a counter when targeted; the attack's damage to you is halved (rounded down), then you teleport 1 square at random after the attack resolves, damaged or not |
| MC-L19 | Yank!'s timing | Cast as a counter to the attack (choosing the treasure or item then); it takes effect after the attack resolves, only if you lost life to it |
| MC-L20 | Prismatic Mist "loses 2 movement points this turn" | Only on the entering wizard's own turn; otherwise nothing |
| MC-L21 | Chaos Shards' "direct line of sight" | Ordinary line of sight from your square; it is an area attack (Shield may answer, Full Shield may not) |
| MC-L22 | Dispelport's swap | Both wizards move without entering their new squares (no hexes, mist, bushes or traps) |
| MC-L23 | Delay Death's "when suffering damage" | Cast as a counter to a spell, attack or punch that threatens you; that source can't take you below 1 life, and you gain a die of life after it resolves |
| MC-L24 | Ghost Shield's reflect (3) | Only for an attack aimed at you alone; for an area attack a 3 resolves it as normal |
| MC-L25 | Bone Armor's "cannot be countered" | No counter window opens when it is cast; its end-of-spell damage is not an attack |
| MC-L26 | Skull Servant | Every line-of-sight spell is offered from the caster's square and from each of his servants' squares |
| MC-L27 | Cloak of Shadows | Lets the carrier step through any closed door (locked or not) or cracked inner wall next to him; never outer walls |
| MC-L28 | Boneyard shattering | One die roll for everyone in sight of the Boneyard, including a wizard standing on it |
| MC-L29 | Base Teleport under the teleport rule | The rule speaks of a number of squares in a direction, so with the option on Teleport is cast as a direction and 1 to 4 squares, not any path (confirmed by Owyn 2026-12-10) |
