# Spec: 9th edition review (8th vs 9th)

**Bead**: `wiz-war-j9cc` · **Plan**: [plan.md](plan.md) · **Status**: decided 2026-12-13; implementation under the "9th edition options" epic (see [plan.md](plan.md))

This spec compares the 8th edition we implement (Fantasy Flight, 2012: base rules v1.12, FAQ v1.1, Malefic Curses,
Bestial Forces) with the 9th edition (Steve Jackson Games, 2023, rules version 9.1 of January 2024). It classifies
every difference and recommends what to do. It changes no game behaviour.

Everything here is in our own words. No publisher text, scan or PDF is committed. The 9th edition rulesheet and its
text extraction live on the art share under `wiz-war-art/reference/9th_edition/rules/` (`pdf_text/` holds the
extraction). We quote nothing beyond card names and short rule references.

## Decisions (Owyn, 2026-12-13, on wiz-war-j9cc)

1. **Card lists:** saved to the share (`9th_edition/bgg_pages/`), and the second card pass is done (§3).
2. **Goal:** take 9th edition ideas as **options** for our 8th edition game. There will be no "9th edition mode".
3. **Six players:** parked as `wiz-war-x8pb` (deferred).
4. **Refill to 7, with a 7-card start:** yes, as a match option that is off by default.
5. **Classic Grimoire pack, in our own words:** yes (§3.2).
6. **Treasures start on the Lair:** yes, as an option that is off by default. The **reattack after a fully countered
   attack** option and the **"9th edition feel" preset** are also approved.

## 1. Sources

| Source | Status |
|---|---|
| 9th edition rulesheet (`9th_edition/rules/WizWarRules.pdf` on the share, rules version 9.1) | read; extracted to `pdf_text/` on the share |
| 8th edition base rules v1.12, FAQ v1.1, Malefic Curses and Bestial Forces rules (`reference/rules/pdf_text/` on the share) | read |
| Our card data (`data/cards/schools`, `data/cards/expansions`), [engine.md](../../docs/engine.md), [013](../013-malefic-curses/spec.md), [014](../014-bestial-forces/spec.md), [015](../015-black-cantrip-custom-spellbook/plan.md) | read |
| 5th edition card reference (wizwar.com through the Wayback Machine) | read; it is the reference for "classic" cards and their names |
| BGG 9th edition card list and 5th-to-9th difference list (saved by Owyn as HTML in `9th_edition/bgg_pages/` on the share; our text extraction is in `9th_edition/cards_text/` there) | read; card names, copy counts, types and dual numbers, plus the renames and the six new effects |
| Public reviews of the 9th edition (component list, deck character) | used only for facts: 119 cards, no schools, text-only cards |

## 2. Rules comparison, topic by topic

Class: **C** = clarity fix, **B** = balance fix, **N** = new content, **D** = different design. The rules
references are to the 8th edition rulebook pages (8e p.N) and to the 9th edition rulesheet sections (9e "Section").

| # | Topic | 8th edition (what we implement) | 9th edition | Class | Better play? |
|---|---|---|---|---|---|
| R-01 | Components and deck | 168 cards in 7 schools of 24, and you pick schools per game; expansions add schools | about 119 cards in one deck, no schools; cards carry no art and no icons | D | Worse for us: schools are the 8th edition's main source of variety and a core part of our lobby, Library and AI |
| R-02 | Starting hand | 5 cards (8e p.6) | 7 cards | B | Neutral. A faster start |
| R-03 | Draw | at end of turn, discard any, then draw **up to 2** without passing 7 (8e p.7) | discard any, then **refill to 7**; the 8th edition's 2-card limit is a 9th edition optional rule | D | Faster, more explosive turns. Good for short casual games, and it weakens the hand-management skill |
| R-04 | Hand limit and things in play | 7; maintained spells count (Uncluttered Minds is an option) | 7; objects in play (such as Master Key or the stones) count | C/B | Same idea. The 9th edition counts displayed objects where the 8th counts maintained spells |
| R-05 | Energy | energy is printed on cards; spells take energy for power and duration; speed boost once a turn by discarding an energy value (8e p.8) | "Number" cards 2 to 6: the 2 and 3 cards double as spells, while 4 to 6 are numbers only. One number per action. A spell with no number has a value of 1 | D | A simpler, classic system. Ours is richer and already built; little gain |
| R-06 | Spell duration | maintained spells hold energy tokens, losing one per turn; maintaining them occupies hand slots | duration is tracked with a d6 on the card, ticking down from the end of the caster's **next** turn | D | Equivalent in effect; a component change |
| R-07 | Movement | base 3; a speed boost adds an energy value once per turn; random movement uses the d4 overlay | base 3; a number card adds movement at the start of the turn; random movement uses the d4, and **bumping into terrain costs 1 movement and you re-roll** | C/D | The bump rule is a useful clarification (R-07a below) |
| R-08 | Setup: treasures | treasures start on the two treasure start squares (8e p.6) | both treasures start on the Lair | D | Treasures on the Lair are easier to defend and slower to steal: longer games |
| R-09 | Setup: board | 2 to 4 sectors (5 with Malefic Curses); portals | 2 to 6 sectors with fixed patterns; **no portals at 5 players**, two pairs at 2 and 4 players, three pairs at 6 | N | More players; layouts are new content |
| R-10 | Board edges | wrap through the edge gaps and portals | same "around the world" wrap; portals stay put when sectors move | C | Matches the 8th edition |
| R-11 | Rearranging the board | Rotate Sector (cantrip, thaumaturgy) | Rotate Sector, plus **Swap Sectors** (exchange two sectors); a die roll decides which side keeps a wall made or broken on a moved edge | N/C | The edge-wall roll is a good clarification of a case we already have to rule on. Swap Sectors is new content (R-21) |
| R-12 | Attacks | one attack per turn; punch for 1 physical in your own or an adjacent square; no attacks on the first turn | the same, and when an attack is fully **countered, you may play another attack** that turn | B | Makes counters less of a pure tempo win for the defender. Worth an option (R-12a) |
| R-13 | Punching terrain | walls and doors take cracks from damage (3 damage = 1 crack; a stone wall breaks at 5 cracks, a door at 3) | terrain has hit points: wall 20, door 10, Thornbush 5, Granite Cube indestructible; any attack, punches included, damages terrain; d6s show the remaining hits | D | Our crack system is equivalent and coarser. Punching terrain is in the 8th edition too (attacks on objects); no change |
| R-14 | Counters | play in response to an attack on you; counters can be countered; Anti-Anti | the same; several counters may stack against one attack; "Neutral/Counter" cards work either way; neutral cards only on your own turn | C | Already matches our 8th edition engine |
| R-15 | Players | 2 to 4 (5 with Malefic Curses) | 2 to 6 | N | Bigger games; heavy engine, AI and UI work |
| R-16 | Treasure and scoring | an enemy treasure in your home base = 1 VP while it stays; a kill = 1 VP; first to 2 | the same, and carrying one treasure at a time is the same | — | Identical |
| R-17 | Winning | 2 VP or last wizard standing; dying while winning means you die first | the same, and the 9th edition spells out a double kill: if you and the last opponent die together, the **other** player wins | C | A useful clarification; check our engine handles it (R-17a) |
| R-18 | Death | the killer takes the hand minus carried items and maintained spells; an indirect death discards the hand and scores no VP | the killer takes the cards except object cards, discarding down to 7 | C | Matches; the 9th edition doesn't spell out indirect deaths |
| R-19 | Objects | items picked up; Heavy Items (an optional rule) ends the turn on any pickup; Permanent Creations is an optional rule | **picking up any object ends your turn** (8th's Heavy Items, now standard); created objects are permanent until destroyed (8th's Permanent Creations, now standard); dropping is free; discarding an object card before play means it never existed; thrown objects (Dagger, Large Rock, Throwing Star) land in the target square, bouncing back one square off a square-filling object | C/B | The 9th edition made two of our existing options standard. Throwing rules are mostly new content |
| R-20 | Transformations, creatures, stun, columns | Mutation forms; Bestial Forces creatures; stun tokens; columns | none of these in the base 9th edition | D | Removing them would gut content we've built; skip |
| R-21 | Card set | see §3 | see §3 | N/D | See §3 |
| R-22 | Life | starts at 15, capped at 20 | starts at 15, capped at 20 | — | Identical |
| R-23 | Doors | locked; relock when you pass; your home sector's doors are free; you can hold a door open | the same, and doors on sector boundaries that you create belong to nobody | C | Matches |
| R-24 | Line of sight | blocked by walls, closed doors and objects that block it | blocked by walls, closed doors and **terrain**, but **not** by dropped objects or wizards | C | Matches our engine's split between objects that block LOS and objects that don't |
| R-25 | Optional rules | Uncluttered Minds, Deadly Treasures, Extended Play, Giant Book of Spells, Heavy Items, Permanent Creations, Treasure Hunters, Custom Spellbook | one optional rule (draw at most 2 a turn) | D | The 9th edition folded two options into the standard rules and dropped the rest |


### Engine checks (second pass)

| Item | 8th edition rules | Our engine | Finding | Action |
|---|---|---|---|---|
| R-07a: bumping into terrain during random movement | the only random walking is Dust Cloud. Its card says a bump costs 1 movement, you stay put, and you may try again. Hex of Teleportation and the Chaos rolls teleport you in a random direction instead | `doMove` (`packages/engine/src/engine.ts`): a Dust Cloud bump costs 1 movement and logs it. The wizard stays, and the next step rolls again | **Already matches** the 9th edition (cost 1, roll again). Not silent, not wrong | none |
| R-11: walls on a rotated sector's edge | covered by the Rotate Sector card in our data: walls created on the sector's border end, and damaged or destroyed border walls are restored | `rotateSector` (`packages/engine/src/cards/neutral.ts`) does exactly that | **Not silent**: the 8th edition has a deterministic rule. The 9th edition's die roll is a **different design**, and the roll would add randomness for no gain | skip |
| R-17a: a double kill with two players left | silent on who wins. A wizard who dies while doing something that would win dies first and **cannot win** | `checkWin`: when nobody is alive, the **active** player wins, even though they died in the same action | **Wrong**: it breaks the 8th edition's "an eliminated player cannot win" rule. The 9th edition says the other player wins | fix (bead below): when all remaining wizards die in the active player's action, the active player loses. With one other player, that player wins; with several, the first of them in turn order wins (a ruling to record). Changes replay of such logs, so it's a **`RULES_VERSION` bump** with a fixture refresh |

## 3. Card comparison (9th edition vs our 8th edition data)

The 9th edition deck has 119 cards, all in one deck. Its card types are Number (4 ×8, 5 ×4, 6 ×1), Attack, Counter,
Counter/Neutral, Neutral and Item. Many spells also count as a **2** or **3** number, as our energy values do. The
list below names every 9th edition card. The "5e origin" column comes from the community difference list. The "Class"
column says how the 9th edition card relates to the classic version. **Text unknown** means the sources give only a
name or a rename, with no effect. Our 8th edition card is the match by name or by effect in `data/cards`.

Classes: **C** = clarity, **B** = balance, **N** = new content, **D** = different design, **R** = rename only.

### 3.1 Every 9th edition card

| 9th edition card (copies, number) | 5e origin and 9e change, in our words | Our 8th edition card | Class | Note |
|---|---|---|---|---|
| Number 4, 5, 6 | numbers only | Energy 4, 5, 6, and energy printed on spells | D | already ours in another form |
| Big Rock | Large Rock; more thrown damage, and boosts the punch | Large Rock (Cantrip) | B | 8th has its own values; keep |
| Buddy | now an Attack, not a Neutral | none | B | text unknown beyond the type; skip |
| Dagger | **new effect**: a stronger punch against foes only, or throw it | none | N | Grimoire |
| Drop Object ×2 | unchanged | Drop Object | — | matches |
| Fireball ×3 | unchanged | Fireball | — | matches |
| Go Away (3) | no longer also skips the foe's turn | none | B | text unknown; skip (forced movement exists in Heave-Ho) |
| Lightning ×3 | renamed Lightning Blast | Lightning Bolt | R | matches |
| Magic Fist ×3 (2), plus one more copy listed as a neutral | renamed Power Thrust; now a 2 | Powerthrust | R | matches; 8th already had energy on it |
| Power Drain | unchanged | none | — | text unknown; skip (Brain Burn and the hand-attack cards cover it) |
| Spelljam (3) | renamed No Spell | none (Negate Neutral is the nearest) | R | text unknown; skip |
| Stone Dead (3) | now a 3 | Stone Dead (Alchemy) | — | matches |
| Sudden Death | unchanged | none | — | text unknown; skip (a swingy kill card) |
| Switcheroo | renamed Swap | Swap (Conjuring) | R | matches |
| Throwing Star | renamed from the 5e Dagger | none (Fire Darts is the nearest) | R | Grimoire |
| Telepathy (2) | now a 2 | none (Second Sight is the nearest) | — | text unknown; skip |
| Teleport Foe | renamed Teleport Opponent; can't drop the foe into terrain | none (Hex of Teleportation is the nearest) | C | Grimoire |
| Thought Erasure (2) | renamed Card Erasure | none (Brain Burn and Nevermind are the nearest) | R | text unknown; skip |
| Thought Theft (3) | renamed Thought Steal; takes 2 random cards | Thought Steal (Mentalism) | B | matches by name; 8th values stay |
| Universal Solvent | **new effect**: an adjacent attack that destroys an object or hurts a wizard | Universal Solvent (Alchemy) | N | already in 8th |
| Waterbolt ×3 | unchanged | Waterbolt | — | matches |
| Anti-Anti | unchanged | Anti-Anti (Thaumaturgy, Totem) | — | matches |
| Blunt ×2 (3) | now rounds in the defender's favour | none (Shield is the nearest) | B | skip (overlaps Shield) |
| Deflect ×2 | renamed Absorb; magic only | none (Shield is the nearest) | B | skip (overlaps Shield) |
| Featherweight | unchanged | Featherweight (Mutation) | — | matches |
| Heal | renamed Reverse | none (Lifestone and Share Life are the nearest) | R | text unknown; skip |
| Reflection | renamed Full Reflection | Backlash is the nearest | R | skip (overlaps Backlash) |
| Shield ×2 | renamed Full Shield | Full Shield (Cantrip, Thaumaturgy) | R | matches |
| Split Damage ×2 | renamed from the 5e Reflection | Pain Link is the nearest | R | skip (overlaps) |
| Steal Spell | renamed Absorb Spell; attacks and counters only | Absorb Spell (Mentalism) | C | matches |
| Invisible | Counter/Neutral | Invisible (Thaumaturgy) | — | matches |
| Shrink | Counter/Neutral | none | — | Grimoire |
| Teleport | can't land on an object | Teleport (Mentalism) | C | matches (our teleport rule option covers the variants) |
| Wall of Fire | Counter/Neutral | Wall of Fire (Elemental) | — | matches |
| Wall of Shadow | renamed Wall of Fog; now Counter/Neutral; only fire clears it | none (Fog is board-wide) | D | Grimoire candidate; dropped as too close to Dust Cloud |
| Wall of Water | Counter/Neutral | none (Flood is board-wide) | — | Grimoire |
| Windrider | **new effect**: a straight-line move, or a counter that makes an attack miss | Windrider (Elemental) | N | already in 8th |
| Abolish Portals ×2 (2) | **new effect**: switch off one colour of portal | none | N | Grimoire |
| Renew Portals (2) | **new effect**: restore portals that were switched off | none | N | Grimoire |
| Add | unchanged | Add (Alchemy, Mentalism) | — | matches |
| Around the Corner | unchanged | Around the Corner | — | matches |
| Astral Projection | range cut to 3 squares; adjacent spells too | Astral Projection (Mentalism) | B | 8th values stay |
| Body of Mist | renamed Mist-Body | Mist Body | R | matches |
| Create Door ×2 | unchanged | Create Door (Conjuring) | — | matches |
| Create Wall ×2 (3) | now a 3 | Create Wall | — | matches |
| Destroy Wall ×2 (2) | now a 2 | Destroy Wall | — | matches |
| Dispel Creation (3) | now a 3 | Dispel | R | matches |
| Double ×2 | renamed Amplify; doubles only the number | none | D | skip (it fights our energy system; Add exists) |
| Drag | lost a clause about another card | Yank! is the nearest | C | skip |
| Extend | can be played later than on casting | none | D | skip (durations work differently for us) |
| Fool's Gold (3) | renamed Sucker!; a neutral answer to a treasure grab in your sector | Fool's Gold (Alchemy) | D | already in 8th |
| Granite Cube ×2 | renamed Fill Square with Stone; indestructible | Stone Block (Elemental, 8 cracks) | R/B | 8th values stay |
| Illusion Wall | unchanged | none | — | Grimoire |
| Jam Lock (2; the difference list says 3) | now a number | Seal Door (Thaumaturgy) | R | matches in effect |
| Pass Through Wall ×3 | also through Wall of Fire and doors | Pass Through Wall (Thaumaturgy) | C | matches |
| Pick Lock ×5 (2) | now a 2 | Pick Lock | — | matches |
| Power Run | unchanged | Mad Dash is the nearest | — | skip (overlaps) |
| Remove Lock | now a number | none | — | Grimoire |
| Reuse Spell | unchanged | none | — | skip (hard to balance with energy) |
| Rotate Sector ×2 | unchanged | Rotate Sector | — | matches (edge rule: §2, R-11) |
| Speed ×2 | not on the first turn | Mad Dash is the nearest | C | skip (overlaps the speed boost) |
| Stretch | **new effect**: reach anything in LOS to pick up, drop or punch | Stretch (Mutation) | N | already in 8th |
| Swap Sectors ×2 | unchanged | none | — | Grimoire |
| Thornbush ×2 | you leave by the side you came in | Thornbush (Conjuring) | C | check our Thornbush exit rule while building |
| Trade Lairs (3) | renamed Swap Home Bases; reworked targeting, and lair contents move too | none | B | Grimoire |
| Ugly (3) | doesn't work while you're invisible | none | C | Grimoire |
| Ward (2) | renamed Treasure Ward | Ward (Conjuring) | R | matches |
| Brainstone | dropping or losing it costs 2 random cards | Brainstone (Alchemy) | B | 8th values stay |
| Heartstone | renamed Bloodstone | Bloodshard (Alchemy) | R | matches in effect |
| Master Key | unchanged | Master Key (Thaumaturgy) | — | matches |
| Powerstone | unchanged | Powerstone (Alchemy) | — | matches |
| Shadowstone | unchanged | none | — | skip (text unknown; Cloak of Shadows exists) |
| Shieldstone | unchanged | none | — | skip (overlaps Bloodshard) |
| Soulstone | unchanged | none | — | skip (overlaps Delay Death) |
| Speedstone | unchanged | Speedstone (Alchemy) | — | matches |
| Visionstone | unchanged | Visionstone (Alchemy) | — | matches |
| Wizardblade | more than one number allows more than one strike | Wizardblade (Thaumaturgy) | B | 8th values stay |

**Summary.** The 9th edition has about 80 distinct cards. About 40 already exist in our 8th edition data, under the
same or a different name. The 9th edition's "brand new" effects are Universal Solvent, Windrider and Stretch, which
the 8th edition already has, plus Dagger, Abolish Portals and Renew Portals. Almost every other change is a rename
of a 5th edition card, or a spell that can now also be played as a 2 or 3, which the 8th edition's printed energy
already does. Where 9th and 8th disagree on values (Big Rock, Granite Cube, Brainstone, Astral Projection, Wizardblade),
we keep the 8th edition, because changing those would change existing play and replays.

### 3.2 Classic Grimoire: the final list

This is a new optional expansion (`classic-grimoire`) of 12 cards, all of which the 9th edition has and our 8th
edition lacks. Every card is designed and worded **by us**, in 8th edition style (energy values, our targeting
terms, cracks). We copy no 9th or 5th edition text.

| # | Card | Our design intent | Engine |
|---|---|---|---|
| 1 | Swap Sectors | a neutral that exchanges two sectors without rotating them; their portals stay put; walls on the moved borders follow the Rotate Sector rule | bespoke (shares code with `rotateSector`) |
| 2 | Trade Lairs | a neutral that swaps your home base with an enemy's, along with the treasures lying on them | bespoke (homes and scoring) |
| 3 | Abolish Portals | a neutral that switches off one portal colour, so that edge works as a plain wrap | global-rule table + board flag |
| 4 | Renew Portals | a neutral that switches every portal colour back on | global-rule table |
| 5 | Shrink | a neutral or counter: shrink yourself to dodge an attack, or shrink a foe as an attack (no punching, carrying only small items) | status table + counter block |
| 6 | Wall of Water | a neutral or counter: a water wall on an edge that can block an incoming LOS attack and collapses with damage | wall object + counter block (like Wall of Fire) |
| 7 | Illusion Wall | a neutral: a fake wall that blocks LOS but not movement, and is revealed when someone walks through it | object kind + bespoke reveal |
| 8 | Throwing Star | an item: thrown at a target in LOS for physical damage, landing in the target's square where anyone can pick it up | item + a throw block (shared with Large Rock) |
| 9 | Dagger | an item: a bigger punch against wizards or creatures (not objects), or throw it like Throwing Star | item + punch modifier |
| 10 | Remove Lock | a neutral: a door you touch is unlocked for good (Seal Door can't be applied while it's open) | door state |
| 11 | Teleport Foe | an LOS attack: teleport a foe a short distance in a chosen direction, never into a filled square | blocks (Malefic Curses teleport helper) |
| 12 | Ugly | a neutral on yourself: foes in your sector must step away at the start of their turn; it doesn't work while you're invisible | status table + an AFTER_MOVE hook |

We dropped these because they overlap an 8th edition card or clash with our energy system: Blunt, Deflect,
Reflection, Split Damage, Double, Extend, Reuse Spell, Speed, Power Run, Drag, Wall of Shadow, Go Away, Power Drain,
Spelljam, Sudden Death, Telepathy, Thought Erasure, Heal, Buddy, Shadowstone, Shieldstone and Soulstone.

## 4. Recommendations (final)

All the options are new `OptionalRules` fields that default to off. So stored matches, replays and
[golden fixtures](../../docs/architecture/change-safety.md#golden-fixtures) don't change, and `RULES_VERSION` stays
the same. Each option adds a replay fixture. The Classic Grimoire is an `expansions` entry, so matches without it don't
change either. Only the R-17a fix bumps `RULES_VERSION`.

| # | Decision | Engine | AI | Estimate |
|---|---|---|---|---|
| R-02/R-03 | **Option** `refillHand`: deal 7, and refill to 7 at the end of the turn | the draw and setup steps | retune hand and discard heuristics; soak | 2 days |
| R-08 | **Option** `treasuresOnLair` | setup | treasure pathing | 1 day |
| R-12a | **Option** `reattackAfterCounter` | reset the attack-used flag when an attack is fully countered | let the planner try a second attack | 1-2 days |
| R-19 | **Preset** "9th edition feel": Heavy Items, Permanent Creations, `refillHand`, `treasuresOnLair`, `reattackAfterCounter` | lobby only | — | 1 day |
| R-17a | **Fix**: an active player who dies in the action cannot win | `checkWin`; `RULES_VERSION` 1→2; restore fixtures | none | 0.5-1 day |
| R-07a, R-11 | **No change** (already matches, or 8th is deterministic) | — | — | — |
| R-21 | **Cards**: the Classic Grimoire (§3.2) | blocks, tables, bespoke as listed | scoring hooks per card | about 3 weeks |
| R-15 | **Parked**: six players (`wiz-war-x8pb`) | — | — | — |
| R-01, R-05, R-06, R-13, R-20, a full 9th edition ruleset | **Skip** | — | — | — |

## Success criteria

- The epic's beads land one at a time, each with its tests, fixtures, localization and docs.
- No publisher text appears in the repo.
