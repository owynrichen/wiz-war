# Spec: Classic Grimoire

**Bead**: `wiz-war-420k.6` (epic `wiz-war-420k`) · **Status**: design approved by Owyn Richen on 2026-12-13 (answers below); built (epic `wiz-war-420k` complete) · **Plan**: [plan.md](plan.md)
· **Source**: [018 §3.2 and §3.3](../018-ninth-edition-review/spec.md#32-assumed-9th-edition-text-re-assessing-every-9th-only-card)
(the 16-card list Owyn approved on 2026-12-13, PR #224)

## Owyn's answers

Recorded from Owyn Richen, 2026-12-13. The spec below follows them.

| # | Question | Answer |
|---|---|---|
| 1 | One school | **Approved**: Grimoire is its own school |
| 2 | Copies | **Approved** as proposed |
| 3 | Portals | **Approved**: each wrap seam is a portal colour. He added: "if it's easier, we could start putting portals on every seam". **Choice**: visible portal markers on the seams (§2.3) |
| 4 | Trade Lairs | **Approved** |
| 5 | Drag on treasures | **Changed**: Drag **may** pull a treasure lying on the ground (§2.12) |
| 6 | Shrink | **Approved** |
| 7 | Power Run | **Approved** |
| 8 | How Wall of Shadow ends | **Approved** |
| 9 | Names | **Approved** as proposed |

He also asked for a **9th edition deck** match option, designed in §7.

## Questions for Owyn (answered, kept for the record)

Each question has a **proposal**, which is what this spec uses. If you agree, say nothing. If you don't, change the
proposal and the card section that follows it.

1. **One school or spread out?** The proposal is one new school, **Grimoire**, with 24 copies like every other school,
   under a new expansion `classic-grimoire`. It is picked, drafted and loaded like Hexcraft or Mythology. The
   alternative is to add the 16 cards to the base schools (Abolish Portals to Thaumaturgy, Dagger to Alchemy, and so
   on). That would change the base decks, so `RULES_VERSION` would change and players couldn't turn it off.
2. **Copies.** 16 cards don't fill 24 copies, so 8 cards get 2 copies (§2). The candidates for 2 copies are Wall of
   Water, Wall of Shadow, Remove Lock, Shrink, Dagger, Teleport Foe, Heal and Power Run. The board cards and Reflection
   stay at 1 copy, because they swing games.
3. **Portals.** Our 2- and 4-player boards have no portal markers: the map wraps round at its edges, and only the
   3-player L layout has portal pairs. The proposal treats each wrap **seam** (west-east and north-south) as one
   "colour" of portal, and each L-layout pair as its own colour. **Abolish Portals** closes one of them and **Renew
   Portals** reopens them all. Is that how you'd like the board cards to read?
4. **Trade Lairs and treasures.** Everything lying on the two home-base squares swaps with them, own treasures
   included. Your treasures stay "at home" and score for nobody. With *Treasures on the Lair* on, the card is then a
   relocation, not a two-treasure win. The alternative, where only the home moves and the treasures stay, can win the
   game outright with one card.
5. **Drag on treasures.** The proposal is that Drag can't pull a treasure lying on the ground, so it can't become a
   long-range steal. Should it?
6. **Shrink's drawback.** The proposal is base speed 2, a 50 % evade (3-4 on the die), and you can't carry a treasure
   while shrunk. The alternative is no treasure limit.
7. **Power Run's cap.** The proposal is up to 4 life for up to 4 movement points, and never down to 0 life. Carrying a
   treasure is allowed, because that's what makes it different from Mad Dash.
8. **Wall of Shadow's end.** The proposal is that it ends by Dispel, by a Wall of Fire cast on its border line, or when
   any fire damage is dealt in either square next to it. Under Permanent Creations only the fire ways end it.
9. **Names.** These are working names: Swap Sectors, Trade Lairs, Abolish Portals, Renew Portals, Wall of Water, Wall
   of Shadow, Remove Lock, Shrink, Ugly, Dagger, Teleport Foe, Drag, Shadowstone, Reflection, Heal and Power Run. Three
   could clash: "Heal" (Necromancy has no Heal, but Mythology's Mercy of Quetzalcoatl heals), "Reflection" (Draconic's
   Magic Resistance is different) and "Teleport Foe" (Mentalism has Teleport). Keep the names, or rename them (for
   example "Hideous Visage" for Ugly and "Turnabout" for Reflection)?

## Summary

The Classic Grimoire adds 16 cards in one new school, **Grimoire** (24 copies), under a new expansion entry
`classic-grimoire`. The cards are the 9th edition ideas that 018 §3.2 kept, re-designed and worded by us in 8th
edition style. No 5th or 9th edition text is used. The Grimoire is off by default. A match without it builds the same
deck and RNG sequence as today, so golden games, replays and stored matches don't change, and **`RULES_VERSION` stays
at 2**. The view gains a few fields (closed seams, unlocked doors, shadow overlays), so the **protocol goes from 5 to 6**
(§5).

## 1. How the Grimoire enters a match

- **Expansion entry**: `EXPANSIONS['classic-grimoire'] = ['Grimoire']`, next to `malefic-curses` and
  `bestial-forces` (`packages/engine/src/expansions/index.ts`). The lobby's expansion checkboxes offer it once
  Grimoire is ready (`readyExpansionSchool`, gated per card as today).
- **Data**: `data/cards/expansions/grimoire.json` (card ids `grimoire-<slug>`, school `"Grimoire"`), in the same
  schema as the other expansion files (`cardSchema.ts`).
- **On-demand loading**: `expansions/grimoire.ts` → `expansions/schools/grimoire.ts` → `cards/grimoire.ts`, a
  separate chunk loaded by `ensureSchools(['Grimoire'])` for matches, replays, the sandbox and the Library, like the
  other schools ([expansions.md](../../docs/architecture/expansions.md#loading-on-demand-wiz-war-pjh5-pjh7)). Shared
  board code that the cards need (closed seams, unlocked doors, the shadow overlay) goes in base files behind fields
  that are absent in base games, so a base game's state and hashes don't change (§5).
- **Mixing**: Grimoire mixes with base and expansion schools like any school: "Choose 3", random, or "Giant Book of
  Spells".
- **Custom Spellbook** (specs/015): Grimoire is a draftable school. Only one group can draft it, as with any school.
  Board cards affect both groups equally. No other rules change.
- **The 9th edition preset and options** (018, 420k.5): the preset doesn't turn the Grimoire on, because it's a deck
  choice, not a rule. A host can use both. Each card below lists how it works with the options.
- **Tutorials**: none of them use the Grimoire. An "Expansions: Classic Grimoire" lesson is out of scope (a follow-up
  bead if wanted).

## 2. The cards

Format: **type · range · traits · duration · energy value · copies.** A "—" energy value means the card can't be
played as energy (`energyValue: null`). The die is our d4-style die (1-4, `rollDie`).

| # | Card | Type · range · traits · duration | Energy value | Copies | Group (bead) |
|---|---|---|---|---|---|
| 1 | Swap Sectors | neutral · anywhere · — · instant | — | 1 | board (`.8`) |
| 2 | Trade Lairs | neutral · LOS · — · instant | — | 1 | board (`.8`) |
| 3 | Abolish Portals | neutral · anywhere · Global · permanent | — | 1 | board (`.8`) |
| 4 | Renew Portals | neutral · anywhere · Global · instant (also a counter) | 2 | 1 | board (`.8`) |
| 5 | Wall of Water | neutral · caster · Water · instant (also a counter) | 2 | 2 | walls (`.9`) |
| 6 | Wall of Shadow | neutral · LOS · Creation · permanent (also a counter) | — | 2 | walls (`.9`) |
| 7 | Remove Lock | neutral · adjacent · — · instant | 2 | 2 | walls (`.9`) |
| 8 | Shrink | neutral · caster · — · temporary (also a counter) | — | 2 | walls (`.9`) |
| 9 | Ugly | neutral · caster · Curse · instant | — | 1 | walls (`.9`) |
| 10 | Dagger | item · caster · Weapon, Thrown Weapon · permanent | 2 | 2 | items (`.10`) |
| 11 | Teleport Foe | attack · LOS · — · instant | — | 2 | items (`.10`) |
| 12 | Drag | attack · LOS · — · instant | 2 | 1 | items (`.10`) |
| 13 | Shadowstone | item · caster · Magic Stone · permanent | 3 | 1 | items (`.10`) |
| 14 | Reflection | counter · anywhere · — · instant | — | 1 | counters (`.14`) |
| 15 | Heal | counter · caster · — · instant | 2 | 2 | counters (`.14`) |
| 16 | Power Run | neutral · caster · — · instant | 1 | 2 | counters (`.14`) |
| | **Total** | | | **24** | |

Each card section below gives our wording (the card's `text`), its rules and edge cases, the engine mapping, its AI
scoring, art and sound, and its localization keys. Card names and text are localized from the data file through
`tools/locale-extract.ts`, like every card (the `card.grimoire-<slug>.name` and `.text` keys). Engine log and prompt
messages go in a new `data/locales/engine/en.grimoire.json` under `grimoire.*`. Library entries go in
`en.library.json` under `library.cg.*`, and the rules section under `rules.grimoire.pN` (`.13`).

### 2.1 Swap Sectors

> Exchange 2 target sector boards. Each keeps its facing, and everything on it moves with it. Walls created on their
> borders are destroyed, and damaged border walls are repaired.

- **Rules**: pick two different sectors, in any layout (2, 3 or 4 sectors). Wizards, creatures, objects, treasures,
  hexes, home bases, maintained effects anchored to a square, and the sector's interior walls and doors (with their
  cracks, seals and unlocks) all move. Border edges are handled as Rotate Sector does: created walls and overlays end,
  destroyed walls come back, and cracks are cleared. Portals and seams belong to the board, so they stay where they
  are.
- **Edge cases**: a treasure being carried moves with its carrier. A home base moves with its sector, so its doors'
  `homeOf` comes along. In the 3-player L layout the empty quadrant can't be chosen. A pending choice or a frame
  targeting a square stays bound to the moved square's *contents*: frames still on the stack keep their target, and
  a frame whose square changed sector fizzles.
- **Engine**: bespoke `swapSectors(s, a, b)` in `cards/grimoire.ts`, which shares the edge and content code with
  `rotateSector` (`cards/neutral.ts`, which should become a common `moveSectorContents` helper). The expansion pieces
  move through the `SQUARES_MOVED` hook (`hooks.ts`, wiz-war-g57v): build a `SquareMove` (`moves(p)`: is the square
  carried, `to(p)`: where it lands, `dir(d)`: how a facing turns; for a swap, `moves` covers both sectors and `to`
  maps each into the other with `dir` the identity) and call each hook after moving the base pieces. Creatures
  (`creatures.ts`) and hexes and Prismatic Mist (`expansions/hexDefs.ts`) already answer it, so the card needs no
  expansion code of its own.
- **AI**: a variant per sector pair, scored by simulation (`bestBySim`). `goalDistance` sees the new distances.
- **Art and sound**: illustration. In 3D the two sector boards lift, slide and drop. The sound is a stone grind (reuse
  the Rotate Sector sound, pitched down).
- **Keys**: `grimoire.swapSectors.variant` ("Swap the {a} and {b} sectors"), `grimoire.swapSectors.log`.

### 2.2 Trade Lairs

> Your home base and 1 target enemy home base change places. You need LOS to one of the two. Everything lying in the
> two home bases goes with them, and wizards and creatures stay where they are.

- **Rules**: the two home-base squares swap owners (`board.homes`, and door `homeOf` in both home sectors). Objects,
  treasures and hexes lying on the two squares change places too, so each player's own treasures stay on their own
  home, and stolen treasures that were scoring keep scoring. Wizards and creatures don't move. Victory points are
  checked at once (nothing changes, unless a treasure was dropped there this turn).
- **Edge cases**: the caster must be alive and have a home. A dead player's home can't be chosen. Under *Treasures on
  the Lair* the card relocates both players' treasures and scores for nobody (Owyn's question 4). Under *Deadly
  Treasures* nothing changes, because the treasures stay with their owners' homes. A Drake guarding a treasure in a
  home square stays put, and the treasure leaves its guard. Treasure Lust and Magic Resistance don't apply (it isn't an
  attack).
- **Engine**: bespoke (`board.homes`, door owners, square contents). It reuses `checkWin`. Hexes on the two squares
  move through `SQUARES_MOVED` with a `SquareMove` whose `moves` is the two home squares (wiz-war-g57v); creatures
  stay, so that call must skip the creature hook (pass a `kinds` filter, or move hexes directly with the same map).
- **AI**: one variant per enemy. Scored by simulation. Weighted up when an enemy carrying a stolen treasure is close to
  their home (their target moves away) or when the caster is far from home with a treasure.
- **Art and sound**: illustration. In 3D a portal-like swirl on both home squares. The sound is a low whoosh.
- **Keys**: `grimoire.tradeLairs.variant`, `grimoire.tradeLairs.log`, `error.grimoire.noLos`.

### 2.3 Abolish Portals

> Close 1 portal of your choice: a wrap-around seam of the board (west-east or north-south) or, on a 3-player board,
> one portal pair. Nothing moves or traces LOS through it while this spell lasts.
> All wizards have LOS to Global spells for purposes of dispelling or countering them.

- **Rules**: a closed seam is an indestructible wall at every crossing of that seam. It blocks movement, LOS, thrown
  things, knockback and the teleportation rule's wrap (`teleportWizard` stops at the seam, and Teleport with the
  `teleportRule` option does too). A closed L-layout portal works the same way for its pair. It lasts until Dispel or
  Renew Portals ends it. It isn't maintained (it's a permanent Global, like a Seal).
- **Edge cases**: with both seams closed, the board is a plain rectangle. A wizard who can then no longer reach any
  enemy is fine: nothing in the rules needs a path. Swap Sectors and Rotate Sector don't affect seams. Creatures and
  the Minotaur's charge stop at a closed seam. Fog's 1-square LOS limit still applies.
- **Engine**: a board flag `board.closedSeams?: string[]` (`'we'`, `'ns'`, or an L-portal id), read by `step()` in
  `board.ts`, by the LOS walk, and by `teleportWizard`. It's absent in base games, so their hashes don't change. The
  effect is in the global-rule table (`GLOBAL_RULES['abolish-portals']`), so Dispel ends it and the view shows it.
- **AI**: scored by simulation, which gives `goalDistance` more weight. It's worth more when a thief is one wrap away
  from home.
- **Art and sound**: illustration. In 3D, a dark rune band along the closed seam on the table edge. The sound is a
  door slam with reverb.
- **Seam portals (Owyn's answer 3)**: every wrap seam gets **visible portal markers**, a coloured arch where each
  row or column wraps. West-east is blue and north-south is gold, and each L-layout pair keeps its own colour. This is
  simpler for players than invisible wraps: they can see what Abolish Portals closes and Renew Portals opens. The
  markers are drawing only, and the engine already wraps there. To keep base games and their visual-regression
  snapshots the same, the markers show only in matches whose deck can hold Abolish Portals (the Grimoire school or
  the 9th edition deck, §7). A closed seam's markers turn dark, with the rune band. Showing them in every match is a
  later choice, with its own snapshot update.
- **Keys**: `grimoire.seam.we`, `grimoire.seam.ns`, `grimoire.seam.portal`, `grimoire.abolish.log`,
  `board.portal.seam` (the marker's accessible label: "Portal: {colour} seam, {state}").

### 2.4 Renew Portals

> End every Abolish Portals.
> -or-
> Counter 1 Abolish Portals as it is cast.
> All wizards have LOS to Global spells for purposes of dispelling or countering them.

- **Rules**: an instant Global that ends all closed seams. As a counter it cancels an Abolish Portals frame. With no
  Abolish Portals in play or on the stack, it can only be played as energy.
- **Engine**: blocks: an `endEffects` step filtered by the Abolish def id, and a counter targeting a frame of that def.
  It uses the global-effect block's "end" path.
- **AI**: it plays the spell when a closed seam lengthens its own `goalDistance` by 3 or more, and it counters when the
  simulated Abolish hurts it.
- **Art and sound**: illustration. The rune band dissolves. The sound is a rising chime.
- **Keys**: `grimoire.renew.log`.

### 2.5 Wall of Water

> A wave bursts out from you. Each other wizard and creature within 2 squares (counted as a wizard moves) that you have
> LOS to is washed 2 squares straight away from you. It suffers 1 physical damage for each square it can't move. This
> spell is not an attack and cannot be evaded.
> -or-
> Counter 1 Fire attack targeting you as it is cast.

- **Rules**: "away" is along the axis of the larger offset from the caster, and west-east when the offsets are equal
  (as built, 420k.9: no choice to make, as with Waterbolt's knockback). The push stops at walls, closed doors, square-filling objects, Big Man squares and closed seams. Every square
  not moved costs 1 physical damage (not magical, so Golem Form's reduction applies). Things pushed into a hex set it
  off, as a knockback does today. Treasures being carried move with their carriers.
- **Edge cases**: it doesn't touch objects or items. Wall of Fire counters it (Water), and Flood doesn't stop it. As a
  counter it cancels a Fire-trait attack aimed at you (Fireball, Flame Breath, Phoenix Flames), and *Attack again
  after a counter* gives the attacker their attack back. Mist Body wizards are pushed but take no damage (no physical
  damage to mist).
- **Engine**: an area target (`area: 'caster-radius-2-los'`) plus the `moveTarget` push block, with a new "blocked
  squares → damage" result that's shared with Waterbolt's knockback code. The counter form is a counter block filtered
  by `traits.includes('Fire')`.
- **AI**: scored by simulation. Worth more when enemies stand next to walls (the crush damage). As a counter it's
  played when the simulated Fire attack would hurt more than 2.
- **Art and sound**: illustration. A ring-wave VFX from the caster (water, white foam). A splash and wave crash, plus a
  thud on a crush.
- **Keys**: `grimoire.wave.log`, `grimoire.wave.crush` ("{name} is crushed against the wall for {n}").

### 2.6 Wall of Shadow

> Create a 1-square-long curtain of shadow on 1 target border line between 2 squares that has no wall or door. It
> blocks LOS, and wizards and creatures pass through it freely.
> -or-
> When attacked by an LOS attack, you may cast this spell as a counter on a border line the attack's LOS crosses. The
> attack is evaded.

- **Rules**: a Creation, maintained by default. It ends by Dispel, by a Wall of Fire cast on the same border line
  (which replaces it), or by any fire damage dealt in either of its two squares (Owyn's question 8).
- **Edge cases**: it doesn't stop movement, thrown items, Large Rock's flight (a thrown item needs LOS to be targeted,
  so it can't be targeted through the curtain) or knockback. Under *Permanent Creations* it isn't maintained, the
  caster can't end it, and only fire ends it. Rotate Sector and Swap Sectors end it when it's on a sector border, like
  other created edges. Fog doesn't change it.
- **Engine**: a new edge overlay `'shadow'`, next to Wall of Fire's `'fire'` (`Edge.overlay`), that the LOS walk
  treats as blocking. The counter form evades with the same path check as Teleport's "if LOS is broken after..."
  rule.
- **AI**: as a spell, worth more on a line between the caster and an enemy who holds attacks. As a counter it's used
  on LOS attacks that would hurt more than 2.
- **Art and sound**: illustration. A 3D edge piece: a translucent violet-black veil (a new model, `edge-shadow`,
  within the edge budget). A soft hiss.
- **Keys**: `grimoire.shadow.log`, `grimoire.shadow.burned`.

### 2.7 Remove Lock

> Remove the lock from 1 target adjacent door for good. Anyone may open and pass through it as if it were their own
> door. A closed door still blocks LOS.

- **Rules**: the door gets `unlocked: true`, and `checkStep` treats it like the mover's own door. It stays a door, so
  its cracks still count and it can still be destroyed. Seal Door on an unlocked door seals it again, and Remove Lock
  can't target a sealed door.
- **Edge cases**: it works on home-base doors, which is the point: it opens a route to a treasure. It isn't Mundane, so
  it can be countered. Swap and Rotate Sector carry the flag with the door. Cloak of Shadows is unaffected.
- **Engine**: an edge field plus one branch in `checkStep` (absent in base games). The rest is data.
- **AI**: scored by simulation. `distances()` in the AI drops the door cost of 6 for unlocked doors. Worth more on the
  doors of an enemy home holding a treasure.
- **Art and sound**: illustration. In 3D the door shows an open hasp decal (a texture variant, not a new model). A
  metal clank.
- **Keys**: `grimoire.removeLock.log`, `error.grimoire.sealed`.

### 2.8 Shrink

> You shrink to the size of a mouse. While this spell lasts your base move is 2, you can't carry a treasure, and you
> roll a die each time you are attacked: you evade the attack on 3-4.
> When attacked, you may cast this spell as a counter.

- **Rules**: a status (`'shrunk'`) on the caster: `SPEED` sets the base move to 2. On cast it drops any carried
  treasure, and while it lasts you can't pick one up (`CARRY_BLOCKED`). It also gives an evade roll, made after
  Invisible's when both apply.
- **Edge cases**: it can't be cast while you're under a Transformation, and casting a Transformation ends it (one body
  change at a time). Area attacks also roll per wizard. Punches roll too. Speedstone still adds its +1, so the base
  move is 3. Under *Heavy Items* nothing changes.
- **Engine**: the status table (`EFFECT_STATUS`), a `SPEED` hook, `CARRY_BLOCKED`, and an evade step beside the
  Invisible roll in `engine.ts`. Maintained, so it counts against your hand size.
- **AI**: as a counter, scored like Invisible with a 50 % chance. It's not cast when carrying a treasure home.
- **Art and sound**: illustration. In 3D the wizard scales to 0.5 (a scale factor in the view, so no new model). A
  descending "zip".
- **Keys**: `grimoire.shrink.evade` (a roll message), `error.grimoire.transformed`.

### 2.9 Ugly

> Your face becomes too hideous to look at. Each enemy wizard you have LOS to moves, by the shortest route, until they
> no longer have LOS to you, up to 4 squares. This has no effect while you are Invisible.

- **Rules**: a Curse that resolves at once. Each foe in LOS moves along a path that ends out of the caster's LOS,
  following normal movement rules (their own doors open, Wall of Fire burns, Thornbush stops them), with no movement
  cost. Foes who can't break LOS within 4 squares don't move.
- **Edge cases**: creatures aren't affected (they aren't vain). A carried treasure goes with its carrier. Entering a
  hex sets it off. Minotaur charges aren't triggered by this forced move. As built (420k.9) there's no choice between
  routes of the same length: the foe takes the first in north, east, south, west order, which keeps the spell
  instant (Owyn can ask for a choice later).
- **Engine**: bespoke: a breadth-first search to the nearest square out of the caster's LOS (reusing `distances` and
  the LOS walk), applied as forced moves. It's a Curse, so Hex rules that count Curses see it.
- **AI**: scored by simulation. Worth more when foes in LOS hold LOS attacks, or when a foe is about to pick up the
  caster's treasure.
- **Art and sound**: illustration. A grotesque face flash on the caster (a 2D sprite overlay in 3D). A shriek.
- **Keys**: `grimoire.ugly.log`, `grimoire.ugly.flee`, `grimoire.ugly.choosePath`.

### 2.10 Dagger

> While carrying this item, your punches deal 3 physical damage to wizards and creatures.
> You may also throw the Dagger as an attack at 1 target wizard or creature in LOS for 3 physical damage. It then
> falls in the target's square, where anyone can pick it up.

- **Rules**: a Weapon (its punch damage replaces the base 1, and Mightstone's die still adds to it) and a Thrown Weapon
  (as Large Rock). Against objects and walls a punch still deals 1 crack.
- **Edge cases**: it's 3, not the 9th edition's 4, to stay below Fireball. Wizardblade and the Dagger don't stack: the
  higher punch damage counts. Under *Heavy Items*, picking it up ends Move & Cast. Yank! can steal it. Shadowstone
  heals for its damage.
- **Engine**: the item modifier table (`ITEM_MODS['dagger'] = { punchBase: 3 }`, a new stat applied with
  max-not-sum), plus Large Rock's throw block with damage 3.
- **AI**: `cardValue` gives items +3, so it's kept. Throwing is scored by simulation, which already handles Large Rock.
- **Art and sound**: illustration. A 3D item model `item-dagger` (small, within the item budget) and a throw arc that
  reuses Large Rock's. A blade swish and thunk.
- **Keys**: card text only (the throw log reuses `attacks.throw`).

### 2.11 Teleport Foe

> Teleport 1 target wizard or creature you have LOS to: move it up to a number of squares equal to this spell's energy
> (not diagonally), ignoring walls, doors and objects, to a square it could stand in.

- **Rules**: an attack, so it uses your one attack, can be evaded, and fully countered gives the attack back under
  that option. The landing square must not hold a square-filling object (Stone Block, Thornbush, Boneyard), a Big Man
  or a closed portal. Treasures and items being carried go with the target. It deals no damage.
- **Edge cases**: the range limit (the spell's energy, the 018 §3.2 condition) keeps it from sending a thief back to
  its start. The landing may be inside a home base. Landing on a hex sets it off. A Drake guarding a treasure can be
  moved off it. Mentalism's Teleport counter evades it as usual.
- **Engine**: blocks: the `moveTarget` step with "teleport" movement (the `teleportWizard` path rules without the
  wrap-only restriction), with range equal to the energy. Creature targets use `CREATURE_RULES.moveTo`.
- **AI**: scored by simulation over the landing squares: as far from the target's goal as possible, or into a
  Thornbush-adjacent dead end. Sampled to 8 candidate squares to keep decision time flat.
- **Art and sound**: illustration. The Teleport FX on the target (reused, tinted red). The Teleport sound.
- **Keys**: `grimoire.teleportFoe.log`.
- **Picking the square (wiz-war-qkjt)**: its variants carry `params.to`, so the client's generic destination picker
  (`destinationsFor` in `packages/client/src/interaction.ts`) lights the landing squares on the 2D and 3D board after
  the target is tapped, with Confirm/Cancel and a list fallback. Keep `to` (or a `path` of steps) on any new variant
  that moves a piece to a chosen square. Drag has one outcome per target, so it needs no picker.

### 2.12 Drag

> Pull 1 target wizard, creature, item or treasure lying on the ground in a straight line of LOS (not diagonally) up to
> a number of squares equal to this spell's energy towards you, until it reaches your square or is blocked. This spell
> is an attack only when it targets a wizard or creature.

- **Rules**: the pull stops at walls, closed doors, square-filling objects, Big Man squares and closed seams, and it
  deals no damage when stopped. An item or treasure pulled into your square can be picked up normally (a pick-up, with
  its own counter window, and under *Heavy Items* it ends Move & Cast).
- **Treasures (Owyn's answer 5)**: any treasure lying on the ground can be pulled, enemy or your own, but not one
  being carried (target the carrier instead). Scoring is checked when the pull ends: a treasure pulled out of a home
  base stops scoring there at once, and one pulled into a home base (because the caster stands in their own home)
  scores at once, as if dropped there. So a wizard at home with LOS down a corridor can pull an enemy treasure home in
  one spell. That's the card's big play, and it's limited by the straight line, LOS and the energy. Under *Treasures
  on the Lair* both of a foe's treasures start in their home base, behind its doors: the pull needs LOS through an open
  door (or one opened by Remove Lock or Pick Lock), and it moves one treasure per cast. A treasure in a Drake's square
  can't be pulled (the Drake guards it, `CARRY_BLOCKED`). *Deadly Treasures* is checked after the pull as after a
  drop. Fool's Gold answers a pull as it answers a pick-up of a treasure in your sector, because the pull counts as
  grabbing it.
- **Edge cases**: as an attack it uses your attack and can be evaded. On an item it's neutral. Pulling a wizard through
  a Wall of Fire burns them (crossing an edge counts as passing through it). Pulling into a hex sets it off. A Shrunk
  wizard is still pulled once the evade roll fails.
- **Engine**: blocks: `moveTarget` towards the caster, with an `isAttack(f)` hook (as Waterbolt's) that's true for
  wizard and creature targets. Item targets reuse the object-move code from Yank!.
- **AI**: scored by simulation. It pulls an enemy thief away from their home, a dropped item to itself, or a treasure.
  The variant list adds lying treasures in straight-line LOS. `evaluate` already rewards a treasure scoring at home
  (VP) and a shorter `goalDistance` to a treasure. A pull that ends in the caster's home and scores is found by the
  one-step simulation. The AI also guards against it: a lying own treasure in a straight line from an enemy holding
  Drag isn't counted as safe (a small threat term).
- **Tests**: pulling a wizard, a creature, an item, an enemy treasure (it stops at a closed door, scores when pulled
  into the caster's home, and unscores when pulled out of an enemy's home), not a carried treasure, not a Drake's
  treasure; Heavy Items on the pick-up after; Treasures on the Lair through a Remove Lock door; the AI pulling a
  scoring treasure home.
- **Art and sound**: illustration. A spectral chain VFX from the caster to the target. A chain rattle.
- **Keys**: `grimoire.drag.log`.

### 2.13 Shadowstone

> While carrying this item, each time you deal physical damage to a wizard or creature, you gain that much life.
> If you suffer any fire damage, all Magic Stones you are carrying are destroyed.

- **Rules**: it counts damage actually dealt (after Shield, Bloodshard and so on) by your punches, thrown items,
  Dagger, Heave-Ho and Wall of Water crush. Life is capped at 20 as always.
- **Edge cases**: it doesn't count damage to objects or walls, and it doesn't count magical damage. Fire destroys it.
  If a Reflection turns your own physical attack on you, you take the damage and don't heal.
- **Engine**: the `AFTER_HIT` hook with an item check (`physical && sourceId === carrier`). It's a stone, so the
  Magic Stone fire rule already applies.
- **AI**: `cardValue` +3 (item). Simulation sees the life gain.
- **Art and sound**: illustration. A 3D item model `item-shadowstone` (a dark faceted gem, sharing the Magic Stone
  family look). On a heal, a soft dark pulse with the heal sound.
- **Keys**: `grimoire.shadowstone.heal`.

### 2.14 Reflection

> Turn 1 attack spell that targets only you back on its caster as it is cast. It targets the caster instead, with the
> same energy and choices, and the caster may respond to it as usual.

- **Rules**: it works on single-target attack **spells** (cards of type attack) aimed at you: LOS, adjacent or
  anywhere. It doesn't work on punches, thrown items, creature attacks or area attacks. Once turned back, the frame's
  target becomes the caster, and you count as the attacker for kill credit (a kill scores for you). The original
  caster's attack is still used.
- **Edge cases**: Reflection against Reflection turns it back again (there's only one copy per Grimoire deck, but
  Custom Spellbook or a pack could add more). Under *Attack again after a counter* the attack isn't canceled, so it
  isn't given back. Backlash on a reflected attack cancels it and hurts the reflector. Treasure Lust and Magic
  Resistance ask the new target.
- **Engine**: bespoke: a counter that rewrites `f.target` and sets `f.mods.reflectedBy` (credit in `damageWizard`).
  Respondents are recomputed (`respondentsFor`) for the original caster.
- **AI**: as a counter, scored by simulating the reflected frame. It's always worth it against attacks that deal 4
  or more.
- **Art and sound**: illustration. A mirror flash on the target, then the attack's own FX travels back. A glass
  chime.
- **Keys**: `grimoire.reflection.log` ("{name} turns {spell} back on {caster}").

### 2.15 Heal

> When a spell that would deal magical damage to you is cast, you gain that much life instead of suffering it. Its
> other effects still happen.

- **Rules**: a counter on a spell frame that targets you (or an area spell that includes you). The magical damage it
  would deal to you becomes healing, after reductions (Shield, Bone Armor), capped at 20. Physical damage, knockback
  and statuses are unchanged.
- **Edge cases**: damage over time (Hex of Pain, Disease) isn't a spell cast, so it isn't affected. If Heal is
  countered (Anti-Anti), the damage happens as normal. The attack isn't canceled, so *Attack again after a counter*
  doesn't give it back.
- **Engine**: a counter block that sets `f.mods.healFor[pid] = true`, and a `BEFORE_HIT` hook turning magical damage
  into healing.
- **AI**: as a counter, scored by the simulated life swing. It's always worth it against 4 or more magical damage.
- **Art and sound**: illustration. The incoming spell's FX turns green-gold on contact. The heal sound.
- **Keys**: `grimoire.heal.log`.

### 2.16 Power Run

> Lose up to 4 life (but not your last life point) and gain that many movement points this turn.

- **Rules**: an instant on yourself. You pick 1-4 (a variant per amount), and it can't take you below 1 life. The life
  loss isn't damage, so it can't be reduced, evaded or reflected. You may carry a treasure (Owyn's question 7).
- **Edge cases**: a stunned wizard who has attacked still can't move, so it can't be cast then. Under *Heavy Items*,
  picking up still ends the phase. Bloodshard doesn't reduce the loss.
- **Engine**: blocks: a `loseLife` step (not damage) and `addMovement`, both existing block steps.
- **AI**: variants of 1-4, scored by simulation, with a floor: it never drops below 5 life unless that reaches home
  with an enemy treasure or wins.
- **Art and sound**: illustration. A red speed trail on the wizard. Heartbeat and footsteps.
- **Keys**: `grimoire.powerRun.variant` ("Run {n} faster for {n} life"), `grimoire.powerRun.log`.

## 3. Interactions with the 9th edition options

| Option | Effect on the Grimoire |
|---|---|
| Refill to 7 | none |
| Treasures on the Lair | Trade Lairs relocates both sides' treasures and scores for nobody (§2.2). Remove Lock on home doors becomes the main way in, and with an open door Drag can pull a treasure out of a home, one per cast (§2.12) |
| Attack again after a counter | given back after Wall of Water's or Wall of Shadow's counter (canceled or evaded in full); not after Reflection or Heal (§2.14, §2.15) |
| Heavy Items | picking up the Dagger or Shadowstone ends Move & Cast |
| Permanent Creations | Wall of Shadow isn't maintained and ends only by fire |
| Uncluttered Minds | Shrink and Wall of Shadow don't count against hand size |
| Deadly Treasures, Treasure Hunters | no change (Trade Lairs moves treasures with their homes) |

## 4. Interactions with expansions and creatures

- **Malefic Curses**: forced moves (Wall of Water, Ugly, Drag, Teleport Foe) set off hexes as knockback does. Abolish
  Portals stops teleportation-rule wraps. Swap Sectors moves hexes.
- **Bestial Forces**: creatures are pushed (Wall of Water), pulled (Drag) and teleported (Teleport Foe), but not
  scared (Ugly). Swap Sectors moves them. Creature attacks can't be reflected. A Drake guarding a treasure can be
  moved off it.
- **Player-made cards**: no new block steps are exposed to packs in this spec. A later bead may expose `loseLife` or
  the pull.

## 5. Engine and protocol summary

| Mechanism | Cards | Where |
|---|---|---|
| Data only, plus existing blocks | Renew Portals, Power Run, Dagger (throw), Teleport Foe, Drag | `data/cards/expansions/grimoire.json`, `custom/blocks.ts` steps reused by built-in impls |
| Status table | Shrink | `statuses.ts`, `SPEED`, `CARRY_BLOCKED` |
| Item modifier table | Dagger (punch), Shadowstone | `modifiers.ts` (`punchBase`), `AFTER_HIT` |
| Global-rule table | Abolish Portals | `globals.ts`, `board.closedSeams` |
| New edge state | Wall of Shadow (`overlay: 'shadow'`), Remove Lock (`unlocked`) | `types.ts` `Edge`, `checkStep`, the LOS walk |
| Bespoke | Swap Sectors, Trade Lairs, Ugly, Reflection, Heal, Wall of Water (crush) | `cards/grimoire.ts` |

- **`RULES_VERSION` stays 2**: every new field is absent unless a Grimoire card puts it there, and the Grimoire is
  only in decks that chose it.
- **`PROTOCOL_VERSION` 5 → 6** in `.7`: the view gains `board.closedSeams`, `Edge.unlocked`, the `'shadow'` overlay and
  the `'shrunk'` status. An older client would draw them wrongly, so it must reload ([expansions.md](../../docs/architecture/expansions.md)).
  Since protocol 5 sends state patches, the new fields just appear in the patches. No patch-format change is needed.
- **Golden games**: `.12` adds Grimoire golden games (Grimoire alone, mixed with base, with Malefic Curses, with
  Bestial Forces, under Custom Spellbook, and with the 9th edition preset) and an expansion-soak run with
  `--expansion classic-grimoire`.

## 6. Art and sound summary (`.11`)

- **Illustrations**: 16 cards (the `wizwar-2d-render` and card illustration workflow).
- **New 3D models**: `edge-shadow` (veil), `item-dagger`, `item-shadowstone`. Seam portal markers (§2.3): a small arch per wrapping row and column end, `portal-seam`, reusing the L-layout portal's look in two new colours, plus a 2D marker. The rest are VFX: a seam rune band, the
  sector slide, the lair swirl, the wave ring, the hasp decal, the chain, the mirror flash, the face flash and the speed
  trail.
- **Sounds**: about 10 new cues. Rotate Sector, Teleport and heal are reused.

## 7. The 9th edition deck (match option)

Owyn's request (2026-12-13): a way to play like the 9th edition, with **one big shared magic deck**: the Grimoire
cards plus our 8th edition cards that are equivalent to 9th edition cards. It's off by default.

### 7.1 The card list

It's built from [018 §3.1](../018-ninth-edition-review/spec.md#31-every-9th-edition-card): every 9th edition card that
"matches" or is "already in 8th" maps to our card, with the **9th edition's copy count** where §3.1 gives one (×N),
otherwise 1. Where the same card exists in several schools, the deck uses the White Cantrip copy, or else the first
school listed. Values stay the 8th edition's (018 §3.1 summary).

| 9th edition card | Our card (id) | Copies |
|---|---|---|
| Big Rock | `cantrip-large-rock` | 1 |
| Drop Object | `cantrip-drop-object` | 2 |
| Fireball | `elemental-fireball` | 3 |
| Lightning Blast | `elemental-lightning-bolt` | 3 |
| Power Thrust | `mentalism-powerthrust` | 3 |
| Stone Dead | `alchemy-stone-dead` | 1 |
| Switcheroo | `conjuring-swap` | 1 |
| Thought Steal | `mentalism-thought-steal` | 1 |
| Universal Solvent | `alchemy-universal-solvent` | 1 |
| Waterbolt | `elemental-waterbolt` | 3 |
| Anti-Anti | `thaumaturgy-anti-anti` | 1 |
| Featherweight | `mutation-featherweight` | 1 |
| Full Shield | `cantrip-full-shield` | 2 |
| Absorb Spell | `mentalism-absorb-spell` | 1 |
| Invisible | `thaumaturgy-invisible` | 1 |
| Teleport | `mentalism-teleport` | 1 |
| Wall of Fire | `elemental-wall-of-fire` | 1 |
| Windrider | `elemental-windrider` | 1 |
| Add | `alchemy-add` | 1 |
| Around the Corner | `cantrip-around-the-corner` | 1 |
| Astral Projection | `mentalism-astral-projection` | 1 |
| Mist-Body | `elemental-mist-body` | 1 |
| Create Door | `conjuring-create-door` | 2 |
| Create Wall | `cantrip-create-wall` | 2 |
| Destroy Wall | `cantrip-destroy-wall` | 2 |
| Dispel Creation | `cantrip-dispel` | 1 |
| Sucker! | `alchemy-fools-gold` | 1 |
| Fill Square with Stone | `elemental-stone-block` | 2 |
| Jam Lock | `thaumaturgy-seal-door` | 1 |
| Pass Through Wall | `thaumaturgy-pass-through-wall` | 3 |
| Pick Lock | `cantrip-pick-lock` | 5 |
| Rotate Sector | `cantrip-rotate-sector` | 2 |
| Stretch | `mutation-stretch` | 1 |
| Thornbush | `conjuring-thornbush` | 2 |
| Treasure Ward | `conjuring-ward` | 1 |
| Brainstone | `alchemy-brainstone` | 1 |
| Bloodstone | `alchemy-bloodshard` | 1 |
| Master Key | `thaumaturgy-master-key` | 1 |
| Powerstone | `alchemy-powerstone` | 1 |
| Speedstone | `alchemy-speedstone` | 1 |
| Visionstone | `alchemy-visionstone` | 1 |
| Wizardblade | `thaumaturgy-wizardblade` | 1 |
| Number 4 | `elemental-energy-4` | 2 |
| Number 5 | `elemental-energy-5`, `thaumaturgy-energy-5` | 1 + 1 |
| Number 6 | `cantrip-energy-6` | 1 |
| **8th edition subtotal** | | **69** |
| Swap Sectors, Abolish Portals | `grimoire-swap-sectors`, `grimoire-abolish-portals` | 2 each (the 9th's ×2) |
| The other 14 Grimoire cards | `grimoire-*` | 1 each |
| **Grimoire subtotal** | | **18** |
| **Deck** | | **87** (corrected from 88 when built: the 8th edition rows add up to 69) |

That's about the size of a 3-school game with the White Cantrip (3 × 24 + 12 = 84). The list is data,
`data/cards/decks/ninth-edition.json` (`{ "id": "ninth-edition", "cards": [{ "id", "copies" }] }`), checked by a test
that every id exists and the total is 87.

### 7.2 How it's drawn

- `MatchConfig.deck?: 'ninth-edition'` (absent: the school decks, as today). When it's set, `newGame` builds the deck
  from the list instead of `chooseSchools`: one shared deck, shuffled once with the match RNG, dealt and drawn as
  normal, with discards reshuffled as normal. `s.schools` is set to the schools the list uses (so `ensureSchools`
  loads Grimoire, and the setup log names the deck: "9th edition deck").
- Cards keep their own school on the card face. Card instances use the normal ids, so replays, views and the Library
  need nothing new.
- `RULES_VERSION` stays 2 (the field is absent otherwise). The protocol needs no change beyond 6: the settings gain one
  field, which an older server ignores.

### 7.3 Combining it with other things

- **The "9th edition feel" preset**: **recommendation: a separate switch, not part of the preset.** The preset changes
  *rules*, the deck changes *cards*. Keeping them apart lets players try 9th edition rules with their favourite
  schools, or the 9th edition deck with 8th edition rules. To make "play like the 9th edition" one decision, the
  waiting room shows a hint by the deck choice when the preset is off: "For the full 9th edition feel, also turn on the
  preset." Both together are the closest thing to the 9th edition.
- **Expansions**: the deck replaces school choice, so expansion schools aren't added. The Malefic Curses and Bestial
  Forces checkboxes are disabled while the deck is chosen, with the reason in the help text. Grimoire is part of the
  deck, so the `classic-grimoire` entry is implied.
- **Custom Spellbook**: incompatible, because Spellbook *is* a way of building decks. Choosing one turns the other off.
- **Player-made card packs**: "add to the deck" mode adds the pack to the 87 cards. "Replace a school" mode is disabled
  (there's no school to replace).
- **Victory points and the other options**: unchanged and independent.

### 7.4 Waiting room, Library, AI and localization

- **Waiting room**: the schools fieldset gains a fourth mode next to "Choose 3", random and Giant Book of Spells: a
  radio "9th edition deck", with help text "One shared 87-card deck: the 9th edition's cards from our schools plus the
  Grimoire". It uses the same shared radio control, and the school checkboxes hide while it's chosen. The lobby list
  shows a badge, "9th edition deck", like the expansion badges.
- **Library**: a "9th edition deck" filter in the Cards section showing the 46 cards with their deck copy counts, and
  each such card's entry gets a "In the 9th edition deck (×N)" line. The rules reference gains a paragraph in the
  optional section.
- **AI**: no new scoring. The AI already plays any card it holds, and the Grimoire's scoring (§2) covers the rest. A
  soak (`tools/expansion-soak.ts --deck ninth-edition`) must show no stuck or crashed games, and decision time within
  15 % of a 3-school base soak.
- **Localization**: `wait.deck.ninth`, `wait.deck.ninth.help`, `wait.deck.ninthPresetHint`, `wait.deck.noExpansions`,
  `lobby.badge.ninthDeck`, `library.filter.ninthDeck`, `library.ninthDeck.copies` (plural), `log.setup.ninthDeck` (engine),
  and `rules.optional.pN`. All of them go through `t()` and `m()`, with the pseudo and RTL soaks.
- **Tests**: the deck list test; `newGame` with the deck (87 cards, the same with any seed, schools set); a golden game
  with the deck and one with the deck and the preset; the server settings whitelist; an e2e choosing the deck (the
  `houseRules` suite).
- **Bead**: `wiz-war-420k.16`, after `.8`, `.9`, `.10` and `.14` (it needs every Grimoire card), estimated 2.5 days.

## 8. Out of scope

Illusion Wall, Throwing Star and the other cards §3.2 dropped. A Grimoire tutorial lesson. Exposing the new steps to
player-made packs.

## Success criteria

- SC-1: A match without `classic-grimoire` is identical, hash for hash, to today (golden games unchanged).
- SC-2: All 16 cards are playable by people and the AI in 2-4 player games, with the options and with both
  expansions. An expansion soak has no stuck or crashed games, and decision time stays within 15 % of the
  Malefic Curses soak.
- SC-3: Every card is in the Library and the rules reference, fully localized, with pseudo and RTL soaks clean.
