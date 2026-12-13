# Spec: 9th edition review (8th vs 9th)

**Bead**: `wiz-war-j9cc` · **Plan**: [plan.md](plan.md) · **Status**: analysis, awaiting Owyn's decisions

This spec compares the 8th edition we implement (Fantasy Flight, 2012: base rules v1.12, FAQ v1.1, Malefic Curses,
Bestial Forces) with the 9th edition (Steve Jackson Games, 2023, rules version 9.1 of January 2024). It classifies
every difference and recommends what to do. It changes no game behaviour.

Everything here is in our own words. No publisher text, scan or PDF is committed. The 9th edition rulesheet and its
text extraction live on the art share under `wiz-war-art/reference/9th_edition/rules/` (`pdf_text/` holds the
extraction). We quote nothing beyond card names and short rule references.

## Open questions for Owyn

1. **Card list access.** BoardGameGeek blocks automated fetches: the forum pages, the XML API and r.jina.ai all
   return 403 or a Cloudflare check, and the Wayback Machine was offline when we tried. So the
   [9th edition card list](https://boardgamegeek.com/thread/3099366/card-list-for-9th-edition) and the
   [5th-to-9th difference list](https://boardgamegeek.com/thread/3381649/an-exhaustive-list-of-card-differences-between-9th)
   are **not** in this review. Could you save both threads (print to PDF or HTML) to
   `wiz-war-art/reference/9th_edition/cards/`? The card comparison (§3) then needs a second pass. Until then it covers
   only the roughly 20 cards that the 9th rulesheet or public reviews name.
2. **What is this for?** Is the goal (a) better 8th edition play, by taking 9th edition ideas as options, or (b) a
   playable "9th edition mode"? This review recommends (a). Option (b) means re-creating a deck of 119 cards whose
   text we may not copy, and dropping schools, energy, transformations and creatures (§4, R-20).
3. **Six players.** The 9th edition supports 2 to 6 players, with 5 and 6 player layouts. We support 2 to 4, or 5 with
   Malefic Curses. Is a 6-player table wanted? It needs a sixth sector (layout and art), lobby, UI and AI work
   (R-15).
4. **Draw rule.** The 9th edition refills the hand to 7 at the end of each turn, with a "two cards per turn" variant
   that matches our 8th edition rule. Do you want "refill to 7" as a match option (R-03)? It makes games faster and
   swingier.
5. **New cards.** Should the classic cards that the 9th edition brings back and the 8th edition lacks (Swap Sectors,
   Shrink, Wall of Water, Illusion Wall, Throwing Star, Dagger, Remove Lock, Jam Lock and others) become an optional
   card pack of **our own design and wording**, the "Classic Grimoire" (R-21)? Or should we skip them?
6. **Treasure start.** In the 9th edition both treasures start on the Lair. In the 8th they start on the two treasure
   start squares. Is that worth offering as an option (R-08)?

## 1. Sources

| Source | Status |
|---|---|
| 9th edition rulesheet (`9th_edition/rules/WizWarRules.pdf` on the share, rules version 9.1) | read; extracted to `pdf_text/` on the share |
| 8th edition base rules v1.12, FAQ v1.1, Malefic Curses and Bestial Forces rules (`reference/rules/pdf_text/` on the share) | read |
| Our card data (`data/cards/schools`, `data/cards/expansions`), [engine.md](../../docs/engine.md), [013](../013-malefic-curses/spec.md), [014](../014-bestial-forces/spec.md), [015](../015-black-cantrip-custom-spellbook/plan.md) | read |
| 5th edition card reference (wizwar.com through the Wayback Machine) | read; it is the reference for "classic" cards and their names |
| BGG 9th edition card list and 5th-to-9th difference list | **not reachable** (open question 1) |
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

R-07a: bumping into terrain during random movement costs 1 movement and you re-roll. Check what our engine does
today for random movement into a wall. If the 8th edition rule is silent and our behaviour differs, record a ruling.

R-12a: a second attack after a fully countered attack. A clean, self-contained option.

R-17a: a simultaneous death with two players left. Check the engine. The 8th edition "die before you win" rule covers
most of it, and the 9th edition states the outcome explicitly.

## 3. Card comparison

**Limits.** We cannot see the full 9th edition card list or the 5th-to-9th difference list yet (open question 1).
The 9th edition has no card scans, and card text is publisher material. So this section only covers cards that the 9th
edition rulesheet or reviews name, matched to our 8th edition data. Wherever the 9th edition's card text is not known,
the entry says **text unknown**. We have guessed none of it.

| 9th edition card | 8th edition (our data) | Change | Class | Note |
|---|---|---|---|---|
| Fireball | Elemental | text unknown | — | in both |
| Anti-Anti | Thaumaturgy, Totem | the 9th edition calls it a counter to a counter, played on your own turn; text unknown | C | in both |
| Rotate Sector | Cantrip, Thaumaturgy | 90 or 180 degrees, tokens stay, wall roll on edges | C | in both; the edge-wall die roll is new (R-11) |
| Swap Sectors | — | new to us (a 5th edition card) | N | text unknown |
| Featherweight | Mutation | text unknown | — | in both |
| Thornbush | Conjuring | 5 hits; fills the square (thrown objects bounce) | C | in both |
| Granite Cube | Stone Block (Elemental) is the closest | indestructible terrain | D | text unknown; may be a rename |
| Large Rock | Cantrip | throwable, lands in the target square | C | in both |
| Dagger | — | throwable object (a 5th edition card) | N | text unknown |
| Throwing Star | — | throwable object | N | text unknown |
| Wizardblade | Thaumaturgy | magic object; adjacent targeting | — | in both |
| Master Key | Thaumaturgy | magic object; counts against the hand limit | C | in both |
| Heartstone | Bloodshard (Alchemy) is the closest (it reduces damage taken) | magic stone that reduces damage | D | text unknown; may be a rename |
| Lockpick | Pick Lock (Cantrip, Mentalism, Thaumaturgy) | likely a rename | C | text unknown |
| Remove Lock | — | leaves a door permanently open (5th edition) | N | text unknown |
| Jam Lock ("jammed" doors) | Seal Door (Thaumaturgy) is the closest | — | D | text unknown |
| Shrink | — | a neutral that can be cast on a foe (then it counts as an attack) | N | text unknown |
| Wall of Fire | Elemental | Neutral/Counter in the 5th edition | — | in both |
| Wall of Water | — (Flood is the closest in Elemental) | a wall that can kill when it falls | N | text unknown |
| Wall of Shadow | — (Fog is the closest) | — | N | text unknown |
| Illusion Wall | — | — | N | text unknown |
| Number 2 to 6 | Energy 4, 5, 6 and the energy printed on spells | a different design (R-05) | D | — |

**Where the 8th edition already matched the 9th** (from the rulesheet): life 15/20, the 2 VP scoring, carrying one
treasure, Anti-Anti, wrap-around edges, the door rules, the first-turn attack ban, the punch, the death hand transfer,
and Heavy Items and Permanent Creations (both 8th edition optional rules that the 9th made standard).

**Rough scale.** The 8th edition has 168 base cards plus about 90 expansion cards, in schools. The 9th edition has
119 cards in one deck. The 9th edition leans on 5th edition classics (Swap Sectors, Shrink, the walls, the thrown
weapons, the locks) and has no transformations or summoned creatures in the base set, as far as the rulesheet shows.

## 4. Recommendations

Kinds: **Adopt** (a default change), **Option** (a house-rule match option, like `teleportRule`), **Ruleset** (part
of an alternative "9th edition rules" bundle), **Cards** (new cards or schools through card data and building
blocks), **Skip**.

Engine impact: **blocks** means existing building blocks; **tables** means a modifier, status or global-rule table
entry; **bespoke** means new engine code. Every option is a new `OptionalRules` field that defaults to off, so stored
matches, replays and [golden fixtures](../../docs/architecture/change-safety.md#golden-fixtures) are unchanged and
`RULES_VERSION` stays at 1. Each option adds one new restore or replay fixture. Only an **Adopt** that changes how an
existing log replays would bump `RULES_VERSION`.

| # | Recommendation | Why | Engine impact | AI impact | Estimate |
|---|---|---|---|---|---|
| R-03 | **Option** `refillHand`: refill to 7 at the end of the turn | the 9th edition's headline pacing change; good for quick casual tables | bespoke but small: the draw step in the end phase | medium: the AI's hand and discard heuristics assume 2 draws; retune and run the AI soak | 1-2 days |
| R-02 | **Option**, bundled with R-03: deal 7 at the start | goes with refill | setup only | low | 0.5 day |
| R-07a | **Adopt if it's a clarification**: a random-move bump costs 1 and re-rolls | fills a gap in the 8th edition rules | check first; if behaviour changes, it's a replay change (bump `RULES_VERSION`, golden digests) | low | 0.5 day to check, 1 day if changed |
| R-08 | **Option** `treasuresOnLair` | a different feel for the game: longer and more defensive | setup only | low to medium: the AI's treasure pathing values the start squares | 1 day |
| R-11 | **Adopt** the edge-wall roll as a ruling **if** our Rotate Sector has no defined behaviour for walls made or broken on a moved edge; otherwise skip | a clarification | check `rotateSector` in the engine; record it in the rulings | none | 0.5 day |
| R-12a | **Option** `reattackAfterCounter` | a balance knob; makes counters a trade, not a turn skip | bespoke: the attack-used flag is reset when an attack is fully countered | medium: the attack planner may try a second attack | 1-2 days |
| R-17a | **Adopt** (check): a double kill with two left means the other player wins | a clarification consistent with "die before you win" | likely already correct; add a test | none | 0.5 day |
| R-15 | **Option**, later: 6 players | real new content, but big | sector data and art for a sixth sector, layouts for 5 and 6, portal sets per count, lobby, camera, UI seats | medium: the AI already handles N players; check its performance at 6 | 2-3 weeks (art included) |
| R-21 | **Cards**: an optional "Classic Grimoire" school or pack of our own wording (Swap Sectors, Shrink, Wall of Water, Illusion Wall, Wall of Shadow, Throwing Star, Dagger, Remove Lock, Jam Lock), as an `expansions` entry | classic cards players know; fits the existing expansion and Custom Spellbook machinery | mostly blocks and tables; bespoke for Swap Sectors (moving sectors and portals), Illusion Wall (a wall that can be walked through or disbelieved), and throwing with bounce | per card: AI scoring hooks; the AI soak | 2-3 weeks for about 10 cards plus Library text, localization and art |
| R-05/R-06 | **Skip** | different design with no gain over our energy system | — | — | — |
| R-13 | **Skip** | cracks are equivalent | — | — | — |
| R-19 | **No change** | Heavy Items and Permanent Creations already exist as options; recommend a lobby preset "9th edition feel" that switches on Heavy Items, Permanent Creations, `refillHand`, the 7-card start and `treasuresOnLair` together | client lobby only | none beyond each option | 1 day |
| R-01/R-20, ruleset | **Skip** a full "9th edition rules" ruleset | it needs the 9th edition's 119-card deck, whose text we can't copy, and it drops schools, energy, transformations, creatures and stun: most of what we've built. The preset in R-19 gives the 9th edition's feel without that cost | — | — | (the full ruleset would be 6+ weeks plus a full card design) |
| R-14, R-16, R-18, R-22, R-23, R-24, R-10 | **No action** | already the same | — | — | — |

## Success criteria

- Owyn answers the open questions and picks the recommendations to build.
- The card comparison gets a second pass once the BGG lists are on the share.
- No publisher text appears in the repo.
