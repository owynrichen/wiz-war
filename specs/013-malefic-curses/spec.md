# Spec: Malefic Curses expansion

**Bead**: `wiz-war-pjh.1` (planning: `wiz-war-1ms`) · **Status**: draft plan, not built · **Plan**: [plan.md](plan.md) ·
**Tasks**: [tasks.md](tasks.md) · **Sibling**: [Bestial Forces](../014-bestial-forces/spec.md), which reuses the
foundations built here.

## Summary

Add the Malefic Curses expansion (Fantasy Flight Games, 2013): three schools, **Hexcraft**, **Chaos** and **Draconic**,
24 copies each (43 unique cards counting each energy value as its own card, 72 copies), playable alongside the six base schools (and player-made packs), chosen
per match in the lobby. Rules text is transcribed as printed (Owyn's licensing decision,
`docs/release/licensing-review.md`); all art and audio is original.

## Sources (never committed)

`wiz-war-art/reference/` on the art share, or `reference-private/` after `npm run art:fetch-reference`:
`cards/{Hexcraft,Chaos,Draconic}/*.png`, `rules/Wizwar-malefic-curses-rules.pdf`, `rules/Wizwar_FAQ_errata_v1.1.pdf`.

**Planning caveat.** The share was not mounted while this plan was written, so the card list below comes from the
scan file names (in git history before `590ca33`, which held their names but no OCR text) and the one-line
summaries are **unverified recollections**, marked as such. Task MC-0.1 transcribes every card from the scans, and
MC-0.2 re-checks this spec's mapping; nothing is built before both are done.

## User stories

1. **As a host**, I turn on Malefic Curses in the lobby, then pick schools from all nine (or let it pick three at
   random), so a match can use the new schools. (P1)
2. **As a player**, I cast a curse on an enemy wizard; it stays on them, triggers on the printed condition, shows on
   their wizard and in their status list, and can be removed by Counter Curse, Dispel or as the card says. (P1)
3. **As a player**, I play Flash Energy and Random Energy cards with the printed rules. (P1)
4. **As a player**, I summon a Drake (Summon Drake, Planar Call) that acts on my turn (see Bestial Forces' creature
   system, built first here if Malefic Curses ships first). (P2)
5. **As a player against the AI**, the AI casts, counters, removes and plays around curses at every difficulty. (P1)
6. **As a learner**, the Library, rules reference and a short tutorial lesson explain curses and the new energy
   cards in every supported language. (P2)
7. **As a replay viewer or after a server restart**, a Malefic Curses match replays and restores exactly. (P1)

## Card list (provisional, from scan names; summaries unverified)

Key for **Maps to**: **D** data only (a reprint of a base card, or an energy card); **B** building blocks as they
are; **B+** building blocks with a small new step or condition (listed in plan.md); **T** the modifier, status or
global-rule tables; **C** the new curse table; **F** the new flash-energy rule; **R** the new random-energy rule;
**S** the new creature (summon) system; **N** bespoke engine code.

### Hexcraft (13 unique, 24 copies)

| Card | Copies | What it does (unverified) | Maps to |
|---|---|---|---|
| Beguile | 1 | Control an enemy wizard's movement briefly | N |
| Counter Curse | 1 | Remove a curse (counter or cast) | C |
| Curse of Fire | 2 | Curse: fire damage when the cursed wizard does the trigger | C |
| Curse of Ice | 2 | Curse: slows / freezes the cursed wizard | C + T |
| Flash Energy 6 | 3 | Energy card with the flash rule | F |
| Flux Shield | 1 | Counter that blocks an attack spell (shared with Chaos) | B |
| Hex of Amnesia | 2 | Curse: discard cards | C + B+ (discard step) |
| Hex of Lethargy | 2 | Curse: less speed / fewer actions | C + T |
| Hex of Pain | 2 | Curse: damage each turn | C + T (`dot`) |
| Hex of Teleportation | 2 | Curse: teleported when triggered | C + B |
| Scourge | 2 | Attack spell | B |
| Stunning Gaze | 2 | LOS stun | B |
| Terrify | 2 | Push the target away | B |

### Chaos (14 unique, 24 copies)

| Card | Copies | What it does (unverified) | Maps to |
|---|---|---|---|
| Chaos Claws | 2 | Physical attack, random damage | B + R (roll formula) |
| Chaos Shards | 2 | Attack, random damage | B + R |
| Dematerialize | 2 | Become intangible / remove an object | N |
| Dispelport | 1 | Dispel, then teleport | N (Dispel is bespoke) |
| Flux Shield | 1 | Shared with Hexcraft | B |
| Mind Meld | 1 | Share or swap hands with a wizard | N |
| Nevermind | 2 | Counter: cancel a spell | B |
| Prismatic Bolt | 2 | Bolt of a random element | B + R |
| Prismatic Mist | 2 | Board-wide or area chaos effect | T (global) or N |
| Prismatic Storm | 2 | Area attack of a random element | B + R |
| Random Energy +2 | 3 | Energy of a die roll + 2 | R |
| Random Energy +3 | 1 | Energy of a die roll + 3 | R |
| Second Sight | 2 | Look at / draw cards | B |
| Yank! | 1 | Pull a wizard toward you (shared with Necromancy) | B+ (pull step) |

### Draconic (16 unique, 24 copies)

| Card | Copies | What it does (unverified) | Maps to |
|---|---|---|---|
| Adrenaline | 1 | Reprint of the Mutation card | D |
| Dragon Scales | 2 | Less damage taken | T (status or modifier) |
| Fearsome Bite | 2 | Physical attack, stuns | B |
| Flame Breath | 2 | Fire attack in a line or cone | B (area) or N (shape) |
| Flash Energy 4 / 5 / 6 | 1 / 2 / 1 | Energy cards with the flash rule | F |
| Magic Resistance | 2 | Resist spells (roll to ignore) | T (status) + B+ |
| Planar Call | 1 | Bring a creature into play | S |
| Raking Talons | 2 | Physical attack | B |
| Regeneration | 2 | Heal each turn | T (`dot` with negative amount, or `hot` status) |
| Summon Drake | 1 | Summon the Drake creature | S |
| Tail Slap | 2 | Physical attack with knockback | B |
| Treasure Lust | 1 | Draw toward / grab treasure | N |
| Winged Strike | 2 | Move then attack | B+ (move step) |

## Rules changes and FAQ rulings to capture (MC-0.2)

From the Malefic Curses rulebook and FAQ v1.1, each recorded in `specs/001-wizwar-multiplayer/rules.md` (canonical
interpretation plus a citation, no verbatim quote) and, when it differs from today's engine, as a scenario test:

- **Curses**: what a curse is (a trait on persistent spells?), how it attaches (wizard, not square), how many per
  wizard, whether the caster maintains it (hand-size cost under Uncluttered Minds), when it triggers, whether Dispel
  ends it, whether it survives the caster's death, and what happens when the cursed wizard dies or transforms.
- **Flash Energy**: the timing it allows (playable out of turn? as a counter's energy?), and its interaction with
  Powerstone (+1 to spells' energy) and the modifier table's `spellEnergy`.
- **Random Energy**: when the roll happens (on play, before targets are chosen?), whether it can be re-rolled, and
  its interaction with energy-limited counters.
- **New traits or keywords** on the Draconic and Chaos cards, and how base cards (Anti-Anti, Negate Neutral, Dispel,
  Full Shield, Flood's Fire block, Fog's sight limit) treat them.
- **Optional rules** in the rulebook (e.g. any curse or variant play rules) become `OptionalRules` flags.
- **FAQ errata** for base cards that the expansion changed (each one checked against the engine; a change of base
  behaviour bumps `RULES_VERSION`).

## Requirements

- **FR-001** The expansion is off by default; a host enables it per match (`MatchConfig.expansions`).
- **FR-002** Every card's printed data and rules text (as printed) is in `data/cards/schools/{hexcraft,chaos,draconic}.json`;
  rules text is localizable like base cards.
- **FR-003** Curses are a first-class engine concept with a data table, visible state, and AI understanding.
- **FR-004** Replays and stored matches created before the expansion replay identically (golden and restore gates);
  expansion matches restore after a server restart.
- **FR-005** Player-made packs work alongside the expansion (`addToDeck`, or replacing an expansion school).
- **FR-006** Building blocks gain any new step the expansion needs only if it's safe for player-made cards; else the
  code stays bespoke.
- **FR-007** All new art and audio is original and goes through Owyn's approval (art manifest).
- **FR-008** Every new player-visible string is localized (constitution III).

## Success criteria

- All 43 cards playable, each with a scenario test of its printed behaviour; FAQ rulings each have a test.
- The AI-vs-AI soak (`tools/soak.ts`) with expansion schools finishes 200 games with no engine error and no stuck
  match; decision latency within 10 % of the base-game budget.
- Golden hashes for base games unchanged by every PR (or a recorded `RULES_VERSION` bump with fixtures).
- Library, rules reference and one tutorial lesson cover curses and the new energy cards; `npm run soak:i18n` passes.
