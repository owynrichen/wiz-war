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
7. **Unknown card text** (follow-up, 2026-12-13): assume the 5th edition text, changed by the BGG difference list. The Grimoire was re-assessed on that basis (§3.2, §3.3).

## 1. Sources

| Source | Status |
|---|---|
| 9th edition rulesheet (`9th_edition/rules/WizWarRules.pdf` on the share, rules version 9.1) | read; extracted to `pdf_text/` on the share |
| 8th edition base rules v1.12, FAQ v1.1, Malefic Curses and Bestial Forces rules (`reference/rules/pdf_text/` on the share) | read |
| Our card data (`data/cards/schools`, `data/cards/expansions`), [engine.md](../../docs/engine.md), [013](../013-malefic-curses/spec.md), [014](../014-bestial-forces/spec.md), [015](../015-black-cantrip-custom-spellbook/plan.md) | read |
| 5th edition card reference (wizwar.com through the Wayback Machine) | read; saved to `wiz-war-art/reference/5th_edition/` on the share (not committed); it is the basis for the **assumed** 9th edition text (§3.2) |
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
name or a rename, with no effect. Section 3.2 replaces each "text unknown" with an **assumed** effect (the 5th edition card plus the listed changes), and its verdicts supersede the Note column here. Our 8th edition card is the match by name or by effect in `data/cards`.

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

### 3.2 Assumed 9th edition text: re-assessing every 9th-only card

Owyn's ruling (2026-12-13): where we don't know a 9th edition card's text, **assume** it is the 5th edition card's
text and values, changed only by the BGG difference list. The 5th edition card reference has been saved on the share
(`wiz-war-art/reference/5th_edition/`: `cards.html` and `cards.txt`). The summaries below are **assumed** 9th edition
effects, given in our own short words. They are not card text.

Verdicts: **Add** (in the Grimoire), **Drop**. Overlap means a similar 8th edition card already exists. Clash means
it fights our energy, maintained-spell or turn systems. Engine says whether the card fits existing blocks, the
modifier, status and global-rule tables, the global-effect block, or needs bespoke code.

| Card | Assumed 9th edition effect (our summary) | Overlap or clash | Engine | Verdict |
|---|---|---|---|---|
| Swap Sectors | exchange two sectors without rotating them; portals stay | none | bespoke (shares `rotateSector` edge handling) | **Add** |
| Trade Lairs | swap your home base with an enemy's; you need LOS to one of the two; the objects on them move, the wizards don't; any number of treasures | none | bespoke (homes and scoring) | **Add** |
| Abolish Portals | switch off one colour of portal (you need LOS to one); that edge becomes a plain wrap | none | global-rule table + a board flag | **Add** |
| Renew Portals | switch portals back on (only after an abolish) | none | global-rule table | **Add** (paired) |
| Shrink | on yourself for a duration: attacks on you have a 50 % chance to miss, and your base move drops to 2 | none exact (Invisible differs) | status table + an evade roll (we already have evade counters) | **Add** |
| Wall of Water | made and collapses at once: every wizard within 2 squares is washed 2 squares back, with 1 physical damage per square they can't move; also a counter to fire attacks | none (Flood is board-wide and lasting) | area target + the push block (`moveTarget`) + a fire-only counter | **Add** (re-designed: the first pass wrongly treated it as a standing wall) |
| Wall of Shadow | a lasting edge wall that blocks LOS but not movement; only fire clears it; it can also be raised as a counter to an LOS attack | none (Fog is board-wide, Dust Cloud a square) | a new edge kind using the wall data (blocks LOS, not passage) + a counter block | **Add** (it was left out in the first pass; it's cheap and distinct) |
| Illusion Wall | a fake wall; each foe rolls once to see through it, and for those who don't it acts as a real wall | none | bespoke **per-player belief state**, which means hidden information in the UI, replays and AI | **Drop** (cost far outweighs the fun) |
| Throwing Star | a thrown item, 3 physical damage, which anyone can pick up afterwards | Large Rock (Cantrip) does the same | blocks | **Drop** (overlap) |
| Dagger | an item: your punch does 4 to foes (not terrain), or throw it for 4; anyone can pick it up | Mightstone is only partly similar | item + punch modifier + a throw block | **Add** |
| Remove Lock | permanently unlock a door you're next to; it still blocks LOS | Pick Lock is temporary; Seal Door is the opposite | door state | **Add** |
| Jam Lock | — | Seal Door (Thaumaturgy) | — | already in 8th |
| Teleport Foe | an LOS attack that moves a foe to any square except Granite Cube or Thornbush | Hex of Teleportation is random | blocks (the teleport helper) | **Add**, with our own range limit (energy-based) for balance |
| Ugly | instant: every foe in your LOS retreats along the shortest path until out of LOS; doesn't work while you're invisible | none | bespoke (path search out of LOS) | **Add** |
| Reflection (5e Full Reflection) | a counter: the attack hits its caster instead | Backlash only cancels and deals damage equal to the energy | bespoke (retarget an attack in the counter chain) | **Add** (a classic, and distinct) |
| Split Damage (5e Reflection) | point and duration effects halved, shared by both | Pain Link | — | **Drop** (overlap) |
| Blunt | a counter halving damage (in the 9th edition the fraction is lost) | Shield | blocks | **Drop** (overlap) |
| Deflect (5e Absorb) | a counter: −3 damage, magic only | Shield | blocks | **Drop** (overlap) |
| Heal (5e Reverse) | a counter: a damaging spell heals you instead (capped at 20) | none | counter block + a heal effect | **Add** |
| Double (5e Amplify) | doubles the number played with a spell | clash: doubling energy breaks our energy curve; Add exists | modifier table | **Drop** (clash) |
| Extend | doubles a spell's duration, even after casting | clash with maintained spells and energy tokens | modifier table | **Drop** (clash) |
| Reuse Spell | get a spell back after using it | clash: it breaks the card economy | bespoke | **Drop** (clash) |
| Speed | an extra turn (not on the first turn) | clash with the turn order | bespoke | **Drop** (clash and balance) |
| Power Run | trade life for extra movement, 1 for 1 | Mad Dash doubles movement, which is different | blocks (pay life, add movement) | **Add** (cheap, and a real choice) |
| Drag | pull a movable thing in LOS (a wizard, creature or dropped item) towards you in a straight line until it's blocked | Yank! steals instead | blocks (`moveTarget` toward the caster) | **Add** |
| Go Away | push a foe straight away by the number played (in the 9th edition there's no lost turn) | Heave-Ho; Wall of Water also pushes | blocks | **Drop** (overlap) |
| Power Drain | drain life equal to the number played | Drain Life (Necromancy) | — | **Drop** (overlap) |
| Spelljam (5e No Spell) | the foe can't cast for a duration | none exact | status table | **Drop** (a lockout that feels bad) |
| Sudden Death | 10 magic damage | none | blocks | **Drop** (too swingy against 15 life) |
| Telepathy (5e Telepath) | look at one hand once | Second Sight and Mind Meld | — | **Drop** (overlap) |
| Thought Erasure (5e Card Erasure) | name a card; the foe discards it if they hold it | none | bespoke (naming UI, AI guessing) | **Drop** (UI cost) |
| Buddy | an attack: the target can't attack you until you attack | none | status table | **Drop** (hard for the AI, and empty with two players) |
| Shadowstone | an item: physical damage you deal heals you by the same amount | Drain Life is magic, which is different | item + modifier table (a stone, so fire shatters it) | **Add** |
| Shieldstone | an item: discard an energy card as a counter that reduces damage by its value | Shield | — | **Drop** (overlap) |
| Soulstone | an item: spells can't take your last 3 life | Delay Death | — | **Drop** (overlap) |

### 3.3 Classic Grimoire: the revised list (16 cards)

All 16 cards will be designed and worded by us, in 8th edition style: energy values, our targeting terms and
cracks. We copy no 5th or 9th edition text.

| Group (bead) | Cards |
|---|---|
| Board (`420k.8`) | Swap Sectors, Trade Lairs, Abolish Portals, Renew Portals |
| Walls, doors and statuses (`420k.9`) | Wall of Water, Wall of Shadow, Remove Lock, Shrink, Ugly |
| Items and attacks (`420k.10`) | Dagger, Teleport Foe, Drag, Shadowstone |
| Counters and self (`420k.14`) | Reflection, Heal, Power Run |

**What changed from the first list.** We **added** Wall of Shadow, Reflection, Heal, Power Run, Drag and Shadowstone,
and **dropped** Illusion Wall (per-player hidden state) and Throwing Star (overlaps Large Rock). Wall of Water was
**re-designed** as an instant wave.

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
| R-21 | **Cards**: the Classic Grimoire, 16 cards (§3.3) | blocks, tables, bespoke as listed in §3.2 | scoring hooks per card | about 4.5 weeks |
| R-15 | **Parked**: six players (`wiz-war-x8pb`) | — | — | — |
| R-01, R-05, R-06, R-13, R-20, a full 9th edition ruleset | **Skip** | — | — | — |

## Success criteria

- The epic's beads land one at a time, each with its tests, fixtures, localization and docs.
- No publisher text appears in the repo.
