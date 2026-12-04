# Tutorial lesson plan

**Spec**: specs/006-rules-reference, User Story 3, FR-011–FR-015, SC-004 (under 10 minutes).
**Bead**: `wiz-war-3e3.4.2.1`. This plan becomes `data/tutorial/steps.json` (one file per tutorial, or one file with
two tutorials) and `data/locales/en.tutorial.json`.

There are two tutorials:
- **Basic** (10 lessons): you against Grimbald, scripted. You cannot die. Under 10 minutes.
- **Advanced**: several scripted wizards. It covers the topics the basic tutorial leaves out, including death.

Both are taught by the **guide wizard**: an animated wizard who talks to you in speech bubbles (see Presentation).

## Resolved questions (Owyn)

| # | Question | Answer |
|---|---|---|
| 1 | Length | Compress the first tutorial to **10 lessons**; add a second, **advanced** tutorial. |
| 2 | Opponent | Basic: **scripted Grimbald**. Advanced: **multiple wizards, also scripted**. |
| 3 | Extra lessons | Maintained spells/durations, the die (evading) and portals go into the **advanced** tutorial, along with **boosted movement** and **multi-wizard strategies**. |
| 4 | Death | **No death** in the basic tutorial; **death is taught** in the advanced one. |
| 5 | Presentation | The guide is an **animated wizard talking to you** (speech bubbles). |

## Presentation: the guide wizard

- An animated wizard model (one of the existing wizard models with a distinct guide appearance) shown in a corner
  overlay, separate from the board. It plays existing clips from `data/art/clips.json` (idle, talk/cast gesture,
  point, cheer) keyed by the step: `talk` while a bubble is new, `point` when a highlight appears, `cheer` on completion.
- The guide speaks in a **speech bubble** beside the model. All text is localized
  (`t('tutorial.<tutorial>.<step>.say')` from `data/locales/en.tutorial.json`); names and numbers are placeholders.
  The bubble uses start/end layout so it mirrors in RTL.
- The bubble has **Next** (for read-only steps), **Why?** (opens the matching rules section), **Skip** and **Leave**.
- Reduced motion: the guide holds a still pose; the bubble still works. The model is decorative (`aria-hidden`); the
  bubble text is the accessible content (live region).

## Basic tutorial

### Setup (built by the engine from a normal MatchConfig; no tutorial-only rules)

- You against Grimbald, scripted. Two players, board side A, fixed seed. **1 victory point** wins.
- Your treasure in your home base; one of Grimbald's treasures two sectors away, behind a door.
- Stacked hand: Fireball, Energy 4, Shield, Create Wall, Speedstone. Next draw: Zot!.
- **You cannot die**: Grimbald's only attack is a Zot! you are prompted to counter, and his damage is scripted to
  leave you alive even if you don't.
- Grimbald's script: walks into view; casts Zot! at you; chases you as you carry the treasure.

### Lessons

You can skip or leave at any step. Other legal actions leave the step in place, or adapt when it still makes sense.

| # | Lesson | Guide says (gist) | Highlight | Completes when | Rules link |
|---|---|---|---|---|---|
| 1 | Welcome | "You're the blue wizard. Steal an enemy treasure and bring it home to win." | Your wizard, home base, enemy treasure | Next | overview |
| 2 | Moving and doors | "You have 3 movement. Walk to the door and through it — walls block you, doors open as you pass." | The path, the door | You cross the door | movement, walls |
| 3 | Ending a phase | "End Move & Cast, then discard and draw." | End Move & Cast, draw buttons | You've drawn | turn |
| 4 | Countering | Grimbald casts Zot!. "Counter it: play Shield on his spell." | Shield in the Respond prompt | Zot! countered | spells |
| 5 | Attacking | "Grimbald is in sight. Cast Fireball at him." | Fireball, then Grimbald | Fireball resolves | attacks |
| 6 | Taking a treasure | "Step onto the treasure and pick it up. That ends your move." | Treasure square, Pick up | Treasure carried | treasures |
| 7 | Energy and boosting | "Gold-badge cards are energy. Slow Grimbald: cast Create Wall, or boost Fireball with Energy 4." | Energy badge, Create Wall / Fireball + energy chip | A wall rises, or a boosted Fireball | energy, walls |
| 8 | Items | "Play Speedstone: items stay with you. From your next turn your speed is 4." | Speedstone | In play, base speed 4 | cards |
| 9 | Bringing it home | "Head home; end your turn, finish the run at speed 4 and drop the treasure in your home base." | Home base | 1 VP: you win | treasures |
| 10 | What next | "You've learned the basics. Try the advanced tutorial, a real match, or the rules." | Three buttons | Any, or leave | — |

Estimate: 6–9 minutes (about 5 of your turns plus Grimbald's short turns).

## Advanced tutorial

### Setup

- You against **two or three scripted wizards** (e.g. Grimbald and Morwen; a third optional), board side A, fixed
  seed, stacked deck. Win condition: 2 victory points, so you have to fight and score.
- You **can die** in lesson 8. Death is final, as in the rules: the lesson ends and you restart it from just before the ambush (Owyn, 2026-11-29).

### Lessons

| # | Lesson | Guide says (gist) | Completes when | Rules link |
|---|---|---|---|---|
| 1 | Welcome back | "Now more wizards, more danger." | Next | overview |
| 2 | Boosted movement | "Spend energy on movement to go further this turn." | You move beyond base speed with energy | movement, energy |
| 3 | Portals | "Portals link squares. Step in, step out elsewhere." | You travel through a portal | portals |
| 4 | Maintained spells and durations | "Some spells last. They stay in play until they expire or you drop them." | A maintained spell is in play, then ends | spells |
| 5 | The die and evading | "Some attacks let you roll to evade." | You roll to evade | attacks |
| 6 | Multiple opponents | "Two wizards — watch who can see you, and who's carrying what." | You end a turn out of sight of both | overview |
| 7 | Playing them off each other | "Let them fight; strike the weakened one / steal while they're busy." | A scripted wizard is damaged by another, or you take a treasure from the distracted one | strategy |
| 8 | Death | A scripted ambush. "You've fallen. In Wiz-War a fallen wizard is out of the game, so stay alive. Let's try that again." | You die, then restart the lesson from just before the ambush | death |
| 9 | Winning with several opponents | "Score your second point." | 2 VP: you win | treasures |
| 10 | What next | "Play a real match or read the full rules." | Any, or leave | — |

Estimate: about 10–15 minutes (not bound by SC-004, which applies to the basic tutorial).

## Implementation (wiz-war-3e3.4.2.1/.2)

- Steps and scripts: `data/tutorial/basic.json` (format: `packages/engine/src/tutorial.ts`); text: `data/locales/en.tutorial.json`.
- Fixed setup: `MatchConfig.scenario` (`packages/engine/src/scenario.ts`): sector colours/rotations, positions, hands, items,
  deck top, fixed dice, treasure squares, first player, and `minLife` (a wizard who cannot die). Replays work from the config.
- `TutorialRun` drives the game: scripted wizards act until the human is needed (they wait while the guide is talking),
  steps advance on their checks, `missed` steps wait for Next.
- The engine applies a Speedstone's speed from the next turn, so lesson 9 spans two of your turns.
- The engine has no respawn: death is elimination. Resolved: advanced lesson 8 ends on death and restarts from a snapshot taken just before the ambush.
- Advanced tutorial (wiz-war-3e3.4.2.6): `data/tutorial/advanced.json`. You (blue, life 6, one of Grimbald's treasures
  already home = 1 point) against scripted Grimbald (red) and Morwen (green) on the 3-player L board. The route: boost
  with Energy 4 to the purple portal at (7,4) (lesson 2), step through to (4,7) (3), cast Invisible unboosted, which
  expires at your next Time Passes (4), counter Grimbald's Fireball with a second Invisible and roll (fixed die 3) to
  evade (5), slip back through the portal and step aside, since wizards see through portals (6), watch Grimbald
  Fireball Morwen (7), survive Morwen's boosted Powerthrust (7 damage) with Full Shield or Shield (8), and Fireball the
  weakened Morwen: a kill is a point, so 2 points wins (9).
- Step fields for this: `mortal` lifts the scenario `minLife` of the named wizards for that step only (you can die
  only in lesson 8); `restart: { when, say }` snapshots the game as the step begins and, when `when` is met (you are
  dead), stops the game, shows `say`, and Next (or `TutorialRun.restart()`) restores the snapshot, cursors and action
  list (so `actions` stays a replayable surviving run). Skip on a fall restarts, then moves on. New checks: `at`,
  `hidden`, `life`, `effect`, and `count` on `event`.
- Runner, UI and tests (wiz-war-3e3.4.2.3/.4/.5): the run lives in the client, paced (`TutorialRun` `paced`,
  `tick()`); menu entry (Basic and Advanced, Advanced always available), guide overlay, highlights, the fall and Try
  again, the end screen; e2e `packages/client/e2e/tutorial.mjs` (also the pseudo soak), a11y journeys. Details:
  [docs/architecture/tutorial.md](../../docs/architecture/tutorial.md).
