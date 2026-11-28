# Tutorial lesson plan (draft for Owyn's review)

**Spec**: specs/006-rules-reference, User Story 3, FR-011–FR-015, SC-004 (under 10 minutes).
**Bead**: `wiz-war-3e3.4.2.1`. Once this plan is approved, it becomes `data/tutorial/steps.json` and
`data/locales/en.tutorial.json`.

## Setup (built by the engine from a normal MatchConfig; no tutorial-only rules)

**Players**
- You against Grimbald, a quiet scripted opponent.
- Two players, board side A, a fixed seed.
- The match is won with **1 victory point**, so a single treasure brought home ends it.

**Your sector**
- Your treasure is in your home base.
- One of **Grimbald's treasures** sits two sectors away, behind a door, along a short corridor.

**Your hand** (the deck is stacked so draws are predictable)

| Card | Used to teach |
|---|---|
| Fireball | attacking |
| Energy 4 | boosting a spell |
| Shield | countering |
| Create Wall | neutral spells |
| Speedstone | items |

The next draw is Zot!, used in the later steps.

**Grimbald's script:** he does only what each step needs.
1. He walks into view.
2. He casts Zot! at you, so you can counter it.
3. He chases you as you carry the treasure, so you can block him.

## Steps

Each step has:
- an instruction;
- what's highlighted;
- the action that completes it;
- a "Why?" link to the matching rules section.

You can skip or leave at any step. If you do something else that's legal, the step stays put, or adapts when it
still makes sense (e.g. moving a different way).

| # | Lesson | Instruction (gist) | Highlight | Completes when | Rules link |
|---|---|---|---|---|---|
| 1 | Welcome | "You're the blue wizard. Steal an enemy treasure and bring it home to win." | Your wizard, your home base, the enemy treasure | Next | overview |
| 2 | Moving | "You have 3 movement each turn. Move two squares toward the door." Arrow keys and clicks both work. | The squares on the path | Two moves | movement |
| 3 | Doors | "Walk through the door. Walls block you; doors open as you pass." | The door | You cross the door | walls |
| 4 | Ending a phase | "Out of movement. End Move & Cast, then discard and draw." | The End Move & Cast button, then the draw buttons | You've drawn | turn |
| 5 | Countering | Grimbald casts Zot! at you. "Counter it: play Shield on his spell." | The Shield card in the Respond prompt | Zot! is countered | spells |
| 6 | Casting an attack | "Grimbald is in sight. Cast Fireball at him." | Fireball in your hand, then Grimbald | Fireball resolves (he loses life) | attacks |
| 7 | Energy | "Cards with a number in the gold badge can be spent as energy. Next time, add Energy 4 to make a spell stronger." Shown now, used in step 9. | The badge on a card | Next | energy |
| 8 | Taking a treasure | "Step onto the enemy treasure and pick it up. Picking up a treasure ends your move." | The treasure square, then the Pick up button | Treasure carried | treasures |
| 9 | Boosting | Grimbald follows. "Slow him down: cast Create Wall between you, or boost Fireball with Energy 4." | Create Wall / Fireball + energy chip; the border squares | A wall rises, or a boosted Fireball | energy, walls |
| 10 | Items | "Play Speedstone: an item stays with you and makes you faster." | Speedstone | It's in play and your speed is 4 | cards |
| 11 | Bringing it home | "Run home with the treasure. Drop it in your home base to score." | Your home base | 1 victory point: you win | treasures |
| 12 | What next | "You've learned the basics. Play a real match against the AI, or read the rules." | Two buttons | Either, or leave | — |

Estimated time is 6–9 minutes at a relaxed pace: about 5 of your turns, plus Grimbald's short scripted turns.

## Questions for Owyn

1. **Length.** Is 12 steps right, or should it be shorter? Steps 7 and 10 could fold into others.
2. **Opponent.** A scripted Grimbald, or an easy real AI that the step text adapts to? Scripted is predictable;
   real is livelier.
3. **Lessons.** Should it also cover maintained spells and durations, the die (evading), or portals? Or leave
   those to the rules reference?
4. **Death.** Should you be allowed to lose (Grimbald fights back), or can you not die in the tutorial?
5. **Presentation.** A wizard mentor character in the prompt (e.g. a painted portrait), or plain prompt panels?
